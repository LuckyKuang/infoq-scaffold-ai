package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Duration;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 自助注册、邀请码注册与找回密码：全流程只通过匿名接口和真实收到的邮件完成。 */
class RegistrationTest extends BlackboxCase {

    private static final String SECRET = "Passw0rd!";

    @BeforeEach
    void switches() {
        mail.enable();
        toggle("sys.account.registerUser", true);
        toggle("sys.account.forgotPassword", true);
        accounts.user(8201L, "alice", 103L);
    }

    private void toggle(String key, boolean value) {
        config(key, value);
        ok(admin.delete("/system/config/refreshCache"));
    }

    private Api.Reply requestCode(String scene, String email, Object... extra) {
        return submit("/auth/email/code", with(with(captcha(), "email", email, "scene", scene), extra));
    }

    private String code(String scene, String email, Object... extra) {
        int before = mail.mails().size();
        ok(requestCode(scene, email, extra));
        assertThat(mail.mails()).hasSize(before + 1);
        assertThat(mail.mails().getLast().recipients()).containsExactly(email);
        return mail.mails().getLast().code();
    }

    private Map<String, Object> registration(String username, String email, String code) {
        return with(captcha(), "clientId", Api.PC_CLIENT, "grantType", "password", "username", username, "password", SECRET, "email", email, "emailCode", code);
    }

    private long users(String name) {
        return count("select count(*) from sys_user where user_name = ?", name);
    }

    @Test
    void registeredUserGetsTheDefaultOrganisationAndCanLogIn() {
        String code = code("register", "new@example.com");
        ok(submit("/auth/register", registration("newcomer", "new@example.com", code)));
        Map<String, Object> user = row("select * from sys_user where user_name = 'newcomer'");
        assertThat(user).containsEntry("nick_name", "newcomer").containsEntry("email", "new@example.com").containsEntry("dept_id", 112L).containsEntry("status", "0").containsEntry("user_type", "sys_user")
            .containsEntry("create_by", 0L).containsEntry("update_by", 0L).containsEntry("create_dept", 112L);
        assertThat((String) user.get("password")).startsWith("$2a$");
        assertThat(value("select r.role_key from sys_user_role ur join sys_role r on r.role_id = ur.role_id where ur.user_id = ?", String.class, user.get("user_id"))).isEqualTo("owner");
        assertThat(value("select p.post_code from sys_user_post up join sys_post p on p.post_id = up.post_id where up.user_id = ?", String.class, user.get("user_id"))).isEqualTo("user");
        assertThat(loginLogs("newcomer", "0", "注册成功")).isEqualTo(1);
        ok(login(password("newcomer", SECRET)));
    }

    @Test
    void registrationIsClosedByDefault() {
        String code = code("register", "new@example.com");
        toggle("sys.account.registerUser", false);
        rejected(submit("/auth/register", registration("newcomer", "new@example.com", code)), "没有开启注册功能");
        rejected(requestCode("register", "other@example.com"), "没有开启注册功能");
        assertThat(users("newcomer")).isZero();
    }

    @Test
    void duplicateNamesAndAddressesAreRejected() {
        rejected(requestCode("register", "alice@example.com"), "该邮箱已被注册");
        rejected(submit("/auth/register", registration("alice", "new@example.com", code("register", "new@example.com"))), "保存用户 alice 失败，注册账号已存在");
        String raced = code("register", "raced@example.com");
        accounts.user(8202L, "raced", 103L);
        rejected(submit("/auth/register", registration("newcomer", "raced@example.com", raced)), "邮箱 raced@example.com 已被注册");
        assertThat(users("newcomer")).isZero();
    }

