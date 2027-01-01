package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.common.domain.dto.UserDTO;
import cc.infoq.common.log.event.LoginInfoEvent;
import cc.infoq.common.service.DeptService;
import cc.infoq.common.service.DictService;
import cc.infoq.common.service.PostService;
import cc.infoq.common.service.RoleService;
import cc.infoq.common.service.UserService;
import cc.infoq.system.domain.bo.SysDeptBo;
import cc.infoq.system.domain.bo.SysNoticeBo;
import cc.infoq.system.service.SysDataScopeService;
import cc.infoq.system.service.SysDeptService;
import cc.infoq.system.service.SysDictDataService;
import cc.infoq.system.service.SysMenuService;
import cc.infoq.system.service.SysNoticeService;
import cc.infoq.system.service.SysOperLogService;
import cc.infoq.system.service.SysPostService;
import cc.infoq.system.service.SysRoleService;
import cc.infoq.system.service.SysUserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** 供其他模块调用的查询与维护方法：直接以 Service 为入口，结果用真实数据核对。 */
class LookupServiceTest extends BlackboxCase {

    @Autowired
    private UserService users;
    @Autowired
    private RoleService roles;
    @Autowired
    private DeptService depts;
    @Autowired
    private PostService posts;
    @Autowired
    private DictService dicts;
    @Autowired
    private SysUserService userManagement;

    @BeforeEach
    void data() {
        accounts.role(8600L, "staff", "5");
        accounts.user(8601L, "alice", 103L, 8600L);
        accounts.user(8602L, "bob", 104L, 8600L, 3L);
        accounts.user(8603L, "carol", 103L, 8600L);
        jdbc.update("update sys_user set status = '1' where user_id = 8603");
        jdbc.update("insert into sys_user_post(user_id, post_id) values (8601, 1), (8602, 2), (8603, 1)");
        accounts.actAs(1L);
    }

    private static List<String> names(List<UserDTO> list) {
        return list.stream().map(UserDTO::getUserName).sorted().toList();
    }

    @Test
    void singleUserAttributes() {
        assertThat(users.selectUserNameById(8601L)).isEqualTo("alice");
        assertThat(users.selectNicknameById(8601L)).isEqualTo("昵称alice");
        assertThat(users.selectEmailById(8601L)).isEqualTo("alice@example.com");
        assertThat(users.selectPhonenumberById(8601L)).isEqualTo("13900008601");
        assertThat(users.selectUserNameById(999L)).isNull();
        assertThat(users.selectNicknameById(999L)).isNull();
        assertThat(users.selectEmailById(999L)).isNull();
        assertThat(users.selectPhonenumberById(999L)).isNull();
    }

    @Test
    void nicknamesKeepTheRequestedOrderAndSkipUnknownUsers() {
        jdbc.update("update sys_user set nick_name = '' where user_id = 8603");
        assertThat(users.selectNicknameByIds("8602,999,8603,8601")).isEqualTo("昵称bob,昵称alice");
        assertThat(users.selectNicknameByIds("")).isEmpty();
        assertThat(users.selectUserNamesByIds(List.of(8601L, 999L))).containsExactly(Map.entry(8601L, "昵称alice"));
        assertThat(users.selectUserNamesByIds(List.of())).isEmpty();
    }

    @Test
    void userGroupsContainOnlyActiveMembers() {
        assertThat(names(users.selectListByIds(List.of(8601L, 8603L, 999L)))).containsExactly("alice");
        assertThat(names(users.selectUsersByRoleIds(List.of(8600L)))).containsExactly("alice", "bob");
        assertThat(names(users.selectUsersByDeptIds(List.of(104L)))).containsExactly("bob");
        jdbc.update("update sys_user set dept_id = 104 where user_id = 8603");
        assertThat(names(users.selectUsersByDeptIds(List.of(104L)))).containsExactly("bob");
        assertThat(names(users.selectUsersByPostIds(List.of(1L)))).contains("alice").doesNotContain("bob", "carol");
        assertThat(users.selectUserIdsByRoleIds(List.of(8600L))).containsExactlyInAnyOrder(8601L, 8602L, 8603L);
        assertThat(users.selectListByIds(List.of())).isEmpty();
        assertThat(users.selectUserIdsByRoleIds(List.of())).isEmpty();
        assertThat(users.selectUsersByRoleIds(null)).isEmpty();
        assertThat(users.selectUsersByDeptIds(List.of())).isEmpty();
        assertThat(users.selectUsersByPostIds(List.of())).isEmpty();
        assertThat(users.selectUsersByRoleIds(List.of(999L))).isEmpty();
    }

