package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Accounts;
import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cn.hutool.crypto.digest.BCrypt;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/** 依据 docs/specs/user-management/spec.md：后台用户维护、唯一性、自保护、数据范围与导入导出。 */
class UserManagementTest extends BlackboxCase {

    private static final long ZHANG = 2001L;
    private static final long LI = 2002L;
    private static final long WANG = 2003L;

    private final Map<String, Object> draft = Map.of("userName", "newbie", "nickName", "新人", "password", "Newbie@123",
        "deptId", 103, "roleIds", List.of(3), "postIds", List.of(2), "phonenumber", "13700000001", "email", "newbie@example.com");

    @BeforeEach
    void users() {
        accounts.user(ZHANG, "zhangsan", 103L, 3L);
        accounts.user(LI, "lisi", 104L, 4L);
        accounts.user(WANG, "wangwu", 108L, 3L);
        accounts.user(2004L, "removed", 103L);
        jdbc.update("update sys_user set del_flag = '1' where user_id = 2004");
        jdbc.update("update sys_user set status = '1', create_time = '2020-05-05 10:00:00' where user_id = ?", LI);
        jdbc.update("insert into sys_user_post(user_id, post_id) values (?, 2)", ZHANG);
    }

    private List<String> names(Api api, String query) {
        Api.Reply reply = api.get("/system/user/list" + query);
        ok(reply);
        assertThat(reply.total()).isEqualTo(reply.rows().size());
        return texts(reply.rows(), "userName");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                                   | admin,dept,owner,zhangsan,lisi,wangwu",
        "?userName=zhang                    | zhangsan",
        "?userName=ZHANGSAN                 | zhangsan",
        "?nickName=昵称li                    | lisi",
        "?status=1                          | lisi",
        "?phonenumber=00002003              | wangwu",
        "?userId=2001                       | zhangsan",
        "?userIds=2001,2003                 | zhangsan,wangwu",
        "?userIds=2001,2002&status=0        | zhangsan",
        "?excludeUserIds=1,3,4,2002         | zhangsan,wangwu",
        "?deptId=101                        | admin,zhangsan,lisi",
        "?deptId=102                        | dept,owner,wangwu",
        "?deptId=109                        | ''",
        "?params[beginTime]=2020-05-01 00:00:00&params[endTime]=2020-05-31 23:59:59 | lisi",
        "?params[beginTime]=2020-05-06 00:00:00&params[endTime]=2020-05-31 23:59:59 | ''",
        "?userName=nobody                   | ''"
    })
    void listAppliesEveryFilterAndNeverReturnsDeletedUsers(String query, String expected) {
        String encoded = query == null ? "" : query.replace("[", "%5B").replace("]", "%5D").replace("昵称", "%E6%98%B5%E7%A7%B0");
        assertThat(names(admin, encoded)).containsExactly(expected.isEmpty() ? new String[0] : expected.split(","));
    }

    @Test
    void listPagesInUserIdOrderAndHonoursRequestedSorting() {
        Api.Reply second = admin.get("/system/user/list?pageNum=2&pageSize=2");
        assertThat(second.total()).isEqualTo(6);
        assertThat(texts(second.rows(), "userName")).containsExactly("owner", "zhangsan");
        assertThat(texts(admin.get("/system/user/list?pageSize=2&orderByColumn=userName&isAsc=desc&excludeUserIds=1").rows(), "userName"))
            .hasSize(2).doesNotContain("admin");
        rejected(admin.get("/system/user/list?pageSize=2&orderByColumn=user_id;drop&isAsc=desc"), "");
        assertThat(count("select count(*) from sys_user")).isGreaterThan(6);
    }

    @Test
    void userQueriesNeverExposePasswords() {
        for (String path : List.of("/system/user/list", "/system/user/2001", "/system/user/getInfo", "/system/user/optionselect",
            "/system/user/list/dept/103", "/system/user/authRole/2001", "/system/user/profile")) {
            assertThat(admin.get(path).text()).as(path).doesNotContain("$2a$").doesNotContain("\"password\"");
        }
    }

    @Test
    void contactDetailsAreMaskedForCallersWhoCannotEditUsers() {
        assertThat(texts(as("system:user:list").get("/system/user/list?userId=2001").rows(), "phonenumber"))
            .containsExactly("139****2001");
        assertThat(texts(as("system:user:list", "system:user:edit").get("/system/user/list?userId=2001").rows(), "phonenumber"))
            .containsExactly("13900002001");
    }

    @Test
    void dataScopeLimitsVisibleUsers() {
        String list = "system:user:list";
        assertThat(names(anonymous.bearer(accounts.tokenScoped("1", 103L, list)), "")).contains("admin", "lisi", "wangwu");

        long custom = 2101L;
        accounts.role(custom, "custom", "2", list);
        jdbc.update("insert into sys_role_dept(role_id, dept_id) values (?, 104), (?, 108), (3, 103)", custom, custom);
        accounts.user(custom, "custom", 103L, custom);
        assertThat(names(asUser(custom), "")).containsExactly("dept", "lisi", "wangwu");

        assertThat(names(anonymous.bearer(accounts.tokenScoped("3", 104L, list)), "")).contains("lisi").doesNotContain("admin", "zhangsan", "wangwu");
        assertThat(names(anonymous.bearer(accounts.tokenScoped("4", 102L, list)), "")).contains("dept", "owner", "wangwu").doesNotContain("admin", "lisi");

        long self = 2105L;
        accounts.role(self, "self", "5", list);
        accounts.user(self, "self", 103L, self);
        assertThat(names(asUser(self), "")).isEmpty();
        jdbc.update("update sys_user set create_by = ? where user_id = ?", self, LI);
        assertThat(names(asUser(self), "")).containsExactly("lisi");

        long both = 2106L;
        accounts.role(both, "both", "6", list);
        accounts.user(both, "both", 109L, both);
        jdbc.update("update sys_user set create_by = ? where user_id = ?", both, LI);
        assertThat(names(asUser(both), "")).containsExactly("lisi", "both");
    }

    @Test
    void customScopeWithoutAnyDepartmentShowsNothing() {
        assertThat(names(anonymous.bearer(accounts.tokenScoped("2", 103L, "system:user:list")), "")).isEmpty();
    }

    @Test
    void createStoresHashedPasswordRolesAndPosts() {
        ok(admin.post("/system/user", draft));
        Map<String, Object> user = row("select * from sys_user where user_name = 'newbie'");
        assertThat((String) user.get("password")).startsWith("$2a$").satisfies(hash -> assertThat(BCrypt.checkpw("Newbie@123", hash)).isTrue());
        assertThat(user).containsEntry("nick_name", "新人").containsEntry("dept_id", 103L).containsEntry("phonenumber", "13700000001")
            .containsEntry("email", "newbie@example.com").containsEntry("create_by", Accounts.ADMIN).containsEntry("status", "0");
        Object id = user.get("user_id");
        assertThat(jdbc.queryForList("select role_id from sys_user_role where user_id = ?", Long.class, id)).containsExactly(3L);
        assertThat(jdbc.queryForList("select post_id from sys_user_post where user_id = ?", Long.class, id)).containsExactly(2L);
    }

    @Test
    void createRejectsDuplicateAccountPhoneAndEmailButAllowsEmptyContacts() {
        rejected(admin.post("/system/user", with(draft, "userName", "zhangsan")), "登录账号已存在");
        rejected(admin.post("/system/user", with(draft, "userName", "ZhangSan")), "登录账号已存在");
        rejected(admin.post("/system/user", with(draft, "phonenumber", "13900002001")), "手机号码已存在");
        rejected(admin.post("/system/user", with(draft, "email", "lisi@example.com")), "邮箱账号已存在");
        assertThat(count("select count(*) from sys_user where user_name = 'newbie'")).isZero();
        ok(admin.post("/system/user", with(draft, "userName", "nophone1", "phonenumber", "", "email", "")));
        ok(admin.post("/system/user", with(draft, "userName", "nophone2", "phonenumber", "", "email", "")));
    }

    @Test
    void createValidatesRequiredFieldsAndLengthBoundaries() {
        rejected(admin.post("/system/user", with(draft, "userName", " ")), "用户账号不能为空");
        rejected(admin.post("/system/user", with(draft, "nickName", "")), "用户昵称不能为空");
        rejected(admin.post("/system/user", with(draft, "password", "")), "密码不能为空");
        rejected(admin.post("/system/user", with(draft, "email", "not-an-email")), "邮箱格式不正确");
        rejected(admin.post("/system/user", with(draft, "userName", "u".repeat(31))), "用户账号长度不能超过30个字符");
        rejected(admin.post("/system/user", with(draft, "nickName", "昵".repeat(31))), "用户昵称长度不能超过30个字符");
        rejected(admin.post("/system/user", with(draft, "roleIds", List.of())), "用户角色不能为空");
        ok(admin.post("/system/user", with(draft, "userName", "u".repeat(30), "nickName", "昵".repeat(30))));
    }

    @Test
    void scriptMarkupIsStrippedBeforeItReachesTheDatabase() {
        ok(admin.post("/system/user", with(draft, "nickName", "<script>alert(1)</script>小明", "remark", "<img src=x onerror=alert(1)>")));
        Map<String, Object> user = row("select nick_name, remark from sys_user where user_name = 'newbie'");
        assertThat((String) user.get("nick_name")).doesNotContain("<").contains("小明");
        assertThat(String.valueOf(user.get("remark"))).doesNotContain("<");
    }

    @Test
    void createRejectsPhoneNumbersLongerThanTheColumn() {
        rejected(admin.post("/system/user", with(draft, "phonenumber", "137000000011")), "手机号码长度不能超过11个字符");
    }

    @Test
    void createIgnoresAttemptsToGrantTheSuperAdminRole() {
        ok(admin.post("/system/user", with(draft, "roleIds", List.of(1, 3))));
        assertThat(jdbc.queryForList("select role_id from sys_user_role where user_id = (select user_id from sys_user where user_name = 'newbie')", Long.class))
            .containsExactly(3L);
    }

    @Test
    void createRollsBackWhenRoleOrPostIsOutOfScope() {
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 104L, "system:user:add"));
        rejected(scoped.post("/system/user", with(draft, "deptId", 103)), "没有权限访问部门数据");
        rejected(scoped.post("/system/user", with(draft, "deptId", 104)), "没有权限访问岗位的数据");
        rejected(scoped.post("/system/user", with(draft, "deptId", 104, "postIds", List.of())), "没有权限访问角色的数据");
        rejected(admin.post("/system/user", with(draft, "roleIds", List.of(3, 88888))), "没有权限访问角色的数据");
        assertThat(count("select count(*) from sys_user where user_name = 'newbie'")).isZero();
    }

    @Test
    void duplicateSubmissionWithinTheWindowIsRejectedOnce() {
        ok(admin.post("/system/user", draft));
        rejected(admin.post("/system/user", draft), "不允许重复提交");
        redis.advance(java.time.Duration.ofSeconds(6));
        rejected(admin.post("/system/user", draft), "登录账号已存在");
    }

    private Map<String, Object> edited(Object... overrides) {
        return with(Map.of("userId", ZHANG, "userName", "zhangsan", "nickName", "张三", "deptId", 104,
            "roleIds", List.of(4), "postIds", List.of(4)), overrides);
    }

    @Test
    void editReplacesAssignmentsKeepsPasswordAndEndsExistingSessions() {
        Api session = asUser(ZHANG);
        ok(session.get("/system/user/getInfo"));
        ok(admin.put("/system/user", edited("password", "Hacked@123", "phonenumber", "13900002001")));
        Map<String, Object> user = row("select * from sys_user where user_id = ?", ZHANG);
        assertThat(user).containsEntry("nick_name", "张三").containsEntry("dept_id", 104L).containsEntry("password", Accounts.PASSWORD_HASH);
        assertThat(jdbc.queryForList("select role_id from sys_user_role where user_id = ?", Long.class, ZHANG)).containsExactly(4L);
        assertThat(jdbc.queryForList("select post_id from sys_user_post where user_id = ?", Long.class, ZHANG)).containsExactly(4L);
        assertThat(session.get("/system/user/getInfo").status()).isEqualTo(401);
    }

    @Test
    void editKeepsAssignmentsThatAreNotSubmitted() {
        ok(admin.put("/system/user", Map.of("userId", ZHANG, "userName", "zhangsan", "nickName", "只改昵称")));
        assertThat(count("select count(*) from sys_user_role where user_id = ? and role_id = 3", ZHANG)).isEqualTo(1);
        assertThat(count("select count(*) from sys_user_post where user_id = ? and post_id = 2", ZHANG)).isEqualTo(1);
    }

    @Test
    void editRejectsConflictsSuperAdminAndOutOfScopeTargets() {
        rejected(admin.put("/system/user", edited("userName", "lisi")), "登录账号已存在");
        rejected(admin.put("/system/user", edited("phonenumber", "13900002002")), "手机号码已存在");
        rejected(admin.put("/system/user", edited("email", "wangwu@example.com")), "邮箱账号已存在");
        rejected(admin.put("/system/user", edited("userId", 1, "userName", "admin")), "不允许操作超级管理员用户");
        rejected(admin.put("/system/user", edited("userId", 999999, "userName", "ghost", "roleIds", List.of(3))), "修改用户ghost信息失败");
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 104L, "system:user:edit"));
        rejected(scoped.put("/system/user", edited()), "没有权限访问用户数据");
        rejected(scoped.put("/system/user", edited("userId", LI, "userName", "lisi", "deptId", 103)), "没有权限访问部门数据");
        assertThat(value("select nick_name from sys_user where user_id = ?", String.class, ZHANG)).isEqualTo("昵称zhangsan");
    }

    @Test
    void deleteRemovesRelationsAndSessions() {
        Api session = asUser(ZHANG);
        jdbc.update("insert into sys_oauth_identity(identity_id, user_id, provider_code, provider_key, provider_subject) values (1, ?, 'github', 'k', 's')", ZHANG);
        ok(admin.delete("/system/user/" + ZHANG + "," + WANG));
        assertThat(count("select count(*) from sys_user where user_id in (?, ?) and del_flag = '0'", ZHANG, WANG)).isZero();
        assertThat(count("select count(*) from sys_user_role where user_id in (?, ?)", ZHANG, WANG)).isZero();
        assertThat(count("select count(*) from sys_user_post where user_id = ?", ZHANG)).isZero();
        assertThat(count("select count(*) from sys_oauth_identity where user_id = ?", ZHANG)).isZero();
        assertThat(count("select count(*) from sys_user where user_id = ? and del_flag = '0'", LI)).isEqualTo(1);
        assertThat(session.get("/system/user/getInfo").status()).isEqualTo(401);
    }

    @Test
    void deleteProtectsCurrentUserSuperAdminAndOutOfScopeUsers() {
        accounts.role(2201L, "remover", "3", "system:user:remove");
        accounts.user(2201L, "remover", 104L, 2201L);
        Api remover = asUser(2201L);
        rejected(remover.delete("/system/user/2201"), "当前用户不能删除");
        rejected(remover.delete("/system/user/" + LI + ",2201"), "当前用户不能删除");
        rejected(remover.delete("/system/user/1"), "不允许操作超级管理员用户");
        rejected(remover.delete("/system/user/" + LI + "," + ZHANG), "没有权限访问用户数据");
        rejected(admin.delete("/system/user/999999"), "删除用户失败");
        assertThat(count("select count(*) from sys_user where user_id in (1, 2201, ?, ?) and del_flag = '0'", LI, ZHANG)).isEqualTo(4);
        assertThat(count("select count(*) from sys_user_role where user_id = ?", LI)).isEqualTo(1);
        ok(remover.delete("/system/user/" + LI));
    }

    @Test
    void resetPasswordRequiresEncryptionStrongPasswordAndEndsSessions() {
        Map<String, Object> body = Map.of("userId", ZHANG, "password", "Reset@2027");
        assertThat(admin.put("/system/user/resetPwd", body).code()).isEqualTo(403);
        Api session = asUser(ZHANG);
        ok(admin.encrypted().put("/system/user/resetPwd", body));
        assertThat(BCrypt.checkpw("Reset@2027", value("select password from sys_user where user_id = ?", String.class, ZHANG))).isTrue();
        assertThat(session.get("/system/user/getInfo").status()).isEqualTo(401);
        rejected(admin.encrypted().put("/system/user/resetPwd", Map.of("userId", 1, "password", "Reset@2027")), "不允许操作超级管理员用户");
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 104L, "system:user:resetPwd"));
        rejected(scoped.encrypted().put("/system/user/resetPwd", Map.of("userId", WANG, "password", "Reset@2027")), "没有权限访问用户数据");
        assertThat(value("select password from sys_user where user_id = ?", String.class, WANG)).isEqualTo(Accounts.PASSWORD_HASH);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Aa@4567", "Aa@4567890123456789012345678901", "abcdefgh", "12345678", "Abcd 1234"})
    void resetPasswordRejectsWeakOrOutOfRangePasswords(String password) {
        Api.Reply reply = admin.encrypted().put("/system/user/resetPwd", Map.of("userId", ZHANG, "password", password));
        rejected(reply, "密码");
        assertThat(value("select password from sys_user where user_id = ?", String.class, ZHANG)).isEqualTo(Accounts.PASSWORD_HASH);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Aa@45678", "Aa@456789012345678901234567890"})
    void resetPasswordAcceptsBoundaryLengths(String password) {
        ok(admin.encrypted().put("/system/user/resetPwd", Map.of("userId", ZHANG, "password", password)));
    }

    @Test
    void disablingAUserEndsSessionsAndProtectedUsersCannotBeDisabled() {
        Api session = asUser(ZHANG);
        ok(admin.put("/system/user/changeStatus", Map.of("userId", ZHANG, "status", "1")));
        assertThat(value("select status from sys_user where user_id = ?", String.class, ZHANG)).isEqualTo("1");
        assertThat(session.get("/system/user/getInfo").status()).isEqualTo(401);
        rejected(admin.put("/system/user/changeStatus", Map.of("userId", 1, "status", "1")), "不允许操作超级管理员用户");
        rejected(admin.put("/system/user/changeStatus", Map.of("status", "1")), "用户ID不能为空");
        rejected(admin.put("/system/user/changeStatus", Map.of("userId", ZHANG)), "状态不能为空");
        assertThat(admin.put("/system/user/changeStatus", Map.of("userId", 999999, "status", "1")).code()).isEqualTo(500);
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 104L, "system:user:edit"));
        rejected(scoped.put("/system/user/changeStatus", Map.of("userId", WANG, "status", "1")), "没有权限访问用户数据");
        assertThat(value("select status from sys_user where user_id = ?", String.class, WANG)).isEqualTo("0");
    }

    @Test
    void detailReturnsAssignmentsAndHidesSuperAdminRoleForOrdinaryUsers() {
        Api.Reply reply = admin.get("/system/user/" + ZHANG);
        ok(reply);
        assertThat(reply.data().path("user").path("deptName").asString()).isEqualTo("研发部门");
        assertThat(longs(reply.data().path("user").path("roles"), "roleId")).containsExactly(3L);
        assertThat(reply.data().path("roleIds").valueStream().map(node -> node.asLong()).toList()).containsExactly(3L);
        assertThat(reply.data().path("postIds").valueStream().map(node -> node.asLong()).toList()).containsExactly(2L);
        assertThat(texts(reply.data().path("posts"), "postCode")).containsExactly("cto", "pm");
        assertThat(longs(reply.data().path("roles"), "roleId")).containsExactly(3L, 4L);
        assertThat(longs(admin.get("/system/user/1").data().path("roles"), "roleId")).containsExactly(1L, 3L, 4L);
    }

    @Test
    void detailWithoutIdListsAssignableRolesForTheCreateForm() {
        jdbc.update("update sys_role set status = '1' where role_id = 4");
        Api.Reply reply = admin.get("/system/user/");
        ok(reply);
        assertThat(longs(reply.data().path("roles"), "roleId")).containsExactly(3L);
        assertThat(reply.data().path("user").isNull() || reply.data().path("user").isMissingNode()).isTrue();
    }

    @Test
    void detailOfUserWithoutDepartmentOmitsPosts() {
        accounts.user(2301L, "nodept", null, 3L);
        Api.Reply reply = admin.get("/system/user/2301");
        ok(reply);
        assertThat(reply.data().path("posts").size()).isZero();
        assertThat(reply.data().path("roleIds").size()).isEqualTo(1);
    }

    @Test
    void detailOfMissingUserFailsWithABusinessReason() {
        rejected(admin.get("/system/user/999999"), "用户不存在");
        rejected(admin.get("/system/user/authRole/999999"), "用户不存在");
        rejected(as("system:user:query").get("/system/user/999999"), "没有权限访问用户数据");
    }

    @Test
    void grantRolesMarksCurrentRolesReplacesThemAndEndsSessions() {
        Api.Reply reply = admin.get("/system/user/authRole/" + ZHANG);
        assertThat(reply.data().path("roles").valueStream().filter(role -> role.path("flag").asBoolean()).map(role -> role.path("roleId").asLong()).toList())
            .containsExactly(3L);
        assertThat(longs(reply.data().path("roles"), "roleId")).doesNotContain(1L);
        Api session = asUser(ZHANG);
        ok(admin.send("PUT", "/system/user/authRole?userId=" + ZHANG + "&roleIds=4", null, null));
        assertThat(jdbc.queryForList("select role_id from sys_user_role where user_id = ?", Long.class, ZHANG)).containsExactly(4L);
        assertThat(session.get("/system/user/getInfo").status()).isEqualTo(401);
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 104L, "system:user:edit"));
        rejected(scoped.send("PUT", "/system/user/authRole?userId=" + WANG + "&roleIds=3", null, null), "没有权限访问用户数据");
    }

    @Test
    void grantingNoRoleMustNotPretendToSucceed() {
        rejected(admin.send("PUT", "/system/user/authRole?userId=" + ZHANG + "&roleIds=", null, null), "用户角色不能为空");
        assertThat(count("select count(*) from sys_user_role where user_id = ? and role_id = 3", ZHANG)).isEqualTo(1);
    }

    @Test
    void ordinaryAdministratorsCannotChangeSuperAdminRoles() {
        rejected(as("system:user:edit").send("PUT", "/system/user/authRole?userId=1&roleIds=3", null, null), "不允许操作超级管理员用户");
        assertThat(jdbc.queryForList("select role_id from sys_user_role where user_id = 1", Long.class)).containsExactly(1L);
    }

    @Test
    void optionSelectReturnsOnlyEnabledUsers() {
        assertThat(texts(admin.get("/system/user/optionselect").data(), "userName")).contains("zhangsan").doesNotContain("lisi", "removed");
        assertThat(texts(admin.get("/system/user/optionselect?userIds=2001,2002,2003").data(), "userName")).containsExactlyInAnyOrder("zhangsan", "wangwu");
        assertThat(texts(admin.get("/system/user/optionselect?deptId=108").data(), "userName")).containsExactlyInAnyOrder("dept", "wangwu");
    }

    @Test
    void departmentViewsSupportUserSelection() {
        assertThat(texts(admin.get("/system/user/list/dept/103").data(), "userName")).containsExactly("admin", "zhangsan");
        Api.Reply tree = admin.get("/system/user/deptTree");
        assertThat(texts(tree.data(), "label")).containsExactly("吊炸天有限公司");
        assertThat(texts(tree.data().path(0).path("children"), "label")).containsExactly("北京总公司", "广州分公司");
    }

    @Test
    void exportFollowsFiltersAndTranslatesCodes() {
        List<Map<String, String>> rows = excel(admin.send("POST", "/system/user/export?deptId=101&status=0", null, null));
        assertThat(rows.stream().map(row -> row.get("登录名称"))).containsExactly("admin", "zhangsan");
        assertThat(rows.get(1)).containsEntry("部门名称", "研发部门").containsEntry("部门负责人", "admin").containsEntry("帐号状态", "正常")
            .containsEntry("用户性别", "男").containsEntry("手机号码", "13900002001");
        assertThat(excel(admin.send("POST", "/system/user/export?userName=wang", null, null))).singleElement()
            .satisfies(row -> assertThat(row).containsEntry("登录名称", "wangwu"));
    }

    /** 导出使用独立的 SQL，筛选结果必须与列表一致。 */
    @ParameterizedTest
    @ValueSource(strings = {"", "?userName=zhang", "?nickName=昵称li", "?status=1", "?phonenumber=00002003", "?deptId=102", "?userName=nobody",
        "?params[beginTime]=2020-05-01 00:00:00&params[endTime]=2020-05-31 23:59:59", "?params[beginTime]=2999-01-01 00:00:00", "?params[endTime]=1999-01-01 00:00:00",
        "?userIds=1,2001", "?excludeUserIds=1,2001", "?userIds=1,2001&excludeUserIds=1"})
    void exportContainsTheSameUsersAsTheList(String query) {
        String encoded = query.replace("[", "%5B").replace("]", "%5D").replace("昵称", "%E6%98%B5%E7%A7%B0");
        assertThat(excel(admin.send("POST", "/system/user/export" + encoded, null, null)).stream().map(row -> row.get("登录名称")).toList()).isEqualTo(names(admin, encoded));
    }

    private static final Object[] HEADER = {"用户序号", "部门编号", "登录名称", "用户名称", "用户邮箱", "手机号码", "用户性别", "帐号状态"};

    private Api.Reply importUsers(Api api, boolean update, Object[]... rows) {
        return api.upload("POST", "/system/user/importData?updateSupport=" + update, "file", "users.xlsx",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            workbook(Stream.concat(Stream.<Object[]>of(HEADER), Stream.of(rows)).toArray(Object[][]::new)));
    }

    @Test
    void importCreatesUsersWithTheConfiguredInitialPassword() {
        Api.Reply reply = importUsers(admin, false, new Object[]{"", 103, "imported", "导入", "imported@example.com", "13711112222", "女", "停用"});
        ok(reply);
        assertThat(reply.msg() + reply.data()).contains("共 1 条").contains("imported 导入成功");
        Map<String, Object> user = row("select * from sys_user where user_name = 'imported'");
        assertThat(user).containsEntry("sex", "1").containsEntry("status", "1").containsEntry("dept_id", 103L).containsEntry("create_by", 1L);
        assertThat(BCrypt.checkpw("123456", (String) user.get("password"))).isTrue();
    }

    @Test
    void importUpdatesExistingUsersOnlyWhenAllowed() {
        Object[] line = {"", 104, "zhangsan", "导入改名", "zhangsan@example.com", "13900002001", "男", "正常"};
        rejected(importUsers(admin, false, line), "账号 zhangsan 已存在");
        assertThat(value("select nick_name from sys_user where user_id = ?", String.class, ZHANG)).isEqualTo("昵称zhangsan");
        ok(importUsers(admin, true, line));
        assertThat(row("select nick_name, dept_id, password from sys_user where user_id = ?", ZHANG))
            .containsEntry("nick_name", "导入改名").containsEntry("dept_id", 104L).containsEntry("password", Accounts.PASSWORD_HASH);
        Api.Reply both = importUsers(admin, true, line, new Object[]{"", 103, "second", "第二个", "", "", "男", "正常"});
        ok(both);
        assertThat(both.msg() + both.data()).contains("共 2 条").contains("1、账号 zhangsan 更新成功").contains("2、账号 second 导入成功");
    }

    @Test
    void importReportsEachInvalidRowAndEscapesHtml() {
        Api.Reply reply = importUsers(admin, true,
            new Object[]{"", 103, "goodrow", "好", "", "", "男", "正常"},
            new Object[]{"", 103, "badmail", "坏", "not-mail", "", "男", "正常"},
            new Object[]{"", 103, "admin", "改超管", "", "", "男", "正常"});
        rejected(reply, "共 2 条数据格式不正确");
        assertThat(reply.msg()).contains("badmail").contains("邮箱格式不正确").contains("不允许操作超级管理员用户");
        assertThat(value("select nick_name from sys_user where user_id = 1", String.class)).isEqualTo("Pontus");
        Api.Reply script = importUsers(admin, false, new Object[]{"", 103, "<img src=x onerror=1>evil", "坏", "", "", "男", "正常"});
        rejected(script, "导入失败");
        assertThat(script.msg()).doesNotContain("<img");
    }

    @Test
    void exportCanBeLimitedToChosenUsers() {
        assertThat(excel(admin.send("POST", "/system/user/export?userIds=1," + ZHANG + "&excludeUserIds=1", null, null)))
            .singleElement().satisfies(row -> assertThat(row).containsEntry("登录名称", "zhangsan"));
    }

    @Test
    void importStopsWithASystemErrorWhenTheDatabaseIsUnavailable() {
        database.fail("SysUserMapper.selectList");
        Api.Reply reply;
        try {
            reply = importUsers(admin, false, new Object[]{"", 103, "first", "甲", "", "", "男", "正常"}, new Object[]{"", 103, "second", "乙", "", "", "男", "正常"});
        } finally {
            database.reset();
        }
        assertThat(reply.code()).isEqualTo(500);
        assertThat(reply.msg()).doesNotContain("内容无法识别").doesNotContain("导入成功").doesNotContain("simulated failure");
        assertThat(count("select count(*) from sys_user where user_name in ('first', 'second')")).isZero();
    }

    @Test
    void importRejectsOnlyTheRowsWithUnreadableCells() {
        Api.Reply reply = importUsers(admin, false,
            new Object[]{"", 103, "before", "前", "", "", "男", "正常"},
            new Object[]{"", 103, "typo", "错", "", "", "男", "停止"},
            new Object[]{"", "研发", "baddept", "错", "", "", "男", "正常"},
            new Object[]{"", 103, "after", "后", "", "", "女", "停用"});
        rejected(reply, "共 2 条数据格式不正确");
        assertThat(reply.msg()).contains("1、第 3 行第 8 列内容无法识别").contains("2、第 4 行第 2 列内容无法识别");
        assertThat(jdbc.queryForList("select user_name from sys_user where user_name in ('before', 'typo', 'baddept', 'after') order by user_id", String.class))
            .containsExactly("before", "after");
        assertThat(row("select sex, status from sys_user where user_name = 'after'")).containsEntry("sex", "1").containsEntry("status", "1");
    }

    @Test
    void importEnforcesTheSamePhoneEmailAndDepartmentRulesAsManualCreation() {
        rejected(importUsers(admin, false, new Object[]{"", 103, "dupphone", "重", "", "13900002001", "男", "正常"}), "手机号码已存在");
        rejected(importUsers(admin, false, new Object[]{"", 103, "dupmail", "重", "lisi@example.com", "", "男", "正常"}), "邮箱账号已存在");
        rejected(importUsers(admin, true, new Object[]{"", 103, "zhangsan", "重", "lisi@example.com", "", "男", "正常"}), "邮箱账号已存在");
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 104L, "system:user:import"));
        rejected(importUsers(scoped, false, new Object[]{"", 103, "outside", "外", "", "", "男", "正常"}), "没有权限访问部门数据");
        assertThat(count("select count(*) from sys_user where user_name in ('dupphone', 'dupmail', 'outside')")).isZero();
        long outsider = value("select user_id from sys_user where user_name = 'lisi'", Long.class);
        jdbc.update("update sys_user set dept_id = 103 where user_id = ?", outsider);
        rejected(importUsers(scoped, true, new Object[]{"", 104, "lisi", "抢走", "", "", "男", "正常"}), "没有权限访问用户数据");
        rejected(importUsers(admin, true, new Object[]{"", 104, "lisi", "名".repeat(31), "", "", "男", "正常"}), "用户昵称长度不能超过30个字符");
        assertThat(row("select dept_id, nick_name from sys_user where user_id = ?", outsider)).containsEntry("dept_id", 103L).doesNotContainEntry("nick_name", "抢走");
    }

    @Test
    void importTemplateContainsOnlyTheHeader() {
        Api.Reply reply = admin.send("POST", "/system/user/importTemplate", null, null);
        assertThat(excel(reply)).isEmpty();
        assertThat(reply.raw().headers().firstValue("Content-Disposition").orElse("")).contains("xlsx");
    }

    @Test
    void currentUserInfoIgnoresDataScopeAndFailsWhenTheAccountIsGone() {
        accounts.role(2401L, "selfonly", "5", "system:notice:list", "system:notice:query");
        accounts.user(2401L, "selfonly", 104L, 2401L);
        Api owner = asUser(2401L);
        Api.Reply reply = owner.get("/system/user/getInfo");
        ok(reply);
        assertThat(reply.data().path("user").path("userName").asString()).isEqualTo("selfonly");
        assertThat(reply.data().path("roles").valueStream().map(node -> node.asString()).toList()).containsExactly("selfonly");
        assertThat(reply.data().path("permissions").valueStream().map(node -> node.asString()).toList())
            .containsExactlyInAnyOrder("system:notice:list", "system:notice:query");
        Api.Reply root = admin.get("/system/user/getInfo");
        assertThat(root.data().path("permissions").path(0).asString()).isEqualTo("*:*:*");
        assertThat(root.data().path("roles").path(0).asString()).isEqualTo("superadmin");
        jdbc.update("update sys_user set del_flag = '1' where user_id = 2401");
        rejected(owner.get("/system/user/getInfo"), "没有权限访问用户数据");
    }

    @Test
    void contactDetailsMayBeLeftEmpty() {
        accounts.role(8690L, "staff90", "5");
        accounts.user(8691L, "erin", 103L, 8690L);
        ok(admin.put("/system/user", Map.of("userId", 8691, "deptId", 103, "userName", "erin", "nickName", "昵称", "email", "", "phonenumber", "", "status", "0", "roleIds", java.util.List.of(8690))));
        assertThat(row("select email, phonenumber from sys_user where user_id = 8691")).containsEntry("email", "").containsEntry("phonenumber", "");
    }

    @Test
    void onlyTheSuperAdministratorIsOfferedTheSuperAdministratorRole() {
        accounts.user(8691L, "erin", 103L);
        Api.Reply assignment = admin.get("/system/user/authRole/8691");
        assertThat(assignment.data().path("user").path("userName").asString()).isEqualTo("erin");
        rejected(anonymous.bearer(accounts.tokenScoped("3", 104L, "system:user:query")).get("/system/user/authRole/8691"), "没有权限访问用户数据");
        assertThat(longs(admin.get("/system/user/authRole/1").data().path("roles"), "roleId")).contains(1L);
        assertThat(longs(admin.get("/system/user/authRole/8691").data().path("roles"), "roleId")).doesNotContain(1L).contains(3L);
    }

    @Test
    void usersCanBeCreatedWithoutContactDetails() {
        accounts.role(8690L, "staff90", "5");
        ok(admin.post("/system/user", Map.of("deptId", 103, "userName", "quiet", "nickName", "昵称", "password", "Passw0rd!", "status", "0", "roleIds", java.util.List.of(8690))));
        assertThat(count("select count(*) from sys_user where user_name = 'quiet'")).isEqualTo(1);
    }

    @Test
    void emailsStayUniqueWhenEditing() {
        accounts.role(8690L, "staff90", "5");
        accounts.user(8691L, "erin", 103L, 8690L);
        accounts.user(8692L, "frank", 103L, 8690L);
        jdbc.update("update sys_user set email = 'taken@example.com' where user_id = 8692");
        rejected(admin.put("/system/user", Map.of("userId", 8691, "deptId", 103, "userName", "erin", "nickName", "昵称", "email", "taken@example.com", "status", "0", "roleIds", java.util.List.of(8690))), "邮箱账号已存在");
        assertThat(count("select count(*) from sys_user where email = 'taken@example.com'")).isEqualTo(1);
        ok(admin.put("/system/user", Map.of("userId", 8691, "deptId", 103, "userName", "erin", "nickName", "昵称", "email", "erin@example.com", "status", "0", "roleIds", java.util.List.of(8690))));
        assertThat(value("select email from sys_user where user_id = 8691", String.class)).isEqualTo("erin@example.com");
    }

    @Test
    void importsOnlyReportASummary() {
        accounts.actAs(1L);
        var result = new cc.infoq.system.listener.SysUserImportListener(false).getExcelResult();
        assertThat(result.getList()).as("导入结果不回传用户数据").isNull();
        assertThat(result.getErrorList()).isNull();
    }
}
