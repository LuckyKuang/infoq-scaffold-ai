package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Accounts;
import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.blackbox.support.ObjectStorageStub;
import cc.infoq.system.service.SysOssConfigService;
import cc.infoq.system.service.SysRoleService;
import cc.infoq.system.service.SysUserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 每项维护操作只改变目标数据：其他账号、角色、菜单和参数的行必须原样不动。 */
class TargetedChangeTest extends BlackboxCase {

    private static final Map<String, String> ALICE = Map.of("sys_user", "user_id = 8801", "sys_user_role", "user_id = 8801",
        "sys_user_post", "user_id = 8801", "sys_oauth_identity", "user_id = 8801");
    private static final Map<String, String> SALES = Map.of("sys_role", "role_id = 8811", "sys_role_menu", "role_id = 8811",
        "sys_role_dept", "role_id = 8811", "sys_user_role", "role_id = 8811 and user_id = 8801");

    @Autowired
    private SysUserService users;
    @Autowired
    private SysRoleService roles;

    private Api alice;

    @BeforeEach
    void neighbours() {
        accounts.role(8811L, "sales", "2", "system:notice:list");
        accounts.role(8812L, "audit", "2", "system:notice:list", "monitor:operLog:list");
        accounts.user(8801L, "alice", 103L, 8811L);
        accounts.user(8802L, "bob", 104L, 8811L, 8812L);
        jdbc.update("insert into sys_user_post(user_id, post_id) values (8801, 2), (8802, 2), (8802, 4)");
        jdbc.update("insert into sys_role_dept(role_id, dept_id) values (8811, 104), (8812, 103), (8812, 104)");
        for (long user : new long[]{8801, 8802}) {
            jdbc.update("insert into sys_oauth_identity(identity_id, user_id, provider_code, provider_key, provider_subject, status, del_flag) values (?, ?, 'github', 'github', ?, '0', '0')",
                user, user, "subject-" + user);
        }
        alice = asUser(8801L);
    }

    private static Api.Reply put(Api user, String path) {
        return user.send("PUT", path, null, null);
    }

    @Test
    void maintainingAUserLeavesOtherUsersAlone() {
        onlyAffects(ALICE, () -> ok(admin.put("/system/user", Map.of("userId", 8801, "userName", "alice", "nickName", "新名", "deptId", 103, "roleIds", List.of(3), "postIds", List.of(4)))));
        onlyAffects(ALICE, () -> ok(put(admin, "/system/user/authRole?userId=8801&roleIds=8811,8812")));
        onlyAffects(ALICE, () -> ok(admin.put("/system/user/changeStatus", Map.of("userId", 8801, "status", "1"))));
        onlyAffects(ALICE, () -> ok(admin.encrypted().put("/system/user/resetPwd", Map.of("userId", 8801, "password", "Changed@123"))));
        onlyAffects(ALICE, () -> ok(admin.delete("/system/user/8801")));
        assertThat(jdbc.queryForList("select distinct user_id from sys_user_role where user_id > 8800", Long.class)).containsExactly(8802L);
    }

    @Test
    void personalSettingsOnlyChangeTheOwnAccount() {
        onlyAffects(ALICE, () -> ok(alice.put("/system/user/profile", Map.of("nickName", "新名", "email", "new@example.com", "phonenumber", "13800000001", "sex", "1"))));
        onlyAffects(ALICE, () -> ok(alice.encrypted().put("/system/user/profile/updatePwd", Map.of("oldPassword", "admin123", "newPassword", "Changed@123"))));
        try (ObjectStorageStub storage = new ObjectStorageStub()) {
            jdbc.update("update sys_oss_config set endpoint = ? where oss_config_id = 1", storage.endpoint());
            context.getBean(SysOssConfigService.class).init();
            onlyAffects(ALICE, () -> ok(asUser(8801L).upload("POST", "/system/user/profile/avatar", "avatarfile", "me.png", "image/png", new byte[]{1})));
        }
        assertThat(count("select count(*) from sys_user where avatar is not null and user_id > 8800")).isEqualTo(1);
    }