    @Test
    void usersAreFoundByAccountAndPhoneWithTheirDepartment() {
        String dept = value("select dept_name from sys_dept where dept_id = 103", String.class);
        assertThat(userManagement.selectUserByPhonenumber("13900008601")).satisfies(user -> {
            assertThat(user.getUserName()).isEqualTo("alice");
            assertThat(user.getDeptName()).isEqualTo(dept);
        });
        assertThat(userManagement.selectUserByPhonenumber("13000000000")).isNull();
        assertThat(userManagement.selectUserByUserName("alice").getDeptName()).isEqualTo(dept);
        jdbc.update("update sys_user set dept_id = 999 where user_id = 8601");
        assertThat(userManagement.selectUserByUserName("alice").getDeptName()).isNullOrEmpty();
    }

    @Test
    void namesOfRolesDepartmentsAndPosts() {
        assertThat(roles.selectRoleNamesByIds(List.of(8600L, 999L))).containsExactly(Map.entry(8600L, "角色8600"));
        assertThat(roles.selectRoleNamesByIds(List.of())).isEmpty();
        assertThat(depts.selectDeptNamesByIds(List.of(103L, 999L))).containsOnlyKeys(103L);
        assertThat(depts.selectDeptNamesByIds(List.of())).isEmpty();
        assertThat(posts.selectPostNamesByIds(List.of(1L, 999L))).containsOnlyKeys(1L);
        assertThat(posts.selectPostNamesByIds(List.of())).isEmpty();
        jdbc.update("update sys_dept set dept_name = '研发' where dept_id = 103");
        jdbc.update("update sys_dept set dept_name = '市场' where dept_id = 104");
        assertThat(depts.selectDeptNameByIds("104,999,103")).isEqualTo("市场,研发");
        assertThat(depts.selectDeptNameByIds("")).isEmpty();
        jdbc.update("update sys_dept set leader = 8601 where dept_id = 103");
        context.getBean(org.springframework.cache.CacheManager.class).getCacheNames().forEach(name -> context.getBean(org.springframework.cache.CacheManager.class).getCache(name).clear());
        assertThat(depts.selectDeptLeaderById(103L)).isEqualTo(8601L);
        assertThat(depts.selectDeptLeaderById(999L)).isNull();
        jdbc.update("update sys_dept set status = '1' where dept_id = 104");
        assertThat(depts.selectDeptsByList()).extracting("deptId").contains(103L).doesNotContain(104L);
    }

