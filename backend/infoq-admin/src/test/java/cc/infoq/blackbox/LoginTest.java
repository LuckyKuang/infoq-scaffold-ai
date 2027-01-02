package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.common.web.config.properties.CaptchaProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Duration;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 依据 docs/specs/auth/spec.md：验证码、客户端授权校验、密码与邮箱登录、锁定、会话期限与退出。 */
class LoginTest extends BlackboxCase {

    @Autowired
    private CaptchaProperties captchaProperties;

    @BeforeEach
    void users() {
        accounts.user(8001L, "alice", 103L);
        accounts.user(8002L, "blocked", 103L);
        accounts.user(8003L, "removed", 103L);
        jdbc.update("update sys_user set status = '1' where user_id = 8002");
        jdbc.update("update sys_user set del_flag = '1' where user_id = 8003");
    }

    @AfterEach
    void captchaOn() {
        captchaProperties.setEnable(true);
    }

    @Test
    void successfulLoginOpensASessionAndRecordsIt() {
        Api.Reply reply = login(password("admin", "admin123"));
        ok(reply);
        assertThat(reply.data().path("client_id").asString()).isEqualTo(Api.PC_CLIENT);
        assertThat(reply.data().path("expire_in").asLong()).isEqualTo(604800);
        var info = loggedIn(reply).get("/system/user/getInfo").data();
        assertThat(info.path("user").path("userName").asString()).isEqualTo("admin");
        assertThat(info.path("permissions").path(0).asString()).isEqualTo("*:*:*");
        assertThat(row("select * from sys_login_info where user_name = 'admin'")).containsEntry("status", "0").containsEntry("msg", "登录成功")
            .containsEntry("client_key", "pc").containsEntry("device_type", "pc").containsEntry("ipaddr", "127.0.0.1")
            .hasEntrySatisfying("login_time", time -> assertThat(time).isNotNull());
        assertThat(count("select count(*) from sys_user where user_id = 1 and login_ip = '127.0.0.1' and login_date > ?", java.time.LocalDateTime.now().minusMinutes(1))).isEqualTo(1);
    }

    @Test
    void requestsWithoutTheAgreedEncryptionNeverReachTheLogin() {
        Api.Reply reply = anonymous.post("/auth/login", password("admin", "admin123"));
        assertThat(reply.code()).isEqualTo(403);
        assertThat(anonymous.header("encrypt-key", "broken").post("/auth/login", password("admin", "admin123")).code()).isEqualTo(400);
        assertThat(count("select count(*) from sys_login_info")).isZero();
    }

    @Test
    void clientMustExistBeEnabledAndAllowTheGrantType() {
        rejected(login(with(password("admin", "admin123"), "clientId", "missing")), "认证权限类型错误");
        rejected(login(with(password("admin", "admin123"), "grantType", "email")), "认证权限类型错误");
        rejected(login(with(password("admin", "admin123"), "grantType", "pass")), "认证权限类型错误");
        rejected(login(with(password("admin", "admin123"), "grantType", "")), "认证权限类型不能为空");
        rejected(login(with(password("admin", "admin123"), "grantType", null)), "认证权限类型不能为空");
        rejected(login(with(password("admin", "admin123"), "clientId", null)), "认证客户端id不能为空");
        ok(admin.put("/system/client/changeStatus", Map.of("clientId", Api.PC_CLIENT, "status", "1")));
        rejected(login(password("admin", "admin123")), "认证权限类型已禁用");
    }

    @Test
    void grantTypeWithoutImplementationIsRejected() {
        jdbc.update("update sys_client set grant_type = 'password, sms' where id = 1");
        rejected(login(with(password("admin", "admin123"), "grantType", "sms")), "授权类型不正确");
        ok(login(password("admin", "admin123")));
    }

    @Test
    void malformedPayloadsAreRejected() {
        rejected(anonymous.encrypted().post("/auth/login", "null"), "");
        rejected(anonymous.encrypted().post("/auth/login", "[]"), "");
        rejected(anonymous.encrypted().post("/auth/login", "{bad"), "");
        assertThat(anonymous.encrypted().post("/auth/login", "{bad").text()).doesNotContain("Exception").doesNotContain("jackson");
    }

    @ParameterizedTest
    @CsvSource({"1,false", "2,true", "30,true", "31,false"})
    void usernameLengthBounds(int length, boolean accepted) {
        String name = "u".repeat(length);
        jdbc.update("update sys_user set user_name = left(?, 30) where user_id = 8001", name);
        Api.Reply reply = login(password(name, "admin123"));
        if (accepted) {
            ok(reply);
        } else {
            rejected(reply, "账户长度必须在2到30个字符之间");
        }
    }