    @Test
    void emailCodeMustBeCorrectFreshUnusedAndForThisScene() {
        String code = code("register", "new@example.com");
        rejected(submit("/auth/register", registration("newcomer", "new@example.com", "x" + code)), "邮箱验证码无效或已过期");
        rejected(submit("/auth/register", registration("newcomer", "new@example.com", code)), "邮箱验证码无效或已过期");
        redis.advance(Duration.ofSeconds(61));
        code = code("register", "new@example.com");
        redis.advance(Duration.ofSeconds(121));
        rejected(submit("/auth/register", registration("newcomer", "new@example.com", code)), "邮箱验证码无效或已过期");
        rejected(submit("/auth/register", registration("newcomer", "new@example.com", code("email_login", "new@example.com"))), "邮箱验证码无效或已过期");
        assertThat(users("newcomer")).isZero();
    }

    /** 提交注册时要再答对一张图形验证码；答错时已收到的邮箱验证码和邀请码仍可使用。 */
    @Test
    void registeringNeedsACorrectFreshAndUnusedCaptcha() {
        invite("golden");
        Map<String, Object> image = captcha();
        ok(submit("/auth/email/code", with(image, "email", "new@example.com", "scene", "register", "inviteCode", "golden")));
        String code = mail.mails().getLast().code();
        Map<String, Object> request = with(registration("newcomer", "new@example.com", code), "inviteCode", "golden");

        rejected(submit("/auth/register", with(request, "uuid", image.get("uuid"), "code", image.get("code"))), "验证码已失效");
        rejected(submit("/auth/register", with(request, "uuid", null)), "验证码已失效");
        rejected(submit("/auth/register", with(request, "code", "wrong")), "验证码错误");
        rejected(submit("/auth/register", request), "验证码已失效");
        rejected(submit("/auth/register", with(request, "uuid", captcha().get("uuid"), "code", null)), "验证码错误");
        assertThat(users("newcomer")).isZero();

        ok(submit("/auth/register", with(registration("newcomer", "new@example.com", code), "inviteCode", "golden")));
        assertThat(users("newcomer")).isEqualTo(1);
    }

    @Test
    void registeringRejectsAnExpiredCaptcha() {
        Map<String, Object> stale = captcha();
        redis.advance(Duration.ofSeconds(121));
        String code = code("register", "new@example.com");

        rejected(submit("/auth/register", with(registration("newcomer", "new@example.com", code), "uuid", stale.get("uuid"), "code", stale.get("code"))), "验证码已失效");
        assertThat(users("newcomer")).isZero();
    }