    @Test
    void dictionaryTranslationInBothDirections() {
        assertThat(dicts.getDictLabel("sys_user_sex", "0")).isEqualTo("男");
        assertThat(dicts.getDictLabel("sys_user_sex", "1,0,9")).isEqualTo("女,男,");
        assertThat(dicts.getDictLabel("sys_user_sex", "1|0", "|")).isEqualTo("女|男");
        assertThat(dicts.getDictLabel("sys_user_sex", "9")).isEmpty();
        assertThat(dicts.getDictLabel("missing_type", "0")).isEmpty();
        assertThat(dicts.getDictValue("sys_user_sex", "女")).isEqualTo("1");
        assertThat(dicts.getDictValue("sys_user_sex", "女,男")).isEqualTo("1,0");
        assertThat(dicts.getDictValue("sys_user_sex", "女|男", "|")).isEqualTo("1|0");
        assertThat(dicts.getDictValue("missing_type", "女")).isEmpty();
        assertThat(dicts.getAllDictByDictType("sys_user_sex")).containsExactly(Map.entry("0", "男"), Map.entry("1", "女"), Map.entry("2", "未知"));
        assertThat(dicts.getAllDictByDictType("missing_type")).isEmpty();
        assertThat(dicts.getDictType("sys_user_sex").getDictName()).isEqualTo("用户性别");
        assertThat(dicts.getDictType("missing_type")).isNull();
        assertThat(dicts.getDictData("sys_user_sex")).extracting("dictLabel").containsExactly("男", "女", "未知");
        assertThat(dicts.getDictData("missing_type")).isEmpty();
        SysDictDataService data = context.getBean(SysDictDataService.class);
        assertThat(data.selectDictLabel("sys_user_sex", "1")).isEqualTo("女");
        assertThat(data.selectDictLabel("sys_user_sex", "9")).isEmpty();
    }

    @Test
    void singleRecordMaintenance() {
        Api alice = asUser(8601L);
        jdbc.update("insert into sys_oauth_identity(identity_id, user_id, provider_code, provider_key, provider_subject, email_verified, status, del_flag, create_time) values (1, 8601, 'github', 'github', '42', 'N', '0', '0', now())");
        assertThat(userManagement.deleteUserById(8601L)).isEqualTo(1);
        assertThat(alice.get("/system/user/getInfo").status()).isEqualTo(401);
        assertThat(count("select count(*) from sys_user_role where user_id = 8601") + count("select count(*) from sys_user_post where user_id = 8601") + count("select count(*) from sys_oauth_identity")).isZero();
        assertThatThrownBy(() -> userManagement.deleteUserById(8601L)).hasMessage("删除用户失败!");
        assertThat(context.getBean(SysRoleService.class).deleteRoleById(8600L)).isEqualTo(1);
        assertThat(context.getBean(SysNoticeService.class).deleteNoticeById(1L)).isEqualTo(1);
        assertThat(context.getBean(SysNoticeService.class).selectNoticeList(new SysNoticeBo())).extracting("noticeId").containsExactly(2L);
        SysPostService postManagement = context.getBean(SysPostService.class);
        int all = postManagement.selectPostAll().size();
        assertThat(postManagement.deletePostById(1L)).isEqualTo(1);
        assertThat(postManagement.selectPostAll()).hasSize(all - 1);
        jdbc.update("insert into sys_oper_log(oper_id, title) values (1, '审计')");
        assertThat(context.getBean(SysOperLogService.class).selectOperLogById(1L).getTitle()).isEqualTo("审计");
        assertThat(context.getBean(SysOperLogService.class).selectOperLogById(2L)).isNull();
    }

    @Test
    void departmentPagesAndRolePermissions() {
        SysDeptBo filter = new SysDeptBo();
        filter.setDeptName("不存在的部门");
        SysDeptService deptManagement = context.getBean(SysDeptService.class);
        assertThat(deptManagement.selectPageDeptList(filter, new cc.infoq.common.mybatis.core.page.PageQuery(2, 1)).getTotal()).isZero();
        filter.setDeptName(null);
        var page = deptManagement.selectPageDeptList(filter, new cc.infoq.common.mybatis.core.page.PageQuery(2, 1));
        assertThat(page.getRows()).hasSize(2);
        assertThat(page.getTotal()).isEqualTo(count("select count(*) from sys_dept where del_flag = '0'"));
        long role = accounts.role(8699L, "viewer", "1", "system:user:list", "system:role:list");
        assertThat(context.getBean(SysMenuService.class).selectMenuPermsByRoleId(role)).containsExactlyInAnyOrder("system:user:list", "system:role:list");
    }

