package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 写入没有生效（例如数据刚被别人删除）时，接口必须报告失败，已完成的步骤必须回滚，不能提示成功。 */
class WriteFailureTest extends BlackboxCase {

    private static final Map<String, Object> JOB = Map.of("jobName", "夜间任务", "jobGroup", "BIZ", "handlerKey", "system.noop", "handlerParams", "{}",
        "cronExpression", "0 0 2 * * ?", "misfirePolicy", "0", "concurrent", "1", "status", "0");
    private static final Map<String, Object> OSS = Map.of("configKey", "backup", "accessKey", "ak", "secretKey", "sk", "bucketName", "bucket", "endpoint", "127.0.0.1:1", "accessPolicy", "0", "isHttps", "N");
    private static final Map<String, Object> CLIENT = Map.of("clientKey", "tv", "clientSecret", "tv-secret", "grantTypeList", List.of("password"), "deviceType", "tv", "status", "0");
    private static final Map<String, Object> DICT = Map.of("dictType", "biz_color", "dictLabel", "红", "dictValue", "r", "dictSort", 1);

    private Api.Reply lost(String statement, String method, String path, Object body) {
        database.affectNothing(statement);
        try {
            return body == null ? admin.send(method, path, null, null) : "POST".equals(method) ? admin.post(path, body) : admin.put(path, body);
        } finally {
            database.reset();
        }
    }

    @Test
    void createdRecordsThatWereNotStoredAreReported() {
        rejected(lost("SysNoticeMapper.insert", "POST", "/system/notice", Map.of("noticeTitle", "t", "noticeType", "1", "status", "0")), "操作失败");
        assertThat(count("select count(*) from sys_message")).isZero();
        rejected(lost("SysDictTypeMapper.insert", "POST", "/system/dict/type", Map.of("dictName", "颜色", "dictType", "biz_color")), "操作失败");
        ok(admin.post("/system/dict/type", Map.of("dictName", "颜色2", "dictType", "biz_color")));
        rejected(lost("SysDictDataMapper.insert", "POST", "/system/dict/data", DICT), "操作失败");
        assertThat(admin.get("/system/dict/data/type/biz_color").data().size()).isZero();
        rejected(lost("SysClientMapper.insert", "POST", "/system/client", CLIENT), "操作失败");
        rejected(lost("SysConfigMapper.insert", "POST", "/system/config", Map.of("configName", "标题", "configKey", "biz.title", "configValue", "v1", "configType", "N")), "操作失败");
        rejected(lost("SysJobMapper.insert", "POST", "/monitor/job", JOB), "操作失败");
        rejected(lost("SysOssConfigMapper.insert", "POST", "/resource/oss/config", OSS), "操作失败");
        assertThat(redis.keys()).noneMatch(key -> key.contains("backup"));
    }

    @Test
    void updatesThatDidNotApplyAreReported() {
        ok(admin.post("/system/dict/type", Map.of("dictName", "颜色", "dictType", "biz_color")));
        ok(admin.post("/system/dict/data", DICT));
        Long type = value("select dict_id from sys_dict_type where dict_type = 'biz_color'", Long.class);
        rejected(lost("SysDictTypeMapper.updateById", "PUT", "/system/dict/type", Map.of("dictId", type, "dictName", "颜色", "dictType", "biz_renamed")), "操作失败");
        assertThat(value("select dict_type from sys_dict_data where dict_label = '红'", String.class)).isEqualTo("biz_color");
        rejected(lost("SysConfigMapper.updateById", "PUT", "/system/config", Map.of("configId", 1, "configName", "皮肤", "configKey", "sys.index.skinName", "configValue", "skin-blue", "configType", "Y")), "操作失败");
        rejected(lost("SysConfigMapper.updateById", "POST", "/system/config/resetByKey", Map.of("configKey", "sys.index.skinName")), "操作失败");
        rejected(lost("SysConfigMapper.update", "PUT", "/system/config/updateByKey", Map.of("configKey", "sys.index.skinName", "configValue", "skin-blue")), "操作失败");
        assertThat(admin.get("/system/config/configKey/sys.index.skinName").data().asString()).isEqualTo("skin-purple");
        rejected(lost("SysConfigMapper.updateById", "PUT", "/system/config/reorder", List.of(Map.of("configId", 1, "groupKey", "theme", "displayOrder", 1))), "配置排序更新失败");
        rejected(lost("SysOssConfigMapper.update", "PUT", "/resource/oss/config", with(OSS, "ossConfigId", 1, "configKey", "minio", "bucketName", "moved")), "操作失败");
        rejected(lost("SysOssConfigMapper.update", "PUT", "/resource/oss/config/changeStatus", Map.of("ossConfigId", 2, "status", "0")), "操作失败");
        assertThat(admin.get("/resource/oss/config/1").data().path("bucketName").asString()).isNotEqualTo("moved");
        assertThat(cc.infoq.common.redis.utils.CacheUtils.get(cc.infoq.common.constant.CacheNames.SYS_OSS_CONFIG, "minio", String.class)).contains("bucketName").doesNotContain("moved");
    }