    @ParameterizedTest
    @CsvSource({"4,false", "5,true", "30,true", "31,false"})
    void passwordLengthBounds(int length, boolean accepted) {
        String secret = "p".repeat(length);
        jdbc.update("update sys_user set password = ? where user_id = 8001", cn.hutool.crypto.digest.BCrypt.hashpw(secret, cn.hutool.crypto.digest.BCrypt.gensalt(4)));
        Api.Reply reply = login(password("alice", secret));
        if (accepted) {
            ok(reply);
        } else {
            rejected(reply, "用户密码长度必须在5到30个字符之间");
        }
    }

    @Test
    void captchaIsRequiredCorrectFreshAndSingleUse() {
        Map<String, Object> body = password("alice", "admin123");
        ok(login(body));
        rejected(login(body), "验证码已失效");
        rejected(login(with(password("alice", "admin123"), "code", "wrong")), "验证码错误");
        rejected(login(with(password("alice", "admin123"), "code", null)), "验证码错误");
        rejected(login(with(password("alice", "admin123"), "uuid", null)), "验证码已失效");
        Map<String, Object> stale = password("alice", "admin123");
        redis.advance(Duration.ofSeconds(119));
        ok(login(stale));
        stale = password("alice", "admin123");
        redis.advance(Duration.ofSeconds(121));
        rejected(login(stale), "验证码已失效");
        Map<String, Object> guessed = with(password("alice", "admin123"), "code", "wrong");
        Object answer = password("alice", "admin123").get("code");
        rejected(login(guessed), "验证码错误");
        rejected(login(with(guessed, "code", answer)), "验证码已失效");
        assertThat(loginLogs("alice", "1", "验证码错误")).isEqualTo(3);
        assertThat(loginLogs("alice", "1", "验证码已失效")).isEqualTo(4);
    }

    @Test
    void captchaCanBeSwitchedOff() {
        captchaProperties.setEnable(false);
        var data = anonymous.get("/auth/code").data();
        assertThat(data.path("captchaEnabled").asBoolean()).isFalse();
        assertThat(data.path("uuid").asString("")).isEmpty();
        ok(login(Map.of("clientId", Api.PC_CLIENT, "grantType", "password", "username", "alice", "password", "admin123")));
    }

    @Test
    void captchaEndpointIsRateLimitedAndReportsPublicSwitches() {
        var data = anonymous.get("/auth/code").data();
        assertThat(data.path("captchaEnabled").asBoolean()).isTrue();
        assertThat(java.util.Base64.getDecoder().decode(data.path("img").asString())).isNotEmpty();
        for (String field : new String[]{"registerEnabled", "inviteRegisterEnabled", "forgotPasswordEnabled", "mailEnabled"}) {
            assertThat(data.path(field).asBoolean(true)).as(field).isFalse();
        }
        for (int i = 2; i <= 10; i++) {
            ok(anonymous.get("/auth/code"));
        }
        assertThat(anonymous.get("/auth/code").code()).isNotEqualTo(200);
        redis.advance(Duration.ofSeconds(61));
        mail.enable();
        config("sys.account.registerUser", true);
        config("sys.account.inviteRegister", true);
        config("sys.account.forgotPassword", true);
        ok(admin.delete("/system/config/refreshCache"));
        data = anonymous.get("/auth/code").data();
        for (String field : new String[]{"registerEnabled", "inviteRegisterEnabled", "forgotPasswordEnabled", "mailEnabled"}) {
            assertThat(data.path(field).asBoolean(false)).as(field).isTrue();
        }
    }

    /** 登录失败不能用来试探账号：不存在、已删除、已停用和密码错误的应答必须完全相同。 */
    @Test
    void failedPasswordLoginsNeverRevealWhetherTheAccountExists() {
        Api.Reply existing = login(password("alice", "wrong-password"));
        rejected(existing, "用户不存在或密码错误");
        for (String name : new String[]{"nobody", "removed", "blocked"}) {
            Api.Reply reply = login(password(name, "wrong-password"));
            assertThat(reply.text()).as(name).isEqualTo(existing.text());
            assertThat(reply.status()).as(name).isEqualTo(existing.status());
        }
        rejected(login(password("nobody", "admin123")), "用户不存在或密码错误");
        rejected(login(password("removed", "admin123")), "用户不存在或密码错误");
    }