    @Test
    void dataScopeExpressionsNeverMatchEverythingByAccident() {
        SysDataScopeService scopes = context.getBean(SysDataScopeService.class);
        assertThat(scopes.getRoleCustom(null)).isEqualTo("-1");
        assertThat(scopes.getRoleCustom(8600L)).isEqualTo("-1");
        assertThat(scopes.getDeptAndChild(null)).isEqualTo("-1");
        assertThat(scopes.getDeptAndChild(999L)).isEqualTo("999");
        jdbc.update("insert into sys_role_dept(role_id, dept_id) values (8600, 103), (8600, 104)");
        context.getBean(org.springframework.cache.CacheManager.class).getCacheNames().forEach(name -> context.getBean(org.springframework.cache.CacheManager.class).getCache(name).clear());
        assertThat(scopes.getRoleCustom(8600L).split(",")).containsExactlyInAnyOrder("103", "104");
    }

    @Test
    void auditsWithoutARequestAreStillWritten() {
        LoginInfoEvent event = new LoginInfoEvent();
        event.setUsername("alice");
        event.setStatus("Error");
        context.publishEvent(event);
        assertThat(row("select * from sys_login_info")).containsEntry("user_name", "alice").containsEntry("status", "1").containsEntry("client_key", "").containsEntry("browser", "").containsEntry("os", "");
    }

    @Test
    void contactDetailsAreMaskedUnlessTheReaderMayEditUsers() {
        var masked = as("system:user:list").get("/system/user/list?userName=alice").rows().path(0);
        assertThat(masked.path("phonenumber").asString()).isEqualTo("139****8601");
        assertThat(masked.path("email").asString()).isEqualTo("a****@example.com");
        var visible = as("system:user:list", "system:user:edit").get("/system/user/list?userName=alice").rows().path(0);
        assertThat(visible.path("phonenumber").asString()).isEqualTo("13900008601");
        assertThat(visible.path("email").asString()).isEqualTo("alice@example.com");
        assertThat(admin.get("/system/user/list?userName=alice").rows().path(0).path("phonenumber").asString()).isEqualTo("13900008601");
    }

    /** 同时声明角色和权限时必须都满足；都没声明时只有超级管理员可见原值。 */
    @Test
    void maskingRulesCombineRolesAndPermissions() {
        var masking = context.getBean(cc.infoq.common.sensitive.core.SensitiveService.class);
        String[] none = {};
        String[] staff = {"staff"};
        String[] other = {"other"};
        String[] list = {"system:user:list"};
        String[] edit = {"system:user:edit"};
        accounts.role(8610L, "staff2", "1", "system:user:list");
        accounts.user(8611L, "dave", 103L, 8610L);
        accounts.actAs(8611L);
        String[] own = {"staff2"};
        assertThat(masking.isSensitive(own, none)).isFalse();
        assertThat(masking.isSensitive(other, none)).isTrue();
        assertThat(masking.isSensitive(null, list)).isFalse();
        assertThat(masking.isSensitive(null, edit)).isTrue();
        assertThat(masking.isSensitive(own, list)).isFalse();
        assertThat(masking.isSensitive(own, edit)).isTrue();
        assertThat(masking.isSensitive(staff, list)).isTrue();
        assertThat(masking.isSensitive(none, none)).isTrue();
        accounts.actAs(1L);
        assertThat(masking.isSensitive(none, none)).isFalse();
        org.springframework.security.core.context.SecurityContextHolder.clearContext();
        assertThat(masking.isSensitive(own, list)).isTrue();
    }

    @Test
    void publicAddressesAreLookedUpInTheShippedDatabase() {
        assertThat(cc.infoq.common.utils.ip.AddressUtils.getRealAddressByIP("114.114.114.114")).contains("中国");
        assertThat(cc.infoq.common.utils.ip.RegionUtils.getRegion(new byte[]{114, 114, 114, 114})).contains("中国");
        assertThat(cc.infoq.common.utils.ip.AddressUtils.getRealAddressByIP("2400:3200::1")).as("未配置 IPv6 库").isEqualTo("未知");
        assertThat(cc.infoq.common.utils.ip.RegionUtils.getRegion(new byte[3])).isEqualTo("未知");
    }
}