    @Test
    void roleChangesThatDidNotApplyKeepTheOldGrants() {
        accounts.role(8900L, "staff", "5", "system:user:list");
        Map<String, Object> role = Map.of("roleId", 8900, "roleName", "员工", "roleKey", "staff", "roleSort", 1, "status", "0", "dataScope", "2", "menuIds", List.of(), "deptIds", List.of(100));
        rejected(lost("SysRoleMapper.updateById", "PUT", "/system/role", role), "修改角色'员工'失败，请联系管理员");
        rejected(lost("SysRoleMapper.updateById", "PUT", "/system/role/dataScope", role), "修改角色数据权限失败");
        assertThat(count("select count(*) from sys_role_menu where role_id = 8900")).isEqualTo(1);
        assertThat(count("select count(*) from sys_role_dept where role_id = 8900")).isZero();
    }

    @Test
    void departmentMovesThatDidNotApplyKeepTheWholeTree() {
        String before = value("select ancestors from sys_dept where dept_id = 103", String.class);
        rejected(lost("SysDeptMapper.updateById", "PUT", "/system/dept", Map.of("deptId", 101, "parentId", 102, "deptName", "移动", "orderNum", 1, "status", "0")), "修改部门失败，请刷新后重试");
        assertThat(value("select ancestors from sys_dept where dept_id = 103", String.class)).isEqualTo(before);
    }

    @Test
    void userChangesThatDidNotApplyAreReportedAndRolledBack() {
        accounts.role(8900L, "staff", "5");
        accounts.user(8901L, "alice", 103L, 8900L);
        rejected(lost("SysUserMapper.deleteBy", "DELETE", "/system/user/8901", null), "删除用户失败");
        assertThat(count("select count(*) from sys_user_role where user_id = 8901")).isEqualTo(1);
        Api alice = asUser(8901L);
        database.affectNothing("SysUserMapper.update");
        rejected(alice.put("/system/user/profile", Map.of("nickName", "新")), "修改个人信息异常，请联系管理员");
        rejected(alice.encrypted().put("/system/user/profile/updatePwd", Map.of("oldPassword", "admin123", "newPassword", "Changed123!")), "修改密码异常，请联系管理员");
        database.reset();
        ok(alice.get("/system/user/getInfo"));
    }

    @Test
    void invitationAndJobChangesThatDidNotApplyAreReported() {
        ok(admin.post("/system/invite/generate", Map.of("generateCount", 1)));
        Long code = value("select invite_id from sys_invite_code", Long.class);
        rejected(lost("SysInviteCodeMapper.deleteBy", "DELETE", "/system/invite/" + code, null), "操作失败");
        ok(admin.post("/monitor/job", JOB));
        Long job = value("select job_id from sys_job where job_name = '夜间任务'", Long.class);
        rejected(lost("SysJobMapper.updateById", "PUT", "/monitor/job", with(JOB, "jobId", job, "cronExpression", "0 0 3 * * ?")), "操作失败");
        rejected(lost("SysJobMapper.updateById", "PUT", "/monitor/job/changeStatus", Map.of("jobId", job, "status", "1")), "操作失败");
        rejected(lost("SysJobMapper.deleteBy", "DELETE", "/monitor/job/" + job, null), "操作失败");
        assertThat(row("select cron_expression, status from sys_job where job_id = ?", job)).containsEntry("cron_expression", "0 0 2 * * ?").containsEntry("status", "0");
    }

