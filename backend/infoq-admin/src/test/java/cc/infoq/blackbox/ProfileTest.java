package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.blackbox.support.ObjectStorageStub;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 依据 docs/specs/user-management 与 file-storage：本人资料、改密、头像，只影响当前登录用户。 */
class ProfileTest extends BlackboxCase {

    private final Map<String, Object> draft = Map.of("nickName", "新昵称", "email", "new@example.com", "phonenumber", "13800000001", "sex", "1");
    private Api alice;

    @BeforeEach
    void users() {
        accounts.role(8600L, "staff", "5");
        accounts.user(8601L, "alice", 103L, 8600L);
        accounts.user(8602L, "bob", 103L);
        jdbc.update("insert into sys_user_post(user_id, post_id) values (8601, 1)");
        alice = asUser(8601L);
    }

    private Map<String, Object> user(long id) {
        return row("select * from sys_user where user_id = ?", id);
    }

    @Test
    void profileShowsOwnDataWithRoleAndPostNames() {
        var data = alice.get("/system/user/profile").data();
        assertThat(data.path("user").path("userName").asString()).isEqualTo("alice");
        assertThat(data.path("user").path("createTime").asString()).isEqualTo(value("select create_time from sys_user where user_id = 8601", LocalDateTime.class).format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));
        assertThat(data.path("roleGroup").asString()).isEqualTo("角色8600");
        assertThat(data.path("postGroup").asString()).isEqualTo(value("select post_name from sys_post where post_id = 1", String.class));
        assertThat(data.toString()).doesNotContain("$2a$").doesNotContain("\"password\"");
    }

    @Test
    void updateOnlyTouchesOwnEditableFields() {
        ok(alice.put("/system/user/profile", draft));
        for (String field : new String[]{"userId", "status", "deptId", "userName", "password"}) {
            rejected(alice.put("/system/user/profile", with(draft, field, "1")), "请求参数格式错误");
        }
        assertThat(user(8601)).containsEntry("nick_name", "新昵称").containsEntry("email", "new@example.com").containsEntry("phonenumber", "13800000001").containsEntry("sex", "1")
            .containsEntry("user_name", "alice").containsEntry("status", "0").containsEntry("dept_id", 103L);
        assertThat(user(8602)).containsEntry("nick_name", "昵称bob");
        ok(alice.get("/system/user/getInfo"));
    }

    @Test
    void contactDetailsMustBeUnusedAndWellFormed() {
        rejected(alice.put("/system/user/profile", with(draft, "email", "bob@example.com")), "修改用户'alice'失败，邮箱账号已存在");
        rejected(alice.put("/system/user/profile", with(draft, "phonenumber", "13900008602")), "修改用户'alice'失败，手机号码已存在");
        ok(alice.put("/system/user/profile", with(draft, "email", "alice@example.com", "phonenumber", "13900008601")));
        rejected(alice.put("/system/user/profile", with(draft, "email", "bad")), "邮箱格式不正确");
        rejected(alice.put("/system/user/profile", with(draft, "email", "a".repeat(39) + "@example.com")), "邮箱长度不能超过50个字符");
        rejected(alice.put("/system/user/profile", with(draft, "nickName", "n".repeat(31))), "30个字符");
        rejected(alice.put("/system/user/profile", with(draft, "phonenumber", "123")), "手机号");
        rejected(alice.put("/system/user/profile", with(draft, "sex", "9")), "性别不合法");
        ok(alice.put("/system/user/profile", with(draft, "email", "", "phonenumber", "")));
    }

    private Api.Reply change(Object before, Object after) {
        return alice.encrypted().put("/system/user/profile/updatePwd", with(Map.of(), "oldPassword", before, "newPassword", after));
    }

    @Test
    void changingThePasswordEndsEverySessionOfTheUserOnly() {
        Api otherDevice = asUser(8601L);
        Api bob = asUser(8602L);
        ok(change("admin123", "Changed123!"));
        assertThat(cn.hutool.crypto.digest.BCrypt.checkpw("Changed123!", (String) user(8601).get("password"))).isTrue();
        assertThat(alice.get("/system/user/getInfo").status()).isEqualTo(401);
        assertThat(otherDevice.get("/system/user/getInfo").status()).isEqualTo(401);
        ok(bob.get("/system/user/getInfo"));
        assertThat(user(8602).get("password")).isEqualTo(cc.infoq.blackbox.support.Accounts.PASSWORD_HASH);
    }

    @Test
    void passwordRules() {
        rejected(change("wrong", "Changed123!"), "旧密码错误");
        rejected(change("admin123", "weakpassword"), "密码必须包含大写字母");
        rejected(change("admin123", "Aa1!"), "用户密码长度必须在8到30个字符之间");
        jdbc.update("update sys_user set password = ? where user_id = 8601", cn.hutool.crypto.digest.BCrypt.hashpw("Current123!", cn.hutool.crypto.digest.BCrypt.gensalt(4)));
        rejected(change("Current123!", "Current123!"), "新密码不能与旧密码相同");
        jdbc.update("update sys_user set password = ? where user_id = 8601", cc.infoq.blackbox.support.Accounts.PASSWORD_HASH);
        rejected(change("", "Changed123!"), "旧密码不能为空");
        rejected(change("admin123", ""), "新密码不能为空");
        assertThat(alice.put("/system/user/profile/updatePwd", Map.of("oldPassword", "admin123", "newPassword", "Changed123!")).code()).isEqualTo(403);
        assertThat(user(8601).get("password")).isEqualTo(cc.infoq.blackbox.support.Accounts.PASSWORD_HASH);
        ok(alice.get("/system/user/getInfo"));
    }

    @Test
    void passwordIsKeptWhenSessionsCannotBeRevoked() {
        redis.failKeys(cc.infoq.common.security.auth.SecurityAuthNames.TOKEN_USER_INDEX_KEY_PREFIX);
        Api.Reply reply = change("admin123", "Changed123!");
        redis.recover();
        assertThat(reply.code()).isNotEqualTo(200);
        assertThat(user(8601).get("password")).isEqualTo(cc.infoq.blackbox.support.Accounts.PASSWORD_HASH);
    }

    @Test
    void secretsNeverReachTheOperationLog() {
        ok(change("admin123", "Changed123!"));
        jdbc.update("insert into sys_oauth_identity(identity_id, user_id, provider_code, provider_key, provider_subject, email_verified, status, del_flag, create_time) values (1, 8602, 'github', 'github', '42', 'N', '0', '0', now())");
        ok(asUser(8602L).encrypted().post("/system/user/profile/oauth/identities/1/unbind", Map.of("currentPassword", "admin123")));
        ok(admin.post("/system/client", Map.of("clientKey", "tv", "clientSecret", "very-secret", "grantTypeList", java.util.List.of("password"), "deviceType", "tv", "status", "0")));
        assertThat(count("select count(*) from sys_oper_log")).isEqualTo(3);
        assertThat(count("select count(*) from sys_oper_log where oper_param like '%admin123%' or oper_param like '%Changed123!%' or oper_param like '%very-secret%'")).isZero();
    }

    private Api.Reply avatar(String name, String content) {
        return alice.upload("POST", "/system/user/profile/avatar", "avatarfile", name, "image/png", content.getBytes());
    }

    @Test
    void avatarIsStoredAndShown() {
        try (ObjectStorageStub storage = new ObjectStorageStub()) {
            jdbc.update("update sys_oss_config set endpoint = ?, access_policy = '1' where oss_config_id = 1", storage.endpoint());
            context.getBean(cc.infoq.system.service.SysOssConfigService.class).init();
            Api.Reply reply = avatar("me.PNG", "picture");
            ok(reply);
            String url = reply.data().path("imgUrl").asString();
            assertThat(url).startsWith("http://" + storage.endpoint());
            assertThat(user(8601).get("avatar")).isEqualTo(value("select oss_id from sys_oss", Long.class));
            assertThat(alice.get("/system/user/profile").data().path("user").path("avatar").asString()).isEqualTo(url);
            redis.advance(java.time.Duration.ofSeconds(6));
            storage.failing = true;
            rejected(avatar("next.png", "other"), "上传文件失败");
            assertThat(count("select count(*) from sys_oss")).isEqualTo(1);
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"me.svg", "me.html", "me.png.exe", "png", "me"})
    void avatarMustBeAnImage(String name) {
        rejected(avatar(name, "x"), "文件格式不正确");
        assertThat(user(8601).get("avatar")).isNull();
    }

    @Test
    void emptyAvatarIsRejected() {
        rejected(avatar("me.png", ""), "上传图片异常");
    }

    @Test
    void profileRequiresLogin() {
        assertThat(anonymous.get("/system/user/profile").status()).isEqualTo(401);
        assertThat(anonymous.put("/system/user/profile", draft).status()).isEqualTo(401);
        assertThat(anonymous.encrypted().put("/system/user/profile/updatePwd", Map.of("oldPassword", "admin123", "newPassword", "Changed123!")).status()).isEqualTo(401);
        assertThat(anonymous.upload("POST", "/system/user/profile/avatar", "avatarfile", "me.png", "image/png", new byte[]{1}).status()).isEqualTo(401);
    }
}