    @Test
    void disabledAccountsAreOnlyExplainedToTheirOwner() {
        rejected(login(password("blocked", "admin123")), "您的账号：blocked 已禁用");
    }

    @Test
    void unknownAccountsAreLockedLikeRealOnes() {
        for (int attempt = 1; attempt <= 4; attempt++) {
            rejected(login(password("nobody", "wrong-password")), "用户不存在或密码错误");
        }
        rejected(login(password("nobody", "wrong-password")), "密码输入错误5次，帐户锁定10分钟");
        rejected(login(password("nobody", "wrong-password")), "密码输入错误5次，帐户锁定10分钟");
    }

    @Test
    void fiveWrongPasswordsLockTheAccountForTenMinutes() {
        for (int attempt = 1; attempt <= 4; attempt++) {
            rejected(login(password("alice", "wrong-password")), "用户不存在或密码错误");
            assertThat(loginLogs("alice", "1", "密码输入错误" + attempt + "次")).as("administrators still see the count").isEqualTo(1);
        }
        rejected(login(password("alice", "wrong-password")), "密码输入错误5次，帐户锁定10分钟");
        rejected(login(password("alice", "admin123")), "密码输入错误5次，帐户锁定10分钟");
        ok(login(password("admin", "admin123")));
        redis.advance(Duration.ofMinutes(10).plusSeconds(1));
        ok(login(password("alice", "admin123")));
        assertThat(loginLogs("alice", "1", "密码输入错误")).isEqualTo(6);
    }

    @Test
    void successfulLoginClearsPreviousFailures() {
        for (int round = 0; round < 2; round++) {
            for (int attempt = 1; attempt <= 4; attempt++) {
                redis.advance(Duration.ofSeconds(10));
                rejected(login(password("alice", "wrong-password")), "用户不存在或密码错误");
            }
            redis.advance(Duration.ofSeconds(61));
            ok(login(password("alice", "admin123")));
        }
    }

    @Test
    void administratorCanUnlockAnAccount() {
        for (int attempt = 1; attempt <= 5; attempt++) {
            login(password("alice", "wrong-password"));
        }
        rejected(login(password("alice", "admin123")), "帐户锁定");
        ok(admin.get("/monitor/loginInfo/unlock/alice"));
        ok(login(password("alice", "admin123")));
    }

    @Test
    void sessionsEndAfterTheClientIdleTimeoutButActivityExtendsThem() {
        Api.Reply reply = login(password("alice", "admin123"));
        Api alice = loggedIn(reply);
        String token = reply.data().path("access_token").asString();
        idle(token, 1790);
        ok(alice.get("/system/user/getInfo"));
        var tokens = context.getBean(cc.infoq.common.security.auth.SecurityTokenService.class);
        var session = context.getBean(cc.infoq.common.security.auth.SecurityTokenStore.class).findByDigest(tokens.digest(token)).orElseThrow();
        assertThat(session.getActiveExpireTime() - System.currentTimeMillis()).isBetween(1_790_000L, 1_800_000L);
        idle(token, 1801);
        assertThat(alice.get("/system/user/getInfo").status()).isEqualTo(401);
        assertThat(alice.get("/system/user/getInfo").status()).isEqualTo(401);
    }

    /** 把会话改成已空闲指定秒数（客户端空闲上限为 1800 秒）。 */
    private void idle(String token, long seconds) {
        var store = context.getBean(cc.infoq.common.security.auth.SecurityTokenStore.class);
        var session = store.findByDigest(context.getBean(cc.infoq.common.security.auth.SecurityTokenService.class).digest(token)).orElseThrow();
        session.setLastAccessTime(System.currentTimeMillis() - seconds * 1000);
        session.setActiveExpireTime(session.getLastAccessTime() + 1_800_000);
        store.save(token, session);
    }

    @Test
    void sessionsEndWhenTheClientLifetimeIsOver() {
        Api alice = loggedIn(login(password("alice", "admin123")));
        redis.advance(Duration.ofSeconds(604_799));
        redis.advance(Duration.ofSeconds(2));
        assertThat(alice.get("/system/user/getInfo").status()).isEqualTo(401);
    }

