package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.common.constant.Constants;
import cc.infoq.common.domain.model.LoginUser;
import cc.infoq.common.domain.model.RegisterBody;
import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.log.event.LoginInfoEvent;
import cc.infoq.common.security.auth.SecurityTokenService;
import cc.infoq.common.security.auth.SecurityTokenSession;
import cc.infoq.system.domain.bo.SysDeptBo;
import cc.infoq.system.domain.bo.SysJobBo;
import cc.infoq.system.domain.bo.SysMenuBo;
import cc.infoq.system.domain.bo.SysUserBo;
import cc.infoq.system.domain.vo.SysClientVo;
import cc.infoq.system.listener.UserActionListener;
import cc.infoq.system.service.AuthStrategy;
import cc.infoq.system.service.SysClientService;
import cc.infoq.system.service.SysConfigService;
import cc.infoq.system.service.SysDeptService;
import cc.infoq.system.service.SysInviteCodeService;
import cc.infoq.system.service.SysJobService;
import cc.infoq.system.service.SysLoginService;
import cc.infoq.system.service.SysMenuService;
import cc.infoq.system.service.SysMessageService;
import cc.infoq.system.service.SysOssConfigService;
import cc.infoq.system.service.SysOssService;
import cc.infoq.system.service.SysRegisterService;
import cc.infoq.system.service.SysRoleService;
import cc.infoq.system.service.SysUserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.ConfigurableListableBeanFactory;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.core.context.SecurityContextHolder;

import java.io.IOException;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Service 自身的业务规则：不经过 Controller 校验时（其他模块、监听器或定时任务调用）同样必须成立。 */
class BusinessGuardTest extends BlackboxCase {

    @BeforeEach
    void signIn() {
        accounts.actAs(1L);
    }

    private <T> T bean(Class<T> type) {
        return context.getBean(type);
    }

    @Test
    void departmentRules() {
        SysDeptService depts = bean(SysDeptService.class);
        SysDeptBo dept = new SysDeptBo();
        dept.setDeptId(103L);
        dept.setDeptName("研发");
        dept.setStatus("0");
        assertThatThrownBy(() -> depts.updateDept(dept)).hasMessage("上级部门不存在");
        dept.setParentId(103L);
        assertThatThrownBy(() -> depts.updateDept(dept)).hasMessage("上级部门不能是当前部门或其子部门");
        dept.setParentId(102L);
        assertThat(depts.updateDept(dept)).isEqualTo(1);
        assertThat(value("select ancestors from sys_dept where dept_id = 103", String.class)).isEqualTo("0,100,102");
        jdbc.update("update sys_dept set ancestors = '', status = '1' where dept_id in (102, 103)");
        assertThat(depts.updateDept(dept)).isEqualTo(1);
        assertThat(value("select status from sys_dept where dept_id = 102", String.class)).isEqualTo("1");
        jdbc.update("update sys_dept set dept_name = '' where dept_id = 104");
        assertThat(bean(cc.infoq.common.service.DeptService.class).selectDeptNameByIds("104,103")).isEqualTo("研发");
    }

    @Test
    void userRules() {
        SysUserService users = bean(SysUserService.class);
        SysUserBo user = new SysUserBo();
        user.setUserName("direct");
        user.setNickName("直接创建");
        user.setDeptId(104L);
        assertThat(users.registerUser(user)).isTrue();
        assertThat(row("select create_dept, create_by from sys_user where user_name = 'direct'")).containsEntry("create_dept", 104L).containsEntry("create_by", 0L);
        assertThatThrownBy(() -> users.deleteUserByIds(new Long[0])).isInstanceOf(RuntimeException.class);
        assertThat(count("select count(*) from sys_user where del_flag = '0'")).isEqualTo(4);
        SysUserBo administrator = new SysUserBo();
        administrator.setUserId(1L);
        administrator.setUserName("admin");
        administrator.setRoleIds(new Long[]{1L, 3L});
        assertThat(users.updateUser(administrator)).isEqualTo(1);
        assertThat(jdbc.queryForList("select role_id from sys_user_role where user_id = 1", Long.class)).containsExactlyInAnyOrder(1L, 3L);
        accounts.user(8801L, "alice", null);
        assertThat(users.selectUserByUserName("alice").getDeptName()).isNullOrEmpty();
        assertThat(users.selectUserRoleGroup(8801L)).isEmpty();
        assertThat(users.selectUserPostGroup(8801L)).isEmpty();
    }

