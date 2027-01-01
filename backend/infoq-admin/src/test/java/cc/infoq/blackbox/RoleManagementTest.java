package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 角色维护：内置角色保护、唯一性、菜单与数据范围授权、用户授权，以及权限变更后的会话撤销。 */
class RoleManagementTest extends BlackboxCase {

    private static final long SALES = 3001L;
    private static final long AUDIT = 3002L;
    private static final long MEMBER = 3101L;
    private static final long OTHER = 3102L;

    private final Map<String, Object> draft = Map.of("roleName", "客服", "roleKey", "support", "roleSort", 5, "status", "0",
        "menuIds", List.of(1, 100), "remark", "备注");

    @BeforeEach
    void roles() {
        accounts.role(SALES, "sales", "3", "system:notice:list", "system:notice:query");
        accounts.role(AUDIT, "audit", "5", "monitor:operLog:list");
        jdbc.update("update sys_role set create_dept = 104, create_by = ?, create_time = '2020-05-05 10:00:00', role_sort = 8 where role_id = ?", MEMBER, AUDIT);
        accounts.user(MEMBER, "member", 103L, SALES);
        accounts.user(OTHER, "other", 104L, SALES);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                              | superadmin,deptadmin,owner,audit,sales",
        "?roleName=角色3001             | sales",
        "?roleKey=ADMIN                | superadmin,deptadmin",
        "?status=1                     | ''",
        "?roleId=3002                  | audit",
        "?params[beginTime]=2020-05-05 00:00:00&params[endTime]=2020-05-05 23:59:59 | audit",
        "?params[beginTime]=2020-05-06 00:00:00&params[endTime]=2020-05-07 23:59:59 | ''"
    })
    void listFiltersAndSortsByDisplayOrder(String query, String expected) {
        String encoded = query == null ? "" : query.replace("[", "%5B").replace("]", "%5D").replace("角色", "%E8%A7%92%E8%89%B2");
        Api.Reply reply = admin.get("/system/role/list" + encoded);
        ok(reply);
        assertThat(texts(reply.rows(), "roleKey")).containsExactly(expected.isEmpty() ? new String[0] : expected.split(","));
    }

    @Test
    void dataScopeLimitsVisibleRolesAndDetails() {
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 104L, "system:role:list", "system:role:query", "system:role:edit"));
        assertThat(texts(scoped.get("/system/role/list").rows(), "roleKey")).containsExactly("audit");
        ok(scoped.get("/system/role/" + AUDIT));
        rejected(scoped.get("/system/role/" + SALES), "没有权限访问部分角色数据");
        rejected(scoped.put("/system/role", with(draft, "roleId", SALES, "roleKey", "sales")), "没有权限访问部分角色数据");
        rejected(scoped.put("/system/role/changeStatus", Map.of("roleId", SALES, "status", "0")), "没有权限访问部分角色数据");
        rejected(scoped.put("/system/role/dataScope", Map.of("roleId", SALES, "dataScope", "1")), "没有权限访问部分角色数据");
        assertThat(texts(scoped.get("/system/role/optionselect").data(), "roleKey")).containsExactly("audit");
    }

    @Test
    void detailReturnsTheStoredRole() {
        Api.Reply reply = admin.get("/system/role/" + AUDIT);
        assertThat(reply.data().path("roleKey").asString()).isEqualTo("audit");
        assertThat(reply.data().path("dataScope").asString()).isEqualTo("5");
    }

    @Test
    void createPersistsRoleWithMenus() {
        ok(admin.post("/system/role", draft));
        Map<String, Object> role = row("select * from sys_role where role_key = 'support'");
        assertThat(role).containsEntry("role_name", "客服").containsEntry("role_sort", 5).containsEntry("status", "0").containsEntry("create_by", 1L);
        assertThat(jdbc.queryForList("select menu_id from sys_role_menu where role_id = ? order by menu_id", Long.class, role.get("role_id")))
            .containsExactly(1L, 100L);
    }

    @Test
    void createAllowsARoleWithoutMenus() {
        ok(admin.post("/system/role", Map.of("roleName", "空角色", "roleKey", "empty", "roleSort", 1, "status", "0")));
        ok(admin.post("/system/role", Map.of("roleName", "空角色2", "roleKey", "empty2", "roleSort", 1, "status", "0", "menuIds", List.of())));
        assertThat(count("select count(*) from sys_role_menu where role_id in (select role_id from sys_role where role_key like 'empty%')")).isZero();
    }

    @Test
    void createRejectsDuplicatesAndBuiltInKeys() {
        rejected(admin.post("/system/role", with(draft, "roleName", "仅本人")), "角色名称已存在");
        rejected(admin.post("/system/role", with(draft, "roleKey", "owner")), "角色权限已存在");
        rejected(admin.post("/system/role", with(draft, "roleKey", "superadmin")), "不允许使用系统内置管理员角色标识符");
        rejected(admin.post("/system/role", with(draft, "roleKey", "admin")), "不允许使用系统内置管理员角色标识符");
        assertThat(count("select count(*) from sys_role where role_name = '客服'")).isZero();
    }

    @Test
    void createValidatesRequiredFieldsAndLengths() {
        rejected(admin.post("/system/role", with(draft, "roleName", "")), "角色名称不能为空");
        rejected(admin.post("/system/role", with(draft, "roleKey", " ")), "角色权限字符串不能为空");
        rejected(admin.post("/system/role", Map.of("roleName", "a", "roleKey", "b")), "显示顺序不能为空");
        rejected(admin.post("/system/role", with(draft, "status", "")), "角色状态不能为空");
        rejected(admin.post("/system/role", with(draft, "dataScope", "0")), "数据范围不合法");
        rejected(admin.put("/system/role", with(draft, "roleId", SALES, "dataScope", "7")), "数据范围不合法");
        rejected(admin.post("/system/role", with(draft, "roleName", "名".repeat(31))), "角色名称长度不能超过30个字符");
        rejected(admin.post("/system/role", with(draft, "roleKey", "k".repeat(101))), "权限字符长度不能超过100个字符");
        ok(admin.post("/system/role", with(draft, "roleName", "名".repeat(30), "roleKey", "k".repeat(100))));
    }

    @Test
    void editReplacesMenusAndEndsSessionsOfAssignedUsers() {
        Api session = asUser(MEMBER);
        ok(session.get("/system/notice/list"));
        ok(admin.put("/system/role", with(draft, "roleId", SALES, "roleKey", "sales2", "menuIds", List.of(100))));
        assertThat(row("select role_name, role_key from sys_role where role_id = ?", SALES)).containsEntry("role_name", "客服").containsEntry("role_key", "sales2");
        assertThat(jdbc.queryForList("select menu_id from sys_role_menu where role_id = ?", Long.class, SALES)).containsExactly(100L);
        assertThat(session.get("/system/notice/list").status()).isEqualTo(401);
        assertThat(asUser(MEMBER).get("/system/notice/list").status()).isEqualTo(403);
    }

    @Test
    void editKeepsMenusThatAreNotSubmittedButClearsAnExplicitlyEmptySelection() {
        ok(admin.put("/system/role", Map.of("roleId", SALES, "roleName", "只改名称", "roleKey", "sales", "roleSort", 1)));
        assertThat(count("select count(*) from sys_role_menu where role_id = ?", SALES)).isEqualTo(2);
        ok(admin.put("/system/role", Map.of("roleId", SALES, "roleName", "只改名称", "roleKey", "sales", "roleSort", 1, "menuIds", List.of())));
        assertThat(count("select count(*) from sys_role_menu where role_id = ?", SALES)).isZero();
    }

    @Test
    void editRejectsProtectedConflictingAndMissingRoles() {
        rejected(admin.put("/system/role", with(draft, "roleId", 1, "roleKey", "superadmin")), "不允许操作超级管理员角色");
        rejected(admin.put("/system/role", with(draft, "roleId", SALES, "roleName", "仅本人")), "角色名称已存在");
        rejected(admin.put("/system/role", with(draft, "roleId", SALES, "roleKey", "owner")), "角色权限已存在");
        rejected(admin.put("/system/role", with(draft, "roleId", SALES, "roleKey", "admin")), "不允许使用系统内置管理员角色标识符");
        rejected(admin.put("/system/role", with(draft, "roleId", 999999)), "角色不存在");
        rejected(admin.put("/system/role", with(draft, "roleId", SALES, "roleKey", "sales", "status", "1")), "角色已分配，不能禁用");
        jdbc.update("update sys_role set role_key = 'admin' where role_id = ?", AUDIT);
        rejected(admin.put("/system/role", with(draft, "roleId", AUDIT, "roleKey", "renamed")), "不允许修改系统内置管理员角色标识符");
        assertThat(value("select role_name from sys_role where role_id = ?", String.class, SALES)).isEqualTo("角色3001");
        assertThat(count("select count(*) from sys_role_menu where role_id = ?", SALES)).isEqualTo(2);
    }

    @Test
    void editWithoutAssignedUsersDoesNotTouchOtherSessions() {
        Api session = asUser(MEMBER);
        ok(admin.put("/system/role", with(draft, "roleId", AUDIT, "roleKey", "audit")));
        ok(session.get("/system/notice/list"));
    }

    @Test
    void dataScopeChangeReplacesDepartmentsEndsSessionsAndTakesEffectImmediately() {
        jdbc.update("delete from sys_role_menu where role_id = ?", SALES);
        jdbc.update("insert into sys_role_menu(role_id, menu_id) select ?, menu_id from sys_menu where perms = 'system:user:list'", SALES);
        jdbc.update("update sys_role set data_scope = '2' where role_id = ?", SALES);
        jdbc.update("insert into sys_role_dept(role_id, dept_id) values (?, 104)", SALES);
        Api session = asUser(MEMBER);
        assertThat(texts(session.get("/system/user/list").rows(), "userName")).containsExactly("other");

        ok(admin.put("/system/role/dataScope", Map.of("roleId", SALES, "roleKey", "sales", "roleName", "角色3001", "dataScope", "2", "deptIds", List.of(102))));

        assertThat(session.get("/system/user/list").status()).isEqualTo(401);
        assertThat(jdbc.queryForList("select dept_id from sys_role_dept where role_id = ?", Long.class, SALES)).containsExactly(102L);
        assertThat(texts(asUser(MEMBER).get("/system/user/list").rows(), "userName")).containsExactly("owner");
    }

    @Test
    void dataScopeCanBeChangedToAnOptionWithoutDepartments() {
        jdbc.update("insert into sys_role_dept(role_id, dept_id) values (?, 104)", SALES);
        ok(admin.put("/system/role/dataScope", Map.of("roleId", SALES, "dataScope", "1")));
        assertThat(value("select data_scope from sys_role where role_id = ?", String.class, SALES)).isEqualTo("1");
        assertThat(count("select count(*) from sys_role_dept where role_id = ?", SALES)).isZero();
        rejected(admin.put("/system/role/dataScope", Map.of("roleId", 1, "dataScope", "5")), "不允许操作超级管理员角色");
        rejected(admin.put("/system/role/dataScope", Map.of("roleId", 999999, "dataScope", "5")), "角色不存在");
        rejected(admin.put("/system/role/dataScope", Map.of("roleId", SALES)), "数据范围不能为空");
        rejected(admin.put("/system/role/dataScope", Map.of("dataScope", "1")), "角色ID不能为空");
    }

    @Test
    void dataScopeRejectsUnknownOptions() {
        rejected(admin.put("/system/role/dataScope", Map.of("roleId", SALES, "dataScope", "9")), "数据范围");
        assertThat(value("select data_scope from sys_role where role_id = ?", String.class, SALES)).isEqualTo("3");
    }

    @Test
    void statusChangeProtectsAssignedAndBuiltInRoles() {
        rejected(admin.put("/system/role/changeStatus", Map.of("roleId", SALES, "status", "1")), "角色已分配，不能禁用");
        ok(admin.put("/system/role/changeStatus", Map.of("roleId", AUDIT, "status", "1")));
        assertThat(value("select status from sys_role where role_id = ?", String.class, AUDIT)).isEqualTo("1");
        assertThat(texts(admin.get("/system/role/optionselect").data(), "roleKey")).doesNotContain("audit").contains("sales");
        ok(admin.put("/system/role/changeStatus", Map.of("roleId", AUDIT, "status", "0")));
        ok(admin.put("/system/role/changeStatus", Map.of("roleId", SALES, "status", "0")));
        rejected(admin.put("/system/role/changeStatus", Map.of("roleId", 1, "status", "1")), "不允许操作超级管理员角色");
        rejected(admin.put("/system/role/changeStatus", Map.of("roleId", AUDIT)), "状态不能为空");
    }

    @Test
    void deleteRemovesRelationsButProtectsAssignedBuiltInAndOutOfScopeRoles() {
        jdbc.update("insert into sys_role_dept(role_id, dept_id) values (?, 104)", AUDIT);
        rejected(admin.delete("/system/role/" + AUDIT + "," + SALES), "角色3001已分配，不能删除");
        rejected(admin.delete("/system/role/1"), "不允许操作超级管理员角色");
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 103L, "system:role:remove"));
        rejected(scoped.delete("/system/role/" + AUDIT), "没有权限访问部分角色数据");
        assertThat(count("select count(*) from sys_role_menu where role_id = ?", AUDIT)).isEqualTo(1);

        ok(admin.delete("/system/role/" + AUDIT));
        assertThat(count("select count(*) from sys_role where role_id = ? and del_flag = '0'", AUDIT)).isZero();
        assertThat(count("select count(*) from sys_role_menu where role_id = ?", AUDIT)).isZero();
        assertThat(count("select count(*) from sys_role_dept where role_id = ?", AUDIT)).isZero();
        assertThat(count("select count(*) from sys_role where role_id = ? and del_flag = '0'", SALES)).isEqualTo(1);
        assertThat(admin.delete("/system/role/999999").code()).isEqualTo(500);
    }

    @Test
    void optionSelectFiltersByIds() {
        assertThat(texts(admin.get("/system/role/optionselect?roleIds=3,4").data(), "roleKey")).containsExactlyInAnyOrder("deptadmin", "owner");
        assertThat(texts(admin.get("/system/role/optionselect").data(), "roleKey")).hasSize(5);
    }

    @Test
    void allocatedAndUnallocatedListsPartitionUsers() {
        assertThat(texts(admin.get("/system/role/authUser/allocatedList?roleId=" + SALES).rows(), "userName")).containsExactly("member", "other");
        assertThat(texts(admin.get("/system/role/authUser/allocatedList?roleId=" + SALES + "&userName=oth").rows(), "userName")).containsExactly("other");
        assertThat(texts(admin.get("/system/role/authUser/allocatedList?roleId=" + SALES + "&phonenumber=00003101").rows(), "userName")).containsExactly("member");
        jdbc.update("update sys_user set status = '1' where user_id = ?", OTHER);
        assertThat(texts(admin.get("/system/role/authUser/allocatedList?roleId=" + SALES + "&status=1").rows(), "userName")).containsExactly("other");

        assertThat(texts(admin.get("/system/role/authUser/unallocatedList?roleId=" + SALES).rows(), "userName")).containsExactly("admin", "dept", "owner");
        assertThat(texts(admin.get("/system/role/authUser/unallocatedList?roleId=" + SALES + "&userName=dep").rows(), "userName")).containsExactly("dept");
        assertThat(texts(admin.get("/system/role/authUser/unallocatedList?roleId=" + SALES + "&phonenumber=158").rows(), "userName")).containsExactly("admin");
        assertThat(texts(admin.get("/system/role/authUser/unallocatedList?roleId=" + AUDIT).rows(), "userName"))
            .containsExactly("admin", "dept", "owner", "member", "other");
    }

    @Test
    void deletedUsersNeverAppearInAllocationLists() {
        jdbc.update("update sys_user set del_flag = '1' where user_id in (?, 3)", OTHER);
        assertThat(texts(admin.get("/system/role/authUser/allocatedList?roleId=" + SALES).rows(), "userName")).containsExactly("member");
        assertThat(texts(admin.get("/system/role/authUser/unallocatedList?roleId=" + SALES).rows(), "userName")).containsExactly("admin", "owner");
    }

    @Test
    void revokingUsersEndsTheirSessionsOnly() {
        Api member = asUser(MEMBER);
        Api other = asUser(OTHER);
        ok(admin.put("/system/role/authUser/cancel", Map.of("userId", MEMBER, "roleId", SALES)));
        assertThat(count("select count(*) from sys_user_role where role_id = ?", SALES)).isEqualTo(1);
        assertThat(member.get("/system/user/getInfo").status()).isEqualTo(401);
        ok(other.get("/system/user/getInfo"));
        ok(admin.send("PUT", "/system/role/authUser/cancelAll?roleId=" + SALES + "&userIds=" + MEMBER + "," + OTHER, null, null));
        assertThat(count("select count(*) from sys_user_role where role_id = ?", SALES)).isZero();
        assertThat(other.get("/system/user/getInfo").status()).isEqualTo(401);
    }

    @Test
    void revokingNothingReportsFailureAndKeepsSessions() {
        Api member = asUser(MEMBER);
        assertThat(admin.put("/system/role/authUser/cancel", Map.of("userId", MEMBER, "roleId", AUDIT)).code()).isEqualTo(500);
        assertThat(admin.send("PUT", "/system/role/authUser/cancelAll?roleId=" + AUDIT + "&userIds=" + MEMBER, null, null).code()).isEqualTo(500);
        ok(member.get("/system/user/getInfo"));
    }

    @Test
    void grantingUsersAddsTheRoleAndEndsSessions() {
        Api member = asUser(MEMBER);
        ok(admin.send("PUT", "/system/role/authUser/selectAll?roleId=" + AUDIT + "&userIds=" + MEMBER + "," + OTHER, null, null));
        assertThat(jdbc.queryForList("select user_id from sys_user_role where role_id = ? order by user_id", Long.class, AUDIT)).containsExactly(MEMBER, OTHER);
        assertThat(member.get("/system/user/getInfo").status()).isEqualTo(401);
    }

    @Test
    void userAssignmentProtectsSuperAdminRoleAndTheOperator() {
        long operator = 3201L;
        accounts.role(operator, "operator", "1", "system:role:edit");
        accounts.user(operator, "operator", 103L, operator);
        Api api = asUser(operator);
        String self = "&userIds=" + MEMBER + "," + operator;
        rejected(api.put("/system/role/authUser/cancel", Map.of("userId", operator, "roleId", operator)), "不允许修改当前用户角色");
        rejected(api.send("PUT", "/system/role/authUser/cancelAll?roleId=" + SALES + self, null, null), "不允许修改当前用户角色");
        rejected(api.send("PUT", "/system/role/authUser/selectAll?roleId=" + AUDIT + self, null, null), "不允许修改当前用户角色");
        rejected(api.put("/system/role/authUser/cancel", Map.of("userId", 1, "roleId", 1)), "不允许操作超级管理员角色");
        rejected(api.send("PUT", "/system/role/authUser/cancelAll?roleId=1&userIds=1", null, null), "不允许操作超级管理员角色");
        rejected(api.send("PUT", "/system/role/authUser/selectAll?roleId=1&userIds=" + MEMBER, null, null), "不允许操作超级管理员角色");
        rejected(api.put("/system/role/authUser/cancel", Map.of("userId", MEMBER)), "角色ID不能为空");
        assertThat(count("select count(*) from sys_user_role where role_id = 1")).isEqualTo(1);
        assertThat(count("select count(*) from sys_user_role where role_id = ?", AUDIT)).isZero();
    }

    @Test
    void userAssignmentRequiresAccessToTheRole() {
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 104L, "system:role:edit"));
        String target = "?roleId=" + SALES + "&userIds=" + MEMBER;
        rejected(scoped.send("PUT", "/system/role/authUser/selectAll" + target, null, null), "没有权限访问部分角色数据");
        rejected(scoped.send("PUT", "/system/role/authUser/cancelAll" + target, null, null), "没有权限访问部分角色数据");
        rejected(scoped.put("/system/role/authUser/cancel", Map.of("userId", MEMBER, "roleId", SALES)), "没有权限访问部分角色数据");
        assertThat(count("select count(*) from sys_user_role where role_id = ?", SALES)).isEqualTo(2);
    }

    @Test
    void userAssignmentRequiresAccessToEveryUser() {
        jdbc.update("update sys_role set create_dept = 104 where role_id = ?", SALES);
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 104L, "system:role:edit"));
        String both = "&userIds=" + OTHER + "," + MEMBER;
        rejected(scoped.send("PUT", "/system/role/authUser/selectAll?roleId=" + AUDIT + both, null, null), "没有权限访问用户数据");
        rejected(scoped.send("PUT", "/system/role/authUser/cancelAll?roleId=" + SALES + both, null, null), "没有权限访问用户数据");
        rejected(scoped.put("/system/role/authUser/cancel", Map.of("userId", MEMBER, "roleId", SALES)), "没有权限访问用户数据");
        assertThat(count("select count(*) from sys_user_role where role_id = ?", AUDIT)).isZero();
        assertThat(count("select count(*) from sys_user_role where role_id = ?", SALES)).isEqualTo(2);

        ok(scoped.send("PUT", "/system/role/authUser/selectAll?roleId=" + AUDIT + "&userIds=" + OTHER, null, null));
        ok(scoped.send("PUT", "/system/role/authUser/cancelAll?roleId=" + AUDIT + "&userIds=" + OTHER + "," + OTHER, null, null));
        ok(scoped.put("/system/role/authUser/cancel", Map.of("userId", OTHER, "roleId", SALES)));
        assertThat(jdbc.queryForList("select user_id from sys_user_role where role_id in (?, ?)", Long.class, SALES, AUDIT)).containsExactly(MEMBER);
    }

    @Test
    void batchAssignmentWithoutUsersIsRejectedClearly() {
        rejected(admin.send("PUT", "/system/role/authUser/cancelAll?roleId=" + SALES, null, null), "用户ID不能为空");
        rejected(admin.send("PUT", "/system/role/authUser/selectAll?roleId=" + SALES, null, null), "用户ID不能为空");
        rejected(admin.send("PUT", "/system/role/authUser/selectAll?roleId=" + SALES + "&userIds=", null, null), "用户ID不能为空");
        rejected(admin.send("PUT", "/system/role/authUser/selectAll?userIds=" + MEMBER, null, null), "角色ID不能为空");
        rejected(admin.send("PUT", "/system/role/authUser/cancelAll?userIds=" + MEMBER, null, null), "角色ID不能为空");
    }

    @Test
    void departmentTreeMarksDepartmentsGrantedToTheRole() {
        jdbc.update("insert into sys_role_dept(role_id, dept_id) values (?, 101), (?, 103), (?, 108)", SALES, SALES, SALES);
        Api.Reply linked = admin.get("/system/role/deptTree/" + SALES);
        // 父子联动时不回传父节点，避免前端把全部子部门误勾选
        assertThat(linked.data().path("checkedKeys").valueStream().map(node -> node.asLong()).toList()).containsExactlyInAnyOrder(103L, 108L);
        assertThat(texts(linked.data().path("depts"), "label")).containsExactly("吊炸天有限公司");
        jdbc.update("update sys_role set dept_check_strictly = 0 where role_id = ?", SALES);
        assertThat(admin.get("/system/role/deptTree/" + SALES).data().path("checkedKeys").valueStream().map(node -> node.asLong()).toList())
            .containsExactlyInAnyOrder(101L, 103L, 108L);
        rejected(admin.get("/system/role/deptTree/999999"), "角色不存在");
    }

    @Test
    void departmentTreeRequiresAccessToTheRole() {
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 104L, "system:role:list"));
        rejected(scoped.get("/system/role/deptTree/" + SALES), "没有权限访问部分角色数据");
        jdbc.update("update sys_role set create_dept = 104 where role_id = ?", SALES);
        ok(scoped.get("/system/role/deptTree/" + SALES));
    }

    @Test
    void exportUsesTheListFilters() {
        List<Map<String, String>> rows = excel(admin.send("POST", "/system/role/export?roleKey=sales", null, null));
        assertThat(rows).singleElement().satisfies(row -> assertThat(row).containsEntry("角色权限", "sales").containsEntry("数据范围", "本部门数据权限")
            .containsEntry("角色状态", "正常"));
    }

    @Test
    void rolesWithoutMembersCanBeDisabledWhenEditing() {
        accounts.role(8790L, "idle", "5");
        ok(admin.put("/system/role", Map.of("roleId", 8790, "roleName", "闲置", "roleKey", "idle", "roleSort", 1, "status", "1", "dataScope", "5")));
        assertThat(value("select status from sys_role where role_id = 8790", String.class)).isEqualTo("1");
    }

    @Test
    void rolesWithTheSameDisplayOrderAreListedByCreationTime() {
        accounts.role(3003L, "earlier", "5");
        jdbc.update("update sys_role set create_time = '2019-01-01 00:00:00' where role_id = 3003");
        assertThat(texts(admin.get("/system/role/list").rows(), "roleKey")).endsWith("earlier", "sales");
    }
}