    @Test
    void tokensOnlyWorkForTheClientTheyWereIssuedTo() {
        Api alice = loggedIn(login(password("alice", "admin123")));
        assertThat(alice.header("clientid", APP_CLIENT).get("/system/user/getInfo").status()).isEqualTo(401);
        assertThat(alice.header("clientid", null).get("/system/user/getInfo").status()).isEqualTo(401);
        ok(alice.get("/system/user/getInfo"));
    }

    @Test
    void logoutRevokesTheSessionAndIsAudited() {
        Api first = loggedIn(login(password("alice", "admin123")));
        Api second = loggedIn(login(password("alice", "admin123")));
        ok(first.send("POST", "/auth/logout", null, null));
        assertThat(first.get("/system/user/getInfo").status()).isEqualTo(401);
        assertThat(first.send("POST", "/auth/logout", null, null).status()).isEqualTo(401);
        ok(second.get("/system/user/getInfo"));
        assertThat(loginLogs("alice", "0", "退出成功")).isEqualTo(1);
    }

    @Test
    void oversizedClientHeadersDoNotSuppressTheAudit() {
        Map<String, Object> body = password("alice", "wrong-password");
        Api.Reply reply = anonymous.header("x-client-key", "k".repeat(300)).header("x-device-type", "d".repeat(300)).header("User-Agent", "Mozilla/5.0 " + "x".repeat(2000))
            .encrypted().post("/auth/login", body);
        rejected(reply, "用户不存在或密码错误");
        assertThat(loginLogs("alice", "1", "密码输入错误1次")).isEqualTo(1);
    }

    private Api.Reply requestEmailCode(String address) {
        return requestEmailCode(address, captcha());
    }

    private Api.Reply requestEmailCode(String address, Map<String, Object> captcha) {
        StringBuilder query = new StringBuilder("/resource/email/code?email=").append(address);
        captcha.forEach((name, value) -> query.append('&').append(name).append('=').append(value));
        return anonymous.get(query.toString());
    }

    private String emailCode(String address) {
        mail.enable();
        ok(requestEmailCode(address));
        assertThat(mail.mails().getLast().recipients()).containsExactly(address);
        return mail.mails().getLast().code();
    }

    private Map<String, Object> email(String address, String code) {
        return with(Map.of(), "clientId", APP_CLIENT, "grantType", "email", "email", address, "emailCode", code);
    }

    @Test
    void emailCodeLogsTheOwnerInOnce() {
        String code = emailCode("alice@example.com");
        assertThat(code).matches("\\d{4}");
        Api alice = loggedIn(login(email("alice@example.com", code)));
        assertThat(alice.get("/system/user/getInfo").data().path("user").path("userName").asString()).isEqualTo("alice");
        rejected(login(email("alice@example.com", code)), "验证码已失效");
        assertThat(row("select client_key, device_type from sys_login_info where user_name = 'alice' and status = '0'")).containsEntry("client_key", "app").containsEntry("device_type", "android");
    }

    @Test
    void emailLoginRejectsWrongExpiredAndForeignCodes() {
        String code = emailCode("alice@example.com");
        rejected(login(email("alice@example.com", "0000".equals(code) ? "1111" : "0000")), "错误1次");
        rejected(login(email("alice@example.com", code)), "验证码已失效");
        redis.advance(Duration.ofSeconds(61));
        code = emailCode("alice@example.com");
        redis.advance(Duration.ofMinutes(2).plusSeconds(1));
        rejected(login(email("alice@example.com", code)), "验证码已失效");
        rejected(login(email("nobody@example.com", "1234")), "验证码已失效");
        rejected(login(email("blocked@example.com", "1234")), "验证码已失效");
        rejected(login(email("not-an-email", "1234")), "邮箱格式错误");
        rejected(login(email("", "1234")), "邮箱不能为空");
    }

    /** 只有收得到验证码的邮箱主人才会得知账号不存在或已停用，其他人看到的应答与真实账号相同。 */
    @Test
    void emailLoginOnlyExplainsTheAccountToTheMailboxOwner() {
        String unknown = emailCode("nobody@example.com");
        String blocked = emailCode("blocked@example.com");
        rejected(login(email("nobody@example.com", unknown)), "nobody@example.com 不存在");
        rejected(login(email("blocked@example.com", blocked)), "blocked@example.com 已禁用");
        redis.advance(Duration.ofSeconds(61));
        String real = login(email("alice@example.com", wrong(emailCode("alice@example.com")))).text();
        assertThat(real).contains("邮箱验证码输入错误1次");
        for (String address : new String[]{"nobody@example.com", "blocked@example.com"}) {
            assertThat(login(email(address, wrong(emailCode(address)))).text()).as(address).isEqualTo(real);
        }
    }