    @Test
    void roleRules() {
        SysRoleService roles = bean(SysRoleService.class);
        long empty = accounts.role(8800L, "empty", "5");
        assertThat(roles.updateRoleStatus(empty, "1")).isEqualTo(1);
        roles.cleanOnlineUser(List.of());
        assertThat(roles.insertAuthUsers(empty, new Long[0])).isEqualTo(1);
        accounts.user(8801L, "alice", 103L, empty);
        accounts.actAs(8801L);
        roles.checkRoleDataScope((Long) null);
        roles.checkRoleDataScope(List.of());
        assertThatThrownBy(() -> roles.checkRoleDataScope(3L)).isInstanceOf(ServiceException.class);
        assertThat(count("select count(*) from sys_user_role where role_id = ?", empty)).isEqualTo(1);
    }

    @Test
    void menuRules() {
        SysMenuService menus = bean(SysMenuService.class);
        accounts.user(8801L, "alice", 103L);
        assertThat(menus.selectMenuList(new SysMenuBo(), 8801L)).isEmpty();
        SysMenuBo menu = new SysMenuBo();
        menu.setMenuType("C");
        menu.setParentId(0L);
        assertThat(menus.checkRouteConfigUnique(menu)).isFalse();
        menu.setPath("fresh");
        assertThat(menus.checkRouteConfigUnique(menu)).isTrue();
        menu.setParentId(null);
        assertThat(menus.checkRouteConfigUnique(menu)).isFalse();
        menu.setMenuType(null);
        menu.setParentId(0L);
        assertThat(menus.checkRouteConfigUnique(menu)).isFalse();
        // 历史数据已成环或上级已被删除时，保存不能陷入死循环
        jdbc.update("insert into sys_menu(menu_id, menu_name, parent_id, path, menu_type) values (9001, 'a', 9002, 'ring-a', 'M'), (9002, 'b', 9001, 'ring-b', 'M'), (9003, 'c', 9999, 'orphan', 'M'), (9004, 'd', 0, 'leaf', 'C')");
        SysMenuBo leaf = new SysMenuBo();
        leaf.setMenuId(9004L);
        leaf.setMenuName("d");
        for (Long parent : new Long[]{9001L, 9003L, null}) {
            leaf.setParentId(parent);
            assertThat(menus.updateMenu(leaf)).isEqualTo(1);
        }
    }

    @Test
    void jobRules() {
        SysJobService jobs = bean(SysJobService.class);
        SysJobBo job = new SysJobBo();
        job.setJobName("任务");
        job.setJobGroup("BIZ");
        job.setHandlerKey("system.noop");
        job.setMisfirePolicy("0");
        job.setConcurrent("1");
        job.setStatus("1");
        assertThatThrownBy(() -> jobs.insertByBo(job)).hasMessage("Cron表达式不合法");
        job.setCronExpression("0 0 2 * * ?");
        for (String parameters : new String[]{"[1]", "null", "text", "{bad"}) {
            job.setHandlerParams(parameters);
            assertThatThrownBy(() -> jobs.insertByBo(job)).as(parameters).hasMessage("处理器参数必须为JSON对象");
        }
        for (String parameters : new String[]{null, "", "{\"a\":{\"b\":[1]}}"}) {
            job.setJobId(null);
            job.setHandlerParams(parameters);
            assertThat(jobs.insertByBo(job)).isTrue();
        }
        List<Long> ids = jdbc.queryForList("select job_id from sys_job where job_name = '任务'", Long.class);
        assertThat(ids).hasSize(3);
        assertThat(jobs.deleteByIds(ids.toArray(Long[]::new))).isTrue();
        assertThat(jobs.deleteByIds(new Long[0])).isFalse();
    }

    @Test
    void fileRules() {
        SysOssService files = bean(SysOssService.class);
        assertThatThrownBy(() -> files.upload((org.springframework.web.multipart.MultipartFile) null)).hasMessage("上传文件不能为空");
        assertThatThrownBy(() -> files.upload(new MockMultipartFile("file", "a.png", "image/png", new byte[]{1}) {
            @Override
            public String getOriginalFilename() {
                return null;
            }
        })).hasMessage("文件名不能为空");
        assertThatThrownBy(() -> files.upload(new MockMultipartFile("file", "a.png", "image/png", new byte[]{1}) {
            @Override
            public byte[] getBytes() throws IOException {
                throw new IOException("磁盘已满");
            }
        })).hasMessage("磁盘已满");
        var urls = bean(cc.infoq.common.service.OssService.class);
        assertThat(files.listByIds(List.of())).isEmpty();
        assertThat(urls.selectUrlByIds("")).isEmpty();
        assertThat(urls.selectUrlByIds("999")).isEmpty();
        assertThat(urls.selectByIds("")).isEmpty();
        assertThat(urls.selectByIds("999")).isEmpty();
        assertThat(files.deleteWithValidByIds(List.of(999L), false)).isFalse();
        assertThat(bean(SysOssConfigService.class).deleteWithValidByIds(List.of(5L), false)).isTrue();
    }