    /** 调度器存储不可用时，任务定义与调度必须保持一致。 */
    @Test
    void schedulerOutagesKeepTheDefinitionConsistent() {
        ok(admin.post("/monitor/job", JOB));
        Long job = value("select job_id from sys_job where job_name = '夜间任务'", Long.class);
        jdbc.execute("alter table qrtz_triggers rename to qrtz_triggers_away");
        try {
            rejected(admin.post("/monitor/job", with(JOB, "jobName", "另一个")), "Quartz任务失败");
            rejected(admin.put("/monitor/job/changeStatus", Map.of("jobId", job, "status", "1")), "同步Quartz任务状态失败");
            rejected(admin.send("PUT", "/monitor/job/run/" + job, null, null), "立即执行任务失败");
            rejected(admin.delete("/monitor/job/" + job), "清理Quartz任务失败");
        } finally {
            jdbc.execute("alter table qrtz_triggers_away rename to qrtz_triggers");
        }
        assertThat(count("select count(*) from sys_job where job_name = '另一个'")).isZero();
        assertThat(value("select status from sys_job where job_id = ?", String.class, job)).isEqualTo("0");
        ok(admin.delete("/monitor/job/" + job));
    }

    /** 时间区间只给了一端时不参与筛选，避免查询直接报错或误排除数据。 */
    @ParameterizedTest
    @CsvSource({"/system/user/list,Time", "/system/role/list,Time", "/system/dept/list,Time", "/system/post/list,Time", "/system/config/list,Time", "/system/dict/type/list,Time",
        "/system/invite/list,Time", "/monitor/operLog/list,Time", "/monitor/loginInfo/list,Time", "/monitor/jobLog/list,Time", "/resource/oss/list,CreateTime"})
    void halfOpenTimeRangesAreIgnored(String path, String suffix) {
        jdbc.update("insert into sys_oper_log(oper_id, title, oper_time) values (1, 't', '2026-01-01 00:00:00')");
        jdbc.update("insert into sys_login_info(info_id, user_name, login_time) values (1, 'a', '2026-01-01 00:00:00')");
        jdbc.update("insert into sys_oss(oss_id, file_name, original_name, file_suffix, url, service, create_time) values (1, 'a', 'a', '.png', 'http://x/a', 'minio', '2026-01-01 00:00:00')");
        jdbc.update("insert into sys_job_log(job_log_id, job_id, job_name, job_group, handler_key, trigger_source, status, start_time) values (1, 1, 'a', 'a', 'a', 'manual', '0', '2026-01-01 00:00:00')");
        jdbc.update("insert into sys_invite_code(invite_id, invite_code, status, create_by, create_time) values (1, 'a', '0', 1, '2026-01-01 00:00:00')");
        String all = admin.get(path).text();
        assertThat(all).contains("Id\"");
        assertThat(admin.get(path + "?params%5Bbegin" + suffix + "%5D=2999-01-01 00:00:00").text()).isEqualTo(all);
        assertThat(admin.get(path + "?params%5Bend" + suffix + "%5D=1999-01-01 00:00:00").text()).isEqualTo(all);
    }

    @Test
    void registrationThatWasNotStoredKeepsNothing() {
        config("sys.account.registerUser", true);
        mail.enable();
        ok(submit("/auth/email/code", with(captcha(), "scene", "register", "email", "new@example.com")));
        Map<String, Object> body = with(captcha(), "clientId", Api.PC_CLIENT, "grantType", "password", "username", "newbie", "password", "Passw0rd!",
            "email", "new@example.com", "emailCode", mail.mails().getLast().code());
        rejected(lostRegistration(body), "注册失败");
        assertThat(count("select count(*) from sys_user where user_name = 'newbie'")).isZero();
    }

    private Api.Reply lostRegistration(Map<String, Object> body) {
        database.affectNothing("SysUserMapper.insert");
        try {
            return submit("/auth/register", body);
        } finally {
            database.reset();
        }
    }

    @Test
    void invitationsCancelledMeanwhileAreReported() {
        ok(admin.post("/system/invite/generate", Map.of("generateCount", 1)));
        Long code = value("select invite_id from sys_invite_code", Long.class);
        rejected(lost("SysInviteCodeMapper.update", "PUT", "/system/invite/cancel", Map.of("inviteId", code, "canceledReason", "x")), "邀请码作废失败");
    }

    @Test
    void avatarIsNotReportedAsChangedWhenTheUserWasNotUpdated() {
        try (var storage = new cc.infoq.blackbox.support.ObjectStorageStub()) {
            jdbc.update("update sys_oss_config set endpoint = ? where oss_config_id = 1", storage.endpoint());
            context.getBean(cc.infoq.system.service.SysOssConfigService.class).init();
            database.affectNothing("SysUserMapper.update");
            rejected(admin.upload("POST", "/system/user/profile/avatar", "avatarfile", "me.png", "image/png", new byte[]{1}), "上传图片异常");
        }
    }
}