    private static String wrong(String code) {
        return "0000".equals(code) ? "1111" : "0000";
    }

    @Test
    void emailCodeCannotBeRequestedTwiceWithinAMinuteOrWhenMailIsOff() {
        rejected(requestEmailCode("alice@example.com"), "当前系统没有开启邮箱功能");
        emailCode("alice@example.com");
        rejected(requestEmailCode("alice@example.com"), "访问过于频繁");
        emailCode("other@example.com");
        redis.advance(Duration.ofSeconds(61));
        emailCode("alice@example.com");
        rejected(requestEmailCode(""), "邮箱不能为空");
    }

    /** 旧客户端的发送接口不用登录就能调用，同样要先答对图形验证码，否则可以绕过页面向任意邮箱发信。 */
    @Test
    void emailCodesAreOnlySentAfterACorrectFreshAndUnusedCaptcha() {
        mail.enable();
        Map<String, Object> image = captcha();
        rejected(requestEmailCode("alice@example.com", Map.of()), "验证码已失效");
        rejected(requestEmailCode("alice@example.com", with(image, "code", "wrong")), "验证码错误");
        rejected(requestEmailCode("alice@example.com", image), "验证码已失效");
        rejected(requestEmailCode("alice@example.com", Map.of("uuid", captcha().get("uuid"))), "验证码错误");
        Map<String, Object> stale = captcha();
        redis.advance(Duration.ofSeconds(121));
        rejected(requestEmailCode("alice@example.com", stale), "验证码已失效");
        assertThat(mail.mails()).isEmpty();

        ok(requestEmailCode("alice@example.com"));
        assertThat(mail.mails()).hasSize(1);
        captchaProperties.setEnable(false);
        ok(anonymous.get("/resource/email/code?email=other@example.com"));
        assertThat(mail.mails()).hasSize(2);
    }

    @Test
    void mailFailureIsReportedWithoutServerDetails() {
        mail.enable().rejectMails();
        Api.Reply reply = requestEmailCode("alice@example.com");
        rejected(reply, "验证码发送失败");
        assertThat(reply.text()).doesNotContain("mailbox unavailable").doesNotContain("Exception");
    }

    @Test
    void unrecordedLoginsLeaveNoSession() {
        loginLeavesNoSessionWhenItCannotBeRecorded(() -> login(password("alice", "admin123")));
        String code = emailCode("alice@example.com");
        loginLeavesNoSessionWhenItCannotBeRecorded(() -> login(email("alice@example.com", code)));
    }

    @Test
    void characterCaptchaIsSupportedAsWell() {
        var type = captchaProperties.getType();
        captchaProperties.setType(cc.infoq.common.web.enums.CaptchaType.CHAR);
        try {
            Map<String, Object> body = password("alice", "admin123");
            assertThat((String) body.get("code")).hasSize(captchaProperties.getCharLength());
            rejected(login(with(body, "code", "?")), "验证码错误");
            ok(login(password("alice", "admin123")));
        } finally {
            captchaProperties.setType(type);
        }
    }

    @Test
    void usersWithoutDepartmentCanLogIn() {
        jdbc.update("update sys_user set dept_id = null where user_name = 'alice'");
        Api alice = loggedIn(login(password("alice", "admin123")));
        assertThat(alice.get("/monitor/online").rows().path(0).path("deptName").asString("")).isEmpty();
        assertThat(alice.get("/system/user/profile").data().path("roleGroup").asString("-")).isEmpty();
        assertThat(alice.get("/system/user/profile").data().path("postGroup").asString("-")).isEmpty();
    }

    @Test
    void unknownFieldsAreRejectedInsteadOfIgnored() {
        assertThat(login(with(password("admin", "admin123"), "superAdmin", true)).code()).isNotEqualTo(200);
        assertThat(count("select count(*) from sys_login_info where status = '0'")).isZero();
    }

    /** 图形验证码按来源 IP 限流：60 秒内最多 10 次，窗口过后恢复。 */
    @Test
    void captchasAreRateLimitedPerAddress() {
        for (int i = 0; i < 10; i++) {
            ok(anonymous.get("/auth/code"));
        }
        rejected(anonymous.get("/auth/code"), "访问过于频繁");
        redis.advance(java.time.Duration.ofSeconds(61));
        ok(anonymous.get("/auth/code"));
    }
}