    @Test
    void configurationRules() {
        SysConfigService configs = bean(SysConfigService.class);
        jdbc.update("update sys_config set ui_props_json = 'null', options_json = 'null', default_value = null where config_id = 5");
        assertThat(configs.selectConfigPanel().getGroups()).isNotEmpty();
        var change = new cc.infoq.system.domain.bo.SysConfigBo();
        change.setConfigKey("sys.account.registerUser");
        change.setConfigValue("true");
        assertThat(configs.updateConfig(change)).isEqualTo("true");
        SecurityContextHolder.clearContext();
        assertThat(configs.selectConfigPanel().getGroups()).allSatisfy(group -> assertThat(group.getItems()).allSatisfy(item -> assertThat(item.getEditable()).isFalse()));
        change.setConfigValue("false");
        assertThatThrownBy(() -> configs.updateConfig(change)).as("未登录不能修改").isInstanceOf(RuntimeException.class);
        assertThat(value("select config_value from sys_config where config_id = 5", String.class)).isEqualTo("true");
        accounts.actAs(accounts.user(8801L, "alice", 103L));
        assertThatThrownBy(() -> configs.updateConfig(change)).hasMessage("仅超级管理员可修改该参数");
    }

    @Test
    void personalMessagesIgnoreEmptySelections() {
        SysMessageService messages = bean(SysMessageService.class);
        ok(admin.post("/system/notice", Map.of("noticeTitle", "t", "noticeType", "1", "status", "0")));
        messages.deleteByMessageIds(1L, null);
        messages.deleteByMessageIds(1L, new Long[0]);
        assertThat(messages.countUnread(1L)).isEqualTo(1);
    }

    @Test
    void invitationsExpireEvenBetweenTheCheckAndTheUpdate() {
        jdbc.update("insert into sys_invite_code(invite_id, invite_code, status, expire_time, create_by, create_time) values (1, 'late', '0', dateadd('SECOND', -1, now()), 1, now())");
        database.affectNothing("SysInviteCodeMapper.expireInviteCodes");
        assertThatThrownBy(() -> bean(SysInviteCodeService.class).validateInviteCodeAvailable("late")).hasMessage("邀请码不可用");
        assertThatThrownBy(() -> bean(SysInviteCodeService.class).consumeInviteCode("late", 1L)).hasMessage("邀请码不可用");
    }

    @Test
    void sessionsAreIssuedAndEndedWithoutABrowserRequest() {
        SecurityContextHolder.clearContext();
        SysClientVo client = bean(SysClientService.class).queryByClientId(Api.PC_CLIENT);
        Map<String, Object> captcha = captcha();
        String body = "{\"clientId\":\"%s\",\"grantType\":\"password\",\"username\":\"admin\",\"password\":\"admin123\",\"uuid\":\"%s\",\"code\":\"%s\"}".formatted(Api.PC_CLIENT, captcha.get("uuid"), captcha.get("code"));
        var login = AuthStrategy.login(body, client, "password");
        ok(anonymous.bearer(login.getAccessToken()).get("/system/user/getInfo"));
        assertThatThrownBy(() -> AuthStrategy.login(body, client, "unknown")).hasMessage("授权类型不正确!");
        AuthStrategy echo = (content, caller) -> new AuthStrategy.LoginResult(login, 1L);
        assertThat(echo.login(body, client)).isSameAs(login);
        assertThat(AuthStrategy.createIssueRequest(accounts.loginUser(1L), client).clientId()).isEqualTo(Api.PC_CLIENT);

        SysLoginService logins = bean(SysLoginService.class);
        accounts.actAs(1L);
        var current = bean(cc.infoq.common.security.auth.CurrentUserService.class).getAuthentication();
        bean(SecurityTokenService.class).revoke(current.accessToken());
        logins.logout();
        assertThat(loginLogs("admin", "0", "退出成功")).isEqualTo(1);
    }

    @Test
    void registrationWithoutABrowserRequestIsAudited() {
        mail.enable();
        config("sys.account.registerUser", true);
        ok(submit("/auth/email/code", with(captcha(), "scene", "register", "email", "new@example.com")));
        RegisterBody body = new RegisterBody();
        body.setClientId(Api.PC_CLIENT);
        body.setGrantType("password");
        body.setUsername("direct");
        body.setPassword("Passw0rd!");
        body.setEmail("new@example.com");
        body.setEmailCode(mail.mails().getLast().code());
        Map<String, Object> captcha = captcha();
        body.setUuid((String) captcha.get("uuid"));
        body.setCode(String.valueOf(captcha.get("code")));
        bean(SysRegisterService.class).register(body);
        assertThat(count("select count(*) from sys_user where user_name = 'direct'")).isEqualTo(1);
        assertThat(count("select count(*) from sys_login_info where user_name = 'direct'")).isEqualTo(1);
    }