    @Test
    void maintainingARoleLeavesOtherRolesAlone() {
        onlyAffects(SALES, () -> ok(admin.put("/system/role", Map.of("roleId", 8811, "roleName", "销售", "roleKey", "sales", "roleSort", 9, "status", "0", "menuIds", List.of(1, 100)))));
        onlyAffects(SALES, () -> ok(admin.put("/system/role/dataScope", Map.of("roleId", 8811, "dataScope", "2", "deptIds", List.of(102)))));
        onlyAffects(SALES, () -> ok(admin.put("/system/role/authUser/cancel", Map.of("userId", 8801, "roleId", 8811))));
        onlyAffects(SALES, () -> ok(put(admin, "/system/role/authUser/selectAll?roleId=8811&userIds=8801")));
        onlyAffects(SALES, () -> ok(put(admin, "/system/role/authUser/cancelAll?roleId=8811&userIds=8801")));
        jdbc.update("delete from sys_user_role where role_id = 8811");
        onlyAffects(SALES, () -> ok(admin.put("/system/role/changeStatus", Map.of("roleId", 8811, "status", "1"))));
        onlyAffects(SALES, () -> ok(admin.delete("/system/role/8811")));
        assertThat(count("select count(*) from sys_role_menu where role_id = 8812")).isEqualTo(2);
    }

    @Test
    void singleDeletionsUsedByOtherModulesAreJustAsPrecise() {
        accounts.actAs(Accounts.ADMIN);
        onlyAffects(ALICE, () -> assertThat(users.deleteUserById(8801L)).isEqualTo(1));
        assertThat(count("select count(*) from sys_user_role where user_id = 8801")).isZero();
        assertThat(count("select count(*) from sys_user_post where user_id = 8801")).isZero();
        onlyAffects(SALES, () -> assertThat(roles.deleteRoleById(8811L)).isEqualTo(1));
        assertThat(count("select count(*) from sys_role_menu where role_id = 8811")).isZero();
        assertThat(count("select count(*) from sys_role_dept where role_id = 8811")).isZero();
    }

    @Test
    void deletingMenusKeepsEveryOtherGrant() {
        List<Long> tree = jdbc.queryForList("select menu_id from sys_menu where menu_id = 104 or parent_id = 104", Long.class);
        String target = "menu_id in (" + String.join(",", tree.stream().map(String::valueOf).toList()) + ")";
        onlyAffects(Map.of("sys_menu", target, "sys_role_menu", target), () ->
            ok(admin.delete("/system/menu/cascade/" + String.join(",", tree.stream().map(String::valueOf).toList()))));
        ok(admin.post("/system/menu", Map.of("parentId", 1, "menuName", "报表", "orderNum", 50, "path", "report", "component", "system/report/index",
            "isFrame", "1", "isCache", "0", "menuType", "C", "visible", "0", "status", "0")));
        onlyAffects(Map.of("sys_menu", "menu_name = '报表'"), () ->
            ok(admin.delete("/system/menu/" + value("select menu_id from sys_menu where menu_name = '报表'", Long.class))));
    }

    @Test
    void closingRegistrationOnlyClosesInvitationRegistrationWithIt() {
        config("sys.account.registerUser", true);
        config("sys.account.inviteRegister", true);
        onlyAffects(Map.of("sys_config", "config_key in ('sys.account.registerUser', 'sys.account.inviteRegister')"), () ->
            ok(admin.put("/system/config/updateByKey", Map.of("configKey", "sys.account.registerUser", "configValue", "false"))));
        assertThat(count("select count(*) from sys_config where config_key in ('sys.account.registerUser', 'sys.account.inviteRegister') and config_value = 'false'")).isEqualTo(2);
    }
}