    @Test
    void accountsAreRegisteredWithoutCaptchaWhenItIsSwitchedOff() {
        var captcha = context.getBean(cc.infoq.common.web.config.properties.CaptchaProperties.class);
        captcha.setEnable(false);
        try {
            ok(submit("/auth/email/code", Map.of("scene", "register", "email", "plain@example.com")));
            ok(submit("/auth/register", Map.of("clientId", Api.PC_CLIENT, "grantType", "password", "username", "plain", "password", SECRET,
                "email", "plain@example.com", "emailCode", mail.mails().getLast().code())));
        } finally {
            captcha.setEnable(true);
        }
        assertThat(users("plain")).isEqualTo(1);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "username  | ''                | 用户名不能为空",
        "username  | a                 | 账户长度必须在2到30个字符之间",
        "username  | abcdefghijabcdefghijabcdefghijk | 账户长度必须在2到30个字符之间",
        "password  | Passw0!           | 用户密码长度必须在8到30个字符之间",
        "password  | password0!        | 密码必须包含大写字母",
        "password  | PASSWORD0!        | 密码必须包含大写字母",
        "password  | Password!!        | 密码必须包含大写字母",
        "password  | Password00        | 密码必须包含大写字母",
        "email     | not-an-email      | 邮箱格式错误",
        "email     | ''                | 邮箱不能为空",
        "emailCode | ''                | 验证码不能为空",
        "clientId  | ''                | 认证客户端id不能为空",
        "grantType | ''                | 认证权限类型不能为空"
    })
    void registrationValidation(String field, String value, String reason) {
        rejected(submit("/auth/register", with(registration("newcomer", "new@example.com", "1234"), field, value)), reason);
    }

    @Test
    void addressesThatDoNotFitTheAccountAreRejectedUpFront() {
        String tooLong = "a".repeat(39) + "@example.com";
        rejected(requestCode("register", tooLong), "邮箱长度不能超过50个字符");
        rejected(submit("/auth/register", registration("newcomer", tooLong, "1234")), "邮箱长度不能超过50个字符");
        String longest = "a".repeat(38) + "@example.com";
        ok(submit("/auth/register", registration("newcomer", longest, code("register", longest))));
    }

    @Test
    void markupInUserNamesIsNotStored() {
        String code = code("register", "new@example.com");
        submit("/auth/register", registration("<b>evil</b>", "new@example.com", code));
        assertThat(count("select count(*) from sys_user where user_name like '%<%' or nick_name like '%<%'")).isZero();
    }

    @Test
    void codeRequestValidation() {
        rejected(requestCode("unknown", "new@example.com"), "场景");
        rejected(requestCode("", "new@example.com"), "场景");
        rejected(requestCode("register", "bad"), "邮箱格式错误");
        rejected(requestCode("register", "new@example.com", "code", "wrong"), "验证码错误");
        rejected(requestCode("register", "new@example.com", "uuid", "missing"), "验证码已失效");
        assertThat(mail.mails()).isEmpty();
        code("register", "new@example.com");
        assertThat(requestCode("register", "new@example.com").code()).isNotEqualTo(200);
        assertThat(mail.mails()).hasSize(1);
        mail.reset();
        rejected(requestCode("register", "third@example.com"), "没有开启邮箱功能");
    }

    private void invite(String code) {
        toggle("sys.account.inviteRegister", true);
        jdbc.update("insert into sys_invite_code(invite_id, invite_code, status, expire_time, create_by, create_time) values (1, ?, '0', '2099-01-01 00:00:00', 1, now())", code);
    }

    @Test
    void invitationIsConsumedTogetherWithTheRegistration() {
        rejected(anonymous.get("/auth/invite/code/check?inviteCode=golden"), "邀请码不可用");
        invite("golden");
        ok(anonymous.get("/auth/invite/code/check?inviteCode=golden"));
        rejected(anonymous.get("/auth/invite/code/check?inviteCode=wrong"), "邀请码不可用");
        rejected(anonymous.get("/auth/invite/code/check?inviteCode="), "邀请码不能为空");
        rejected(requestCode("register", "new@example.com"), "邀请码不可用");
        String code = code("register", "new@example.com", "inviteCode", "golden");
        rejected(submit("/auth/register", registration("newcomer", "new@example.com", code)), "邀请码不可用");
        ok(submit("/auth/register", with(registration("newcomer", "new@example.com", code), "inviteCode", "golden")));
        assertThat(row("select * from sys_invite_code where invite_id = 1")).containsEntry("status", "1")
            .containsEntry("used_user_id", value("select user_id from sys_user where user_name = 'newcomer'", Long.class));
        rejected(anonymous.get("/auth/invite/code/check?inviteCode=golden"), "邀请码不可用");
    }

    @Test
    void failedRegistrationLeavesTheInvitationUsable() {
        invite("golden");
        String code = code("register", "new@example.com", "inviteCode", "golden");
        rejected(submit("/auth/register", with(registration("alice", "new@example.com", code), "inviteCode", "golden")), "注册账号已存在");
        ok(anonymous.get("/auth/invite/code/check?inviteCode=golden"));
    }

    @Test
    void invitationRegistrationNeedsMail() {
        invite("golden");
        mail.reset();
        rejected(submit("/auth/register", with(registration("newcomer", "new@example.com", "1234"), "inviteCode", "golden")), "没有开启可用于注册的验证码功能");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "delete from sys_role where role_key = 'owner'  | 未找到默认注册角色 owner",
        "delete from sys_post where post_code = 'user'  | 未找到默认注册岗位 user",
        "delete from sys_dept where dept_id = 112       | 未找到默认注册部门 112"
    })
    void missingDefaultsAreReported(String removal, String reason) {
        jdbc.update(removal);
        rejected(submit("/auth/register", registration("newcomer", "new@example.com", "1234")), reason);
    }

    private Map<String, Object> reset(String email, String code) {
        return with(captcha(), "email", email, "emailCode", code, "newPassword", SECRET);
    }

    /** 提交新密码时要再答对一张图形验证码；答错时已收到的邮箱验证码仍可使用。 */
    @Test
    void resettingNeedsACorrectFreshAndUnusedCaptcha() {
        Map<String, Object> image = captcha();
        ok(submit("/auth/email/code", with(image, "email", "alice@example.com", "scene", "forgot_password")));
        String code = mail.mails().getLast().code();
        Map<String, Object> request = reset("alice@example.com", code);

        rejected(submit("/auth/forgot-password", with(request, "uuid", image.get("uuid"), "code", image.get("code"))), "验证码已失效");
        rejected(submit("/auth/forgot-password", with(request, "uuid", null)), "验证码已失效");
        rejected(submit("/auth/forgot-password", with(request, "code", "wrong")), "验证码错误");
        rejected(submit("/auth/forgot-password", request), "验证码已失效");
        rejected(submit("/auth/forgot-password", with(reset("alice@example.com", code), "code", null)), "验证码错误");
        ok(login(password("alice", "admin123")));

        ok(submit("/auth/forgot-password", reset("alice@example.com", code)));
        ok(login(password("alice", SECRET)));
    }

    @Test
    void resettingRejectsAnExpiredCaptcha() {
        Map<String, Object> stale = captcha();
        redis.advance(Duration.ofSeconds(121));
        String code = code("forgot_password", "alice@example.com");

        rejected(submit("/auth/forgot-password", with(reset("alice@example.com", code), "uuid", stale.get("uuid"), "code", stale.get("code"))), "验证码已失效");
        ok(login(password("alice", "admin123")));
    }

    /** 邮箱收到的数字不能当作图形验证码使用，否则不看图也能通过校验。 */
    @Test
    void emailCodesCannotReplaceTheImageCaptcha() {
        String code = code("forgot_password", "alice@example.com");
        String own = code("email_login", "mine@example.com");

        rejected(submit("/auth/forgot-password", with(reset("alice@example.com", code), "uuid", "email_login:mine@example.com", "code", own)), "验证码已失效");
        rejected(login(with(password("alice", "admin123"), "uuid", "email_login:mine@example.com", "code", own)), "验证码已失效");
    }

    @Test
    void passwordsAreResetWithoutCaptchaWhenItIsSwitchedOff() {
        var captcha = context.getBean(cc.infoq.common.web.config.properties.CaptchaProperties.class);
        captcha.setEnable(false);
        try {
            ok(submit("/auth/email/code", Map.of("scene", "forgot_password", "email", "alice@example.com")));
            ok(submit("/auth/forgot-password", Map.of("email", "alice@example.com", "emailCode", mail.mails().getLast().code(), "newPassword", SECRET)));
        } finally {
            captcha.setEnable(true);
        }
        ok(login(password("alice", SECRET)));
    }

    @Test
    void forgottenPasswordIsReplacedAndOldSessionsEnd() {
        Api existing = asUser(8201L);
        ok(submit("/auth/forgot-password", reset("alice@example.com", code("forgot_password", "alice@example.com"))));
        assertThat(existing.get("/system/user/getInfo").status()).isEqualTo(401);
        rejected(login(password("alice", "admin123")), "用户不存在或密码错误");
        ok(login(password("alice", SECRET)));
    }

    @Test
    void passwordIsKeptWhenOldSessionsCannotBeRevoked() {
        String code = code("forgot_password", "alice@example.com");
        String before = value("select password from sys_user where user_id = 8201", String.class);
        accounts.token(8201L);
        redis.failKeys(cc.infoq.common.security.auth.SecurityAuthNames.TOKEN_LOGIN_INDEX_KEY_PREFIX);
        Api.Reply reply = submit("/auth/forgot-password", reset("alice@example.com", code));
        redis.recover();
        assertThat(reply.code()).as(reply.toString()).isNotEqualTo(200);
        assertThat(value("select password from sys_user where user_id = 8201", String.class)).isEqualTo(before);
    }

    @Test
    void unknownAddressesAreNotRevealedWhenRequestingAResetCode() {
        ok(requestCode("forgot_password", "nobody@example.com"));
        assertThat(mail.mails()).isEmpty();
        rejected(submit("/auth/forgot-password", reset("nobody@example.com", "1234")), "邮箱验证码无效或邮箱未绑定账号");
    }

    /** 提示与未注册的邮箱相同，不能据此试探账号；也与图形验证码的提示不同，用户知道该改哪一项。 */
    @Test
    void wrongUsedAndMissingResetCodesReadTheSameAsUnknownAddresses() {
        rejected(submit("/auth/forgot-password", reset("alice@example.com", "1234")), "邮箱验证码无效或邮箱未绑定账号");
        String code = code("forgot_password", "alice@example.com");
        rejected(submit("/auth/forgot-password", reset("alice@example.com", "x" + code)), "邮箱验证码无效或邮箱未绑定账号");
        rejected(submit("/auth/forgot-password", reset("alice@example.com", code)), "邮箱验证码无效或邮箱未绑定账号");
        ok(login(password("alice", "admin123")));
    }

    @Test
    void resetRules() {
        String code = code("forgot_password", "alice@example.com");
        rejected(submit("/auth/forgot-password", with(reset("alice@example.com", code), "newPassword", "weak")), "密码");
        toggle("sys.account.forgotPassword", false);
        rejected(submit("/auth/forgot-password", reset("alice@example.com", code)), "没有开启忘记密码功能");
        rejected(requestCode("forgot_password", "alice@example.com"), "没有开启忘记密码功能");
        toggle("sys.account.forgotPassword", true);
        mail.reset();
        rejected(submit("/auth/forgot-password", reset("alice@example.com", code)), "没有开启邮箱功能");
        ok(login(password("alice", "admin123")));
    }

    @Test
    void englishClientsReceiveEnglishReasons() {
        Api english = anonymous.header("Content-Language", "en_US").encrypted();
        rejected(english.post("/auth/email/code", with(captcha(), "email", "new@example.com", "scene", "")), "scene");
        rejected(english.post("/auth/email/code", with(captcha(), "email", "new@example.com", "scene", "other")), "scene");
        assertThat(english.post("/auth/forgot-password", reset("nobody@example.com", "1234")).msg()).matches("[\\x20-\\x7E]+").doesNotContain("user.forgot");
    }

    @Test
    void codesAreSentWithoutCaptchaWhenItIsSwitchedOff() {
        var captcha = context.getBean(cc.infoq.common.web.config.properties.CaptchaProperties.class);
        captcha.setEnable(false);
        try {
            ok(submit("/auth/email/code", Map.of("scene", "register", "email", "plain@example.com")));
        } finally {
            captcha.setEnable(true);
        }
        assertThat(mail.mails().getLast().recipients()).containsExactly("plain@example.com");
    }

    @Test
    void undeliverableCodesAreReportedWithoutInternals() {
        mail.rejectMails();
        rejected(requestCode("register", "new@example.com"), "邮件验证码发送失败，请稍后重试");
    }

    /** 同一邮箱同一场景 60 秒内只发一次，避免被用来轰炸他人邮箱；其他邮箱不受影响。 */
    @Test
    void codesAreRateLimitedPerAddress() {
        ok(requestCode("register", "new@example.com"));
        rejected(requestCode("register", "new@example.com"), "访问过于频繁");
        ok(requestCode("register", "other@example.com"));
        assertThat(mail.mails()).hasSize(2);
        redis.advance(java.time.Duration.ofSeconds(61));
        ok(requestCode("register", "new@example.com"));
        assertThat(mail.mails()).hasSize(3);
    }
}