    /** 扩展的登录方式如果没有返回用户标识，登录必须失败而不是带着空用户继续。 */
    @Test
    void customLoginMethodsMustIdentifyTheUser() {
        ConfigurableListableBeanFactory beans = ((ConfigurableApplicationContext) context).getBeanFactory();
        if (!beans.containsBean("brokenAuthStrategy")) {
            beans.registerSingleton("brokenAuthStrategy", (AuthStrategy) (body, client) -> new AuthStrategy.LoginResult(new cc.infoq.system.domain.vo.LoginVo(), null));
        }
        jdbc.update("update sys_client set grant_type = 'password,broken' where id = 1");
        assertThat(login(with(password("admin", "admin123"), "grantType", "broken")).code()).isNotEqualTo(200);
    }

    @Test
    void loginRecordsNeedAnIdentifiedUser() {
        UserActionListener listener = bean(UserActionListener.class);
        assertThatThrownBy(() -> listener.recordLoginSuccess((SecurityTokenSession) null)).hasMessage("token session is required");
        assertThatThrownBy(() -> listener.recordLoginSuccess(new SecurityTokenSession())).hasMessage("loginUser is required");
        LoginUser nobody = new LoginUser();
        assertThatThrownBy(() -> listener.recordLoginSuccess(nobody)).hasMessage("loginUser.userId is required");
        SecurityTokenSession session = new SecurityTokenSession();
        session.setLoginUser(accounts.loginUser(1L));
        listener.recordLoginSuccess(session);
        assertThat(session.getOnlineUser().getUserName()).isEqualTo("admin");
        session.setAccessToken("token");
        listener.recordLoginSuccess(session);
        assertThat(session.getOnlineUser().getTokenId()).isEqualTo("token");
        LoginInfoEvent odd = new LoginInfoEvent();
        odd.setUsername("odd");
        odd.setStatus("other");
        odd.setMessage("m");
        context.publishEvent(odd);
        assertThat(value("select status from sys_login_info where user_name = 'odd'", String.class)).isEqualTo(Constants.FAIL);
    }

    @Test
    void schedulerRecoveryMarkerIsRemembered() {
        var markers = bean(cc.infoq.system.runner.QuartzBootstrapMarkerStore.class);
        assertThat(markers.hasMarker("deploy:1")).isFalse();
        markers.markApplied("deploy:1");
        assertThat(markers.hasMarker("deploy:1")).isTrue();
        assertThat(redis.ttlMillis("deploy:1")).isEqualTo(-1);
    }

    @Test
    void storageConfigurationRules() {
        SysOssConfigService storages = bean(SysOssConfigService.class);
        var config = new cc.infoq.system.domain.bo.SysOssConfigBo();
        config.setOssConfigId(2L);
        config.setBucketName("changed");
        assertThat(storages.updateByBo(config)).isTrue();
        assertThat(row("select config_key, bucket_name from sys_oss_config where oss_config_id = 2")).containsEntry("bucket_name", "changed").extractingByKey("config_key").isNotEqualTo("");
        String before = cc.infoq.common.redis.utils.RedisUtils.getCacheObject(cc.infoq.common.oss.constant.OssConstant.DEFAULT_CONFIG_KEY);
        config.setConfigKey("renamed");
        assertThat(storages.updateByBo(config)).isTrue();
        assertThat((String) cc.infoq.common.redis.utils.RedisUtils.getCacheObject(cc.infoq.common.oss.constant.OssConstant.DEFAULT_CONFIG_KEY)).isEqualTo(before);
    }

    @Test
    void menusWithButtonsAreNotRenderedAsDirectories() {
        var button = new cc.infoq.system.domain.entity.SysMenu();
        button.setMenuId(2L);
        var page = new cc.infoq.system.domain.entity.SysMenu();
        page.setMenuId(1L);
        page.setParentId(5L);
        page.setMenuName("页面");
        page.setMenuType("C");
        page.setIsFrame("1");
        page.setPath("page");
        page.setComponent("system/page/index");
        page.setChildren(List.of(button));
        assertThat(bean(SysMenuService.class).buildMenus(List.of(page))).singleElement().satisfies(router -> {
            assertThat(router.getChildren()).isNull();
            assertThat(router.getAlwaysShow()).isNull();
            assertThat(router.getComponent()).isEqualTo("system/page/index");
        });
    }

    @Test
    void loginLogsIgnoreHalfOpenTimeRangesWhenExporting() {
        jdbc.update("insert into sys_login_info(info_id, user_name, login_time) values (1, 'a', '2026-01-01 00:00:00')");
        var filter = new cc.infoq.system.domain.bo.SysLoginInfoBo();
        filter.getParams().put("beginTime", "2999-01-01 00:00:00");
        assertThat(bean(cc.infoq.system.service.SysLoginInfoService.class).selectLoginInfoList(filter)).hasSize(1);
    }
}
