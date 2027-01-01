package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.blackbox.support.RemoteServiceStub;
import cc.infoq.common.oauth.config.properties.OAuthProperties;
import cc.infoq.common.oauth.domain.OAuthIdentityProfile;
import cc.infoq.system.service.SysOauthAutoRegistrationService;
import cc.infoq.system.service.SysOauthIdentityService;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** 依据 docs/specs/auth/spec.md：第三方登录、自动注册、身份绑定与解绑；第三方平台由本机 HTTP 替身扮演。 */
class OAuthTest extends BlackboxCase {

    private static final String SAFE_CALLBACK = "http://localhost/auth/oauth/github/callback";

    @Autowired
    private OAuthProperties properties;
    @Autowired
    private SysOauthAutoRegistrationService registrations;
    @Autowired
    private SysOauthIdentityService identityService;
    @Autowired
    private PlatformTransactionManager transactionManager;

    private RemoteServiceStub platform;

    @BeforeEach
    void platform() {
        platform = new RemoteServiceStub()
            .answer("/token", "{\"access_token\":\"remote-token\",\"token_type\":\"bearer\"}")
            .answer("/user/emails", "[{\"email\":\"old@example.com\",\"primary\":false,\"verified\":true},{\"email\":\"octo@example.com\",\"primary\":true,\"verified\":true}]");
        profile("42", "Octo");
        properties.setEnabled(true);
        for (String code : List.of("github", "linuxdo")) {
            OAuthProperties.Provider provider = properties.getProviders().get(code);
            provider.setClientId(code + "-id");
            provider.setClientSecret(code + "-secret");
            provider.setRedirectUri(SAFE_CALLBACK.replace("github", code));
            provider.setAuthorizeUri(platform.url("/authorize"));
            provider.setTokenUri(platform.url("/token"));
            provider.setUserInfoUri(platform.url("/user"));
        }
        jdbc.update("update sys_client set grant_type = 'password,oauth' where id = 1");
        accounts.user(8301L, "alice", 103L);
        accounts.user(8302L, "bob", 103L);
    }

    @AfterEach
    void restore() {
        platform.close();
        properties.setEnabled(false);
        properties.setAutoRegisterEnabled(true);
        properties.setRequireInviteWhenInviteRegisterEnabled(true);
        properties.getProviders().values().forEach(provider -> provider.setClientId(""));
    }

    private void profile(String id, String name) {
        platform.answer("/user", "{\"id\":" + id + ",\"login\":\"octocat\",\"name\":\"" + name + "\",\"avatar_url\":\"http://avatar/1\"}");
    }

    private void identity(long id, long userId, String provider, String subject, String status) {
        jdbc.update("insert into sys_oauth_identity(identity_id, user_id, provider_code, provider_key, provider_subject, email_verified, status, last_login_time, del_flag, create_time)"
            + " values (?, ?, ?, ?, ?, 'Y', ?, '2020-01-01 00:00:00', '0', now())", id, userId, provider, provider, subject, status);
    }

    private static Map<String, String> location(Api.Reply reply) {
        assertThat(reply.status()).as(reply.toString()).isEqualTo(302);
        return RemoteServiceStub.parameters(URI.create(reply.raw().headers().firstValue("Location").orElseThrow()).getRawQuery());
    }

    private static String path(Api.Reply reply) {
        return URI.create(reply.raw().headers().firstValue("Location").orElseThrow()).getPath();
    }

    private String state(String provider) {
        return location(anonymous.get("/auth/oauth/" + provider + "/authorize?clientId=" + Api.PC_CLIENT + "&redirect=/home")).get("state");
    }

    private Api.Reply callback(String provider, String state) {
        return anonymous.get("/auth/oauth/" + provider + "/callback?code=remote-code&state=" + state);
    }

    private String ticket(String provider) {
        return location(callback(provider, state(provider))).get("loginTicket");
    }

    private Api.Reply exchange(Api client, String ticket) {
        return client.encrypted().post("/auth/oauth/ticket", with(Map.of(), "clientId", Api.PC_CLIENT, "grantType", "oauth", "loginTicket", ticket));
    }

    private static void failed(Api.Reply reply) {
        Map<String, String> result = location(reply);
        assertThat(path(reply)).isEqualTo("/oauth/callback");
        assertThat(result).containsEntry("error", "oauth_failed").containsEntry("message", "OAuth 登录失败").doesNotContainKey("loginTicket");
    }

    @Test
    void onlyEnabledConfiguredPlatformsAreOffered() {
        assertThat(texts(anonymous.get("/auth/oauth/providers").data(), "providerCode")).containsExactly("github", "linuxdo");
        jdbc.update("update sys_oauth_provider set sort = 9 where provider_code = 'github'");
        assertThat(texts(anonymous.get("/auth/oauth/providers").data(), "providerName")).containsExactly("linux.do", "GitHub");
        properties.getProviders().get("linuxdo").setClientId("");
        assertThat(texts(anonymous.get("/auth/oauth/providers").data(), "providerCode")).containsExactly("github");
        jdbc.update("update sys_oauth_provider set allow_login = '1' where provider_code = 'github'");
        assertThat(anonymous.get("/auth/oauth/providers").data().size()).isZero();
        jdbc.update("update sys_oauth_provider set allow_login = '0', enabled = '1' where provider_code = 'github'");
        assertThat(anonymous.get("/auth/oauth/providers").data().size()).isZero();
        jdbc.update("update sys_oauth_provider set enabled = '0'");
        properties.setEnabled(false);
        assertThat(anonymous.get("/auth/oauth/providers").data().size()).isZero();
    }

    @Test
    void authorizationRedirectCarriesStateAndProofKey() {
        Api.Reply reply = anonymous.get("/auth/oauth/github/authorize?clientId=" + Api.PC_CLIENT + "&redirect=/home");
        assertThat(reply.raw().headers().firstValue("Location").orElseThrow()).startsWith(platform.url("/authorize?"));
        assertThat(location(reply)).containsEntry("client_id", "github-id").containsEntry("redirect_uri", SAFE_CALLBACK).containsEntry("response_type", "code")
            .containsEntry("scope", "read:user user:email").containsEntry("code_challenge_method", "S256").containsKeys("state", "nonce", "code_challenge").doesNotContainValue("github-secret");
        assertThat(state("github")).isNotEqualTo(state("github")).hasSizeGreaterThanOrEqualTo(32);
    }

    @Test
    void authorizationRequiresAnAllowedClientAndPlatform() {
        rejected(anonymous.get("/auth/oauth/github/authorize?clientId=missing"), "认证权限类型错误");
        rejected(anonymous.get("/auth/oauth/github/authorize?clientId=" + APP_CLIENT), "认证权限类型错误");
        rejected(anonymous.get("/auth/oauth/gitlab/authorize?clientId=" + Api.PC_CLIENT), "OAuth 平台未启用");
        jdbc.update("update sys_oauth_provider set enabled = '1' where provider_code = 'github'");
        rejected(anonymous.get("/auth/oauth/github/authorize?clientId=" + Api.PC_CLIENT), "OAuth 平台未启用");
        properties.getProviders().get("linuxdo").setClientSecret("");
        rejected(anonymous.get("/auth/oauth/linuxdo/authorize?clientId=" + Api.PC_CLIENT), "OAuth 平台未配置");
        properties.setEnabled(false);
        jdbc.update("update sys_oauth_provider set enabled = '0'");
        rejected(anonymous.get("/auth/oauth/github/authorize?clientId=" + Api.PC_CLIENT), "OAuth 登录未启用");
        jdbc.update("update sys_client set status = '1' where id = 1");
        context.getBean(org.springframework.cache.CacheManager.class).getCacheNames();
        ok(admin.put("/system/client/changeStatus", Map.of("clientId", Api.PC_CLIENT, "status", "1")));
        rejected(anonymous.get("/auth/oauth/github/authorize?clientId=" + Api.PC_CLIENT), "认证权限类型已禁用");
    }

    @ParameterizedTest
    @ValueSource(strings = {"https://evil.example", "//evil.example", "/%2F/evil.example", "/..%2Fadmin", "/%5Cevil.example", "home", "/a%0Ab"})
    void unsafeReturnAddressesAreRejected(String redirect) {
        rejected(anonymous.get("/auth/oauth/github/authorize?clientId=" + Api.PC_CLIENT + "&redirect=" + java.net.URLEncoder.encode(redirect, StandardCharsets.UTF_8)), "回跳地址不合法");
    }

    @Test
    void boundIdentityLogsInWithAOneTimeTicket() throws Exception {
        identity(1, 8301L, "github", "42", "0");
        Map<String, String> request = location(anonymous.get("/auth/oauth/github/authorize?clientId=" + Api.PC_CLIENT + "&redirect=/home"));
        Api.Reply callback = callback("github", request.get("state"));
        assertThat(path(callback)).isEqualTo("/oauth/callback");
        assertThat(location(callback)).containsEntry("redirect", "/home").containsOnlyKeys("loginTicket", "redirect");
        var token = platform.calls.getFirst();
        assertThat(token.form()).containsEntry("grant_type", "authorization_code").containsEntry("client_id", "github-id").containsEntry("client_secret", "github-secret")
            .containsEntry("code", "remote-code").containsEntry("redirect_uri", SAFE_CALLBACK);
        assertThat(Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(token.form().get("code_verifier").getBytes(StandardCharsets.US_ASCII))))
            .isEqualTo(request.get("code_challenge"));
        assertThat(platform.calls).extracting(RemoteServiceStub.Call::path).containsExactly("/token", "/user", "/user/emails");
        assertThat(platform.calls.get(1).authorization()).isEqualTo("Bearer remote-token");

        String ticket = location(callback).get("loginTicket");
        Api.Reply login = exchange(anonymous, ticket);
        assertThat(loggedIn(login).get("/system/user/getInfo").data().path("user").path("userName").asString()).isEqualTo("alice");
        rejected(exchange(anonymous, ticket), "OAuth 登录票据无效或已过期");
        assertThat(count("select count(*) from sys_oauth_identity where identity_id = 1 and last_login_time > '2021-01-01 00:00:00'")).isEqualTo(1);
        assertThat(loginLogs("alice", "0", "登录成功")).isEqualTo(1);
    }

    @Test
    void stateIsSingleUseShortLivedAndTiedToPlatformAndBrowser() {
        identity(1, 8301L, "github", "42", "0");
        String used = state("github");
        assertThat(location(callback("github", used))).containsKey("loginTicket");
        failed(callback("github", used));
        failed(callback("github", "forged"));
        failed(anonymous.get("/auth/oauth/github/callback?code=remote-code"));
        failed(callback("linuxdo", state("github")));
        String foreign = state("github");
        failed(anonymous.header("User-Agent", "another browser").get("/auth/oauth/github/callback?code=remote-code&state=" + foreign));
        failed(callback("github", foreign));
        String stale = state("github");
        redis.advance(Duration.ofMinutes(10).plusSeconds(1));
        failed(callback("github", stale));
    }

    @Test
    void platformFailuresEndOnTheErrorPageWithoutATicket() {
        identity(1, 8301L, "github", "42", "0");
        failed(anonymous.get("/auth/oauth/github/callback?error=access_denied&state=" + state("github")));
        failed(anonymous.get("/auth/oauth/github/callback?state=" + state("github")));
        platform.answer("/user/emails", 500, "application/json", "{}");
        failed(callback("github", state("github")));
        platform.answer("/user/emails", "[]").answer("/user", "{\"login\":\"octocat\"}");
        failed(callback("github", state("github")));
        platform.answer("/user", 401, "application/json", "{}");
        failed(callback("github", state("github")));
        platform.answer("/token", "{\"error\":\"bad_verification_code\"}");
        failed(callback("github", state("github")));
        platform.answer("/token", 502, "text/html", "<html>");
        failed(callback("github", state("github")));
    }

    @Test
    void ticketIsTiedToClientBrowserTimeAndAnActiveUser() {
        identity(1, 8301L, "github", "42", "0");
        rejected(exchange(anonymous.header("User-Agent", "another browser"), ticket("github")), "票据无效或已过期");
        jdbc.update("update sys_client set grant_type = 'password,oauth' where id = 2");
        rejected(submit("/auth/oauth/ticket", with(Map.of(), "clientId", APP_CLIENT, "grantType", "oauth", "loginTicket", ticket("github"))), "票据无效或已过期");
        String stale = ticket("github");
        redis.advance(Duration.ofSeconds(121));
        rejected(exchange(anonymous, stale), "票据无效或已过期");
        rejected(exchange(anonymous, ""), "票据不能为空");
        rejected(submit("/auth/oauth/ticket", with(Map.of(), "clientId", Api.PC_CLIENT, "grantType", "password", "loginTicket", "x")), "认证权限类型错误");
        rejected(submit("/auth/oauth/ticket", with(Map.of(), "clientId", "missing", "grantType", "oauth", "loginTicket", "x")), "认证权限类型错误");
        rejected(anonymous.encrypted().post("/auth/oauth/ticket", "null"), "");
        assertThat(anonymous.post("/auth/oauth/ticket", Map.of("loginTicket", "x")).code()).isEqualTo(403);
        String ticket = ticket("github");
        jdbc.update("update sys_user set status = '1' where user_id = 8301");
        rejected(exchange(anonymous, ticket), "您的账号：alice 已禁用");
        ticket = ticket("github");
        jdbc.update("update sys_user set status = '0', del_flag = '1' where user_id = 8301");
        rejected(exchange(anonymous, ticket), "不存在");
    }

    @Test
    void disabledIdentityCannotLogIn() {
        identity(1, 8301L, "github", "42", "1");
        failed(callback("github", state("github")));
        assertThat(loginLogs("oauth:github", "1", "OAuth 身份绑定已停用")).isEqualTo(1);
    }

    private void openRegistration() {
        jdbc.update("update sys_oauth_provider set allow_auto_register = '0'");
        config("sys.account.registerUser", true);
        ok(admin.delete("/system/config/refreshCache"));
    }

    private Map<String, Object> registered(String subject) {
        return row("select u.* from sys_user u join sys_oauth_identity i on i.user_id = u.user_id where i.provider_subject = ?", subject);
    }

    @Test
    void firstLoginCreatesAnAccountOnceWhenEverySwitchAllowsIt() {
        openRegistration();
        ok(exchange(anonymous, ticket("github")));
        Map<String, Object> user = registered("42");
        assertThat(user).containsEntry("nick_name", "Octo").containsEntry("email", "octo@example.com").containsEntry("dept_id", 112L).containsEntry("status", "0")
            .containsEntry("user_type", "sys_user").containsEntry("create_dept", 112L);
        assertThat((String) user.get("user_name")).matches("oauth_[0-9a-f]{14}");
        assertThat((String) user.get("password")).startsWith("$2a$");
        assertThat(redis.heldLocks()).as("the registration lock is released").isEmpty();
        assertThat(count("select count(*) from sys_user_role ur join sys_role r on r.role_id = ur.role_id where ur.user_id = ? and r.role_key = 'owner'", user.get("user_id"))).isEqualTo(1);
        assertThat(count("select count(*) from sys_user_post where user_id = ?", user.get("user_id"))).isEqualTo(1);
        assertThat(row("select * from sys_oauth_identity where provider_subject = '42'")).containsEntry("provider_code", "github").containsEntry("open_id", "42")
            .containsEntry("provider_username", "octocat").containsEntry("provider_email", "octo@example.com").containsEntry("email_verified", "Y").containsEntry("status", "0");
        ok(exchange(anonymous, ticket("github")));
        assertThat(count("select count(*) from sys_user where user_name like 'oauth_%'")).isEqualTo(1);
    }

    @Test
    void firstLoginIsRefusedWhenAnySwitchForbidsIt() {
        failed(callback("github", state("github")));
        openRegistration();
        properties.setAutoRegisterEnabled(false);
        failed(callback("github", state("github")));
        assertThat(loginLogs("oauth:github", "1", "OAuth 自动注册未启用")).isEqualTo(2);
        properties.setAutoRegisterEnabled(true);
        config("sys.account.inviteRegister", true);
        ok(admin.delete("/system/config/refreshCache"));
        failed(callback("github", state("github")));
        assertThat(loginLogs("oauth:github", "1", "未受邀请用户无法登录")).isEqualTo(1);
        config("sys.account.registerUser", false);
        ok(admin.delete("/system/config/refreshCache"));
        failed(callback("github", state("github")));
        assertThat(loginLogs("oauth:github", "1", "当前系统没有开启注册功能")).isEqualTo(1);
        assertThat(count("select count(*) from sys_oauth_identity")).isZero();
        config("sys.account.registerUser", true);
        ok(admin.delete("/system/config/refreshCache"));
        properties.setRequireInviteWhenInviteRegisterEnabled(false);
        assertThat(location(callback("github", state("github")))).containsKey("loginTicket");
    }

    @Test
    void longPlatformNamesAndMissingAddressesStillFitTheAccount() {
        openRegistration();
        profile("4242", "名".repeat(128));
        platform.answer("/user/emails", "[{\"email\":\"unverified@example.com\",\"primary\":true,\"verified\":false}]");
        ok(exchange(anonymous, ticket("github")));
        assertThat(registered("4242")).containsEntry("nick_name", "名".repeat(30)).hasEntrySatisfying("email", email -> assertThat((String) email).endsWith("@oauth-connect.invalid").hasSizeLessThanOrEqualTo(50));
        assertThat(value("select provider_nickname from sys_oauth_identity where provider_subject = '4242'", String.class)).hasSize(128);
        String longest = "a".repeat(38) + "@example.com";
        profile("4141", "边界");
        platform.answer("/user/emails", "[{\"email\":\"" + longest + "\",\"primary\":true,\"verified\":true}]");
        ok(exchange(anonymous, ticket("github")));
        assertThat(registered("4141")).as("50 characters still fit").containsEntry("email", longest);
        String address = "a".repeat(60) + "@example.com";
        profile("4343", "");
        platform.answer("/user/emails", "[{\"email\":\"" + address + "\",\"primary\":true,\"verified\":true}]");
        ok(exchange(anonymous, ticket("github")));
        assertThat(registered("4343")).hasEntrySatisfying("nick_name", name -> assertThat((String) name).startsWith("oauth_"));
        assertThat(value("select provider_email from sys_oauth_identity where provider_subject = '4343'", String.class)).isEqualTo(address);
    }

    @Test
    void addressOwnedByAnotherAccountBlocksAutomaticRegistration() {
        openRegistration();
        accounts.user(8303L, "octo", 103L);
        failed(callback("github", state("github")));
        assertThat(count("select count(*) from sys_oauth_identity")).isZero();
        assertThat(count("select count(*) from sys_user where user_name like 'oauth_%'")).isZero();
    }

    @ParameterizedTest
    @ValueSource(strings = {"delete from sys_role where role_key = 'owner'", "delete from sys_post where post_code = 'user'", "delete from sys_dept where dept_id = 112"})
    void missingDefaultsPreventAutomaticRegistration(String removal) {
        openRegistration();
        jdbc.update(removal);
        failed(callback("github", state("github")));
        assertThat(count("select count(*) from sys_user where user_name like 'oauth_%'")).isZero();
    }

    @Test
    void linuxDoProfileVariantsAreUnderstood() {
        openRegistration();
        platform.answer("/user", "{\"id\":7,\"active\":true,\"username\":\"penguin\",\"avatar_url\":\"http://avatar/7\"}");
        ok(exchange(anonymous, ticket("linuxdo")));
        assertThat(registered("7")).containsEntry("nick_name", "penguin").containsEntry("email", "linuxdo-7@linuxdo-connect.invalid");
        assertThat(value("select email_verified from sys_oauth_identity where provider_subject = '7'", String.class)).isEqualTo("N");
        platform.answer("/user", "{\"id\":8,\"active\":true,\"login\":\"tux\",\"name\":\"Tux\",\"email\":\"tux@example.com\",\"avatar\":\"http://avatar/8\"}");
        ok(exchange(anonymous, ticket("linuxdo")));
        assertThat(registered("8")).containsEntry("nick_name", "Tux").containsEntry("email", "tux@example.com");
        assertThat(row("select * from sys_oauth_identity where provider_subject = '8'")).containsEntry("provider_username", "tux").containsEntry("provider_avatar", "http://avatar/8").containsEntry("email_verified", "Y")
            .containsEntry("open_id", "8").containsEntry("status", "0").containsEntry("del_flag", "0")
            .hasEntrySatisfying("last_login_time", time -> assertThat(time).isNotNull())
            .hasEntrySatisfying("metadata_json", metadata -> assertThat(metadata instanceof byte[] json ? new String(json, StandardCharsets.UTF_8) : metadata.toString()).contains("tux"));
        platform.answer("/user", "{\"username\":\"nobody\"}");
        failed(callback("linuxdo", state("linuxdo")));
    }

    /** linux.do 未认证（active 不为 true）的账号不能注册，也不能占用它声称的邮箱。 */
    @ParameterizedTest
    @ValueSource(strings = {"\"active\":false,", "\"active\":null,", "\"active\":\"\",", ""})
    void unverifiedLinuxDoAccountsCannotRegister(String active) {
        openRegistration();
        for (String email : List.of("", ",\"email\":\"tux@example.com\"")) {
            platform.answer("/user", "{" + active + "\"id\":9,\"username\":\"tux\"" + email + "}");
            failed(callback("linuxdo", state("linuxdo")));
        }
        assertThat(count("select count(*) from sys_oauth_identity")).isZero();
        assertThat(count("select count(*) from sys_user where user_name like 'oauth_%' or email = 'tux@example.com'")).isZero();
        assertThat(loginLogs("oauth:linuxdo", "1", "第三方账号未通过平台认证")).isEqualTo(2);
    }

    @Test
    void linuxDoVerificationOnlyAppliesToRegistration() {
        identity(3, 8301L, "linuxdo", "9", "0");
        platform.answer("/user", "{\"id\":9,\"active\":false,\"username\":\"tux\"}");
        assertThat(loggedIn(exchange(anonymous, ticket("linuxdo"))).get("/system/user/getInfo").data().path("user").path("userName").asString()).isEqualTo("alice");
    }

    private Api.Reply bind(Api user, String provider) {
        Api.Reply authorize = user.get("/system/user/profile/oauth/" + provider + "/bind/authorize?redirect=/profile?tab=oauth");
        ok(authorize);
        return callback(provider, RemoteServiceStub.parameters(URI.create(authorize.data().asString()).getRawQuery()).get("state"));
    }

    @Test
    void signedInUserBindsListsAndLogsInWithThePlatform() {
        Api alice = asUser(8301L);
        Api.Reply bound = bind(alice, "github");
        assertThat(path(bound)).isEqualTo("/profile");
        assertThat(location(bound)).containsEntry("tab", "oauth").containsEntry("bind", "success").containsEntry("provider", "github").doesNotContainKey("loginTicket");
        var identities = alice.get("/system/user/profile/oauth/identities").data();
        assertThat(identities.size()).isEqualTo(1);
        assertThat(identities.path(0).path("providerName").asString()).isEqualTo("GitHub");
        assertThat(identities.path(0).path("status").asString()).isEqualTo("0");
        assertThat(identities.path(0).path("identityId").asLong()).isEqualTo(value("select identity_id from sys_oauth_identity", Long.class));
        assertThat(identities.path(0).path("createTime").asString("")).isNotBlank();
        assertThat(identities.path(0).path("passwordConfirmationRequired").asBoolean()).isTrue();
        assertThat(identities.toString()).doesNotContain("\"42\"");
        assertThat(asUser(8302L).get("/system/user/profile/oauth/identities").data().size()).isZero();
        assertThat(path(bind(alice, "github"))).isEqualTo("/profile");
        assertThat(count("select count(*) from sys_oauth_identity")).isEqualTo(1);
        assertThat(redis.heldLocks()).as("the binding lock is released").isEmpty();
        ok(exchange(anonymous, ticket("github")));
        assertThat(alice.get("/system/user/profile/oauth/identities").data().path(0).path("lastLoginTime").asString("")).isNotBlank();
    }

    /** 锁若在提交前释放，同时到达的第二个请求读不到绑定，会重复注册或误报。 */
    @Test
    void theExternalAccountStaysLockedUntilTheTransactionEnds() {
        OAuthIdentityProfile profile = new OAuthIdentityProfile();
        profile.setProviderCode("github");
        profile.setProviderKey("github");
        profile.setSubject("77");
        profile.setUsername("locked");
        TransactionTemplate transaction = new TransactionTemplate(transactionManager);
        Long userId = transaction.execute(status -> {
            Long created = registrations.autoRegisterAndBind(profile);
            assertThat(redis.heldLocks()).as("not committed yet").singleElement().asString().startsWith("oauth:bind:github:github:");
            return created;
        });
        assertThat(redis.heldLocks()).as("released after commit").isEmpty();
        transaction.executeWithoutResult(status -> {
            identityService.bindIdentity(userId, null, profile);
            assertThat(redis.heldLocks()).hasSize(1);
            status.setRollbackOnly();
        });
        assertThat(redis.heldLocks()).as("released after rollback").isEmpty();
    }

    @Test
    void oneExternalAccountBelongsToOneUserAndOneUserHasOneAccountPerPlatform() {
        bind(asUser(8301L), "github");
        failed(bind(asUser(8302L), "github"));
        assertThat(jdbc.queryForList("select user_id from sys_oauth_identity", Long.class)).containsExactly(8301L);
        profile("43", "Second");
        failed(bind(asUser(8301L), "github"));
        assertThat(jdbc.queryForList("select provider_subject from sys_oauth_identity", String.class)).containsExactly("42");
    }

    @Test
    void bindingRequiresThePlatformToAllowIt() {
        jdbc.update("update sys_oauth_provider set allow_bind = '1' where provider_code = 'github'");
        rejected(asUser(8301L).get("/system/user/profile/oauth/github/bind/authorize"), "未启用账号绑定");
        rejected(asUser(8301L).get("/system/user/profile/oauth/gitlab/bind/authorize"), "未启用账号绑定");
        rejected(asUser(8301L).get("/system/user/profile/oauth/linuxdo/bind/authorize?redirect=//evil"), "回跳地址不合法");
        assertThat(anonymous.get("/system/user/profile/oauth/linuxdo/bind/authorize").status()).isEqualTo(401);
    }

    private Api.Reply unbind(Api user, long id, Object password) {
        return user.encrypted().post("/system/user/profile/oauth/identities/" + id + "/unbind", with(Map.of(), "currentPassword", password));
    }

    @Test
    void removingTheLastPlatformNeedsTheCurrentPassword() {
        identity(1, 8301L, "github", "42", "0");
        Api alice = asUser(8301L);
        rejected(unbind(alice, 1, null), "必须验证当前密码");
        redis.advance(Duration.ofSeconds(10));
        rejected(unbind(alice, 1, " "), "必须验证当前密码");
        rejected(unbind(alice, 1, "wrong-password"), "当前密码验证失败");
        assertThat(count("select count(*) from sys_oauth_identity where del_flag = '0'")).isEqualTo(1);
        ok(unbind(alice, 1, "admin123"));
        assertThat(alice.get("/system/user/profile/oauth/identities").data().size()).isZero();
    }

    @Test
    void anUnboundAccountCanBeBoundAgainByAnyone() {
        identity(1, 8301L, "github", "42", "0");
        ok(unbind(asUser(8301L), 1, "admin123"));
        assertThat(path(bind(asUser(8301L), "github"))).isEqualTo("/profile");
        Long again = value("select identity_id from sys_oauth_identity where user_id = 8301 and del_flag = '0'", Long.class);
        ok(unbind(asUser(8301L), again, "admin123"));
        assertThat(path(bind(asUser(8302L), "github"))).isEqualTo("/profile");
    }

    @Test
    void otherPlatformsKeepTheAccountReachableSoNoPasswordIsNeeded() {
        identity(1, 8301L, "github", "42", "0");
        identity(2, 8301L, "linuxdo", "7", "0");
        Api alice = asUser(8301L);
        assertThat(alice.get("/system/user/profile/oauth/identities").data().path(0).path("passwordConfirmationRequired").asBoolean(true)).isFalse();
        ok(unbind(alice, 1, null));
        rejected(unbind(alice, 2, null), "必须验证当前密码");
    }

    @Test
    void identitiesOfOthersCannotBeRemoved() {
        identity(1, 8301L, "github", "42", "0");
        rejected(unbind(asUser(8302L), 1, "admin123"), "不存在或无权操作");
        rejected(unbind(asUser(8302L), 999, "admin123"), "不存在或无权操作");
        assertThat(count("select count(*) from sys_oauth_identity")).isEqualTo(1);
    }

    @Test
    void unrecordedLoginsLeaveNoSession() {
        identity(1, 8301, "github", "42", "0");
        String ticket = ticket("github");
        loginLeavesNoSessionWhenItCannotBeRecorded(() -> exchange(anonymous, ticket));
    }

    /** 同一外部账号的注册与绑定互斥：另一个请求持有锁时提示稍后再试，不产生半成品数据。 */
    @Test
    void concurrentRequestsForTheSameExternalAccountAreTurnedAway() {
        openRegistration();
        redis.holdLocks("oauth:bind:");
        failed(callback("github", state("github")));
        bind(asUser(8301L), "github");
        assertThat(count("select count(*) from sys_oauth_identity")).isZero();
        redis.recover();
        ok(asUser(8301L).get("/system/user/getInfo"));
        bind(asUser(8301L), "github");
        assertThat(count("select count(*) from sys_oauth_identity")).isEqualTo(1);
    }

    private cc.infoq.common.oauth.domain.OAuthIdentityProfile external(String subject) {
        var profile = new cc.infoq.common.oauth.domain.OAuthIdentityProfile();
        profile.setProviderCode("github");
        profile.setProviderKey("github");
        profile.setSubject(subject);
        return profile;
    }

    @Test
    void automaticRegistrationIsIdempotentAndReportsConflicts() {
        var registration = context.getBean(cc.infoq.system.service.SysOauthAutoRegistrationService.class);
        var large = external("100");
        large.setAvatar("http://avatar/" + "a".repeat(600));
        Long user = registration.autoRegisterAndBind(large);
        assertThat(registration.autoRegisterAndBind(large)).isEqualTo(user);
        assertThat(row("select provider_avatar, email_verified from sys_oauth_identity where user_id = ?", user)).containsEntry("provider_avatar", null).containsEntry("email_verified", "N");

        jdbc.update("delete from sys_oauth_identity");
        assertThatThrownBy(() -> registration.autoRegisterAndBind(large)).hasMessageContaining("失败");
        database.affectNothing("SysUserMapper.insert");
        assertThatThrownBy(() -> registration.autoRegisterAndBind(external("101"))).isInstanceOf(cc.infoq.common.exception.user.UserException.class);
        database.reset();
        jdbc.update("insert into sys_oauth_identity(identity_id, user_id, provider_code, provider_key, provider_subject, email_verified, status, del_flag, create_time) values (9, 8302, 'github', 'github', '102', 'N', '0', '1', now())");
        assertThatThrownBy(() -> registration.autoRegisterAndBind(external("102"))).hasMessageContaining("稍候");
        assertThat(count("select count(*) from sys_user where user_name like 'oauth\\_%'")).isEqualTo(1);
    }

    @Test
    void interruptedOrExpiredLocksNeverCorruptTheBinding() {
        var registration = context.getBean(cc.infoq.system.service.SysOauthAutoRegistrationService.class);
        var identities = context.getBean(cc.infoq.system.service.SysOauthIdentityService.class);
        var github = new cc.infoq.system.domain.vo.SysOauthProviderVo();
        github.setEnabled("0");
        github.setAllowBind("1");
        assertThatThrownBy(() -> identities.bindIdentity(8301L, github, external("200"))).hasMessageContaining("绑定");
        github.setEnabled("1");
        github.setAllowBind("0");
        assertThatThrownBy(() -> identities.bindIdentity(8301L, github, external("200"))).hasMessageContaining("绑定");
        github.setEnabled("0");
        Thread.currentThread().interrupt();
        assertThatThrownBy(() -> identities.bindIdentity(8301L, github, external("200"))).hasMessageContaining("稍候");
        assertThat(Thread.interrupted()).isTrue();
        Thread.currentThread().interrupt();
        assertThatThrownBy(() -> registration.autoRegisterAndBind(external("200"))).hasMessageContaining("稍候");
        assertThat(Thread.interrupted()).isTrue();
        assertThat(count("select count(*) from sys_oauth_identity")).isZero();
        redis.expireLocks("oauth:bind:");
        identities.bindIdentity(8301L, github, external("200"));
        registration.autoRegisterAndBind(external("201"));
        assertThat(count("select count(*) from sys_oauth_identity")).isEqualTo(2);
    }

    @Test
    void unbindingIsSafeAgainstMissingDataAndConcurrentRemoval() {
        identity(1, 8301, "github", "42", "0");
        var identities = context.getBean(cc.infoq.system.service.SysOauthIdentityService.class);
        assertThatThrownBy(() -> identities.unbindIdentity(8301L, 1L, null)).hasMessageContaining("密码");
        database.affectNothing("SysOauthIdentityMapper.deleteByIdPhysically");
        rejected(unbind(asUser(8301L), 1, "admin123"), "不存在");
        database.reset();
        jdbc.update("update sys_user set password = '' where user_id = 8301");
        rejected(unbind(asUser(8301L), 1, "admin123"), "密码");
        jdbc.update("delete from sys_user where user_id = 8301");
        var bo = new cc.infoq.system.domain.bo.SysOauthIdentityUnbindBo();
        bo.setCurrentPassword("admin123");
        assertThatThrownBy(() -> identities.unbindIdentity(8301L, 1L, bo)).hasMessageContaining("密码");
        assertThat(count("select count(*) from sys_oauth_identity")).isEqualTo(1);
    }

    @Test
    void unknownPlatformsInTheDatabaseAreNeverOffered() {
        jdbc.update("insert into sys_oauth_provider(provider_id, provider_code, provider_name, enabled, allow_login, allow_bind, allow_auto_register, sort) values (99, 'gone', '已下线', '0', '0', '0', '0', 1)");
        var providers = context.getBean(cc.infoq.system.service.SysOauthProviderService.class);
        assertThat(anonymous.get("/auth/oauth/providers").text()).doesNotContain("gone");
        assertThatThrownBy(() -> providers.requireEnabledLoginProvider(" ")).hasMessageContaining("不受支持");
        assertThatThrownBy(() -> providers.requireBindProvider("missing")).isInstanceOf(cc.infoq.common.exception.ServiceException.class);
    }

    @Test
    void ticketsNeedTheOAuthGrantAndTheOriginalBrowser() {
        identity(1, 8301, "github", "42", "0");
        var strategy = context.getBean(cc.infoq.system.service.impl.oauth.OAuthAuthStrategy.class);
        var client = context.getBean(cc.infoq.system.service.SysClientService.class).queryByClientId(Api.PC_CLIENT);
        String ticket = ticket("github");
        String body = "{\"clientId\":\"" + Api.PC_CLIENT + "\",\"grantType\":\"%s\",\"loginTicket\":\"" + ticket + "\"}";
        assertThatThrownBy(() -> strategy.loginForResult(body.formatted("password"), client)).hasMessage("认证权限类型错误");
        assertThatThrownBy(() -> strategy.loginForResult(body.formatted("oauth"), client)).isInstanceOf(cc.infoq.common.exception.ServiceException.class);
    }

    /** 第三方登录成功后同样在约 5 秒后推送欢迎消息；这里直接执行已排期的任务，不真实等待。 */
    @Test
    void oauthLoginsAreGreetedToo() {
        identity(1, 8301, "github", "42", "0");
        var timers = (java.util.concurrent.ScheduledThreadPoolExecutor) context.getBean(java.util.concurrent.ScheduledExecutorService.class);
        var earlier = java.util.Set.copyOf(timers.getQueue());
        ok(exchange(anonymous, ticket("github")));
        var greeting = timers.getQueue().stream().filter(task -> !earlier.contains(task)).filter(task -> ((java.util.concurrent.Delayed) task).getDelay(java.util.concurrent.TimeUnit.MILLISECONDS) > 3_000).findFirst().orElseThrow();
        var received = new java.util.concurrent.CopyOnWriteArrayList<cc.infoq.common.sse.dto.SseMessageDto>();
        var topic = redis.client().getTopic("global:sse");
        int listener = topic.addListener(cc.infoq.common.sse.dto.SseMessageDto.class, (channel, message) -> received.add(message));
        try {
            greeting.run();
        } finally {
            topic.removeListener(listener);
        }
        // 其他用例触发的欢迎消息也会在 5 秒后到达，只核对本用例的用户
        assertThat(received).filteredOn(message -> message.getUserIds().contains(8301L)).singleElement().satisfies(message -> {
            assertThat(message.getUserIds()).containsExactly(8301L);
            assertThat(message.getMessage()).contains("好，欢迎登录");
        });
    }

    @Test
    void separateFrontendsKeepTheErrorPageUnambiguous() {
        String single = properties.getFrontendCallbackPath();
        properties.getFrontendCallbackPaths().put("/vue/", "/vue/oauth/callback");
        try {
            Api.Reply reply = callback("github", "forged-state");
            assertThat(reply.status()).as("多前端部署时无法判断回到哪一个，不做跳转").isNotEqualTo(302);
            assertThat(reply.text()).doesNotContain("forged-state");
        } finally {
            properties.getFrontendCallbackPaths().clear();
        }
        assertThat(properties.getFrontendCallbackPath()).isEqualTo(single);
    }

    /** 未配置地址时必须使用平台官方地址，不能把授权码发到别处。 */
    @Test
    void platformAddressesDefaultToTheOfficialOnes() {
        var official = new cc.infoq.common.oauth.config.properties.OAuthProperties.Provider();
        official.setClientId("id");
        official.setClientSecret("secret");
        official.setRedirectUri("http://localhost/auth/oauth/callback");
        for (var adapter : context.getBeansOfType(cc.infoq.common.oauth.adapter.OAuthProviderAdapter.class).values()) {
            var pending = new cc.infoq.common.oauth.domain.OAuthPendingSession();
            pending.setState("state");
            pending.setCodeVerifier("verifier-verifier-verifier-verifier-verifier");
            String address = adapter.buildAuthorizationUri(official, pending).toString();
            assertThat(address).startsWith("github".equals(adapter.providerCode()) ? "https://github.com/login/oauth/authorize?" : "https://connect.linux.do/oauth2/authorize?");
        }
    }

    @Test
    void platformsMustAllowBindingAndBeEnabled() {
        var providers = context.getBean(cc.infoq.system.service.SysOauthProviderService.class);
        jdbc.update("update sys_oauth_provider set enabled = '0', allow_bind = '0' where provider_code = 'github'");
        assertThat(providers.requireBindProvider("github").getProviderCode()).isEqualTo("github");
        jdbc.update("update sys_oauth_provider set enabled = '1' where provider_code = 'github'");
        assertThatThrownBy(() -> providers.requireBindProvider("github")).hasMessageContaining("绑定");
        jdbc.update("update sys_oauth_provider set enabled = '0', allow_bind = '1' where provider_code = 'github'");
        assertThatThrownBy(() -> providers.requireBindProvider("github")).hasMessageContaining("绑定");
    }

    /** 绑定票据只对申请时的平台有效，不能拿去绑定另一个平台的身份。 */
    @Test
    void bindingTicketsBelongToOnePlatform() {
        ok(asUser(8301L).get("/system/user/profile/oauth/linuxdo/bind/authorize?redirect=/profile"));
        String key = redis.keys().stream().filter(name -> name.startsWith("oauth:state:linuxdo:")).findFirst().orElseThrow();
        cc.infoq.common.oauth.domain.OAuthPendingSession pending = cc.infoq.common.redis.utils.RedisUtils.getCacheObject(key);
        String ticket = pending.getClientId();
        assertThat(ticket).startsWith("bind.");
        var callback = new cc.infoq.common.oauth.domain.OAuthCallbackResult();
        callback.setClientId(ticket);
        callback.setRedirect("/profile");
        callback.setBrowserBinding(pending.getBrowserBinding());
        callback.setProfile(external("300"));
        var service = org.springframework.test.util.AopTestUtils.getUltimateTargetObject(context.getBean(cc.infoq.system.service.SysOauthLoginService.class));
        assertThatThrownBy(() -> org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "handleBindCallback", "github", callback, pending.getBrowserBinding()))
            .isInstanceOf(cc.infoq.common.exception.ServiceException.class);
        assertThat(count("select count(*) from sys_oauth_identity")).isZero();
    }

    /** 平台编码和平台实例都相同才是同一个外部账号，不同平台的用户编号可能恰好相同。 */
    @ParameterizedTest
    @CsvSource({"linuxdo, github", "github, other-instance"})
    void theSameSubjectOnAnotherPlatformIsSomebodyElse(String provider, String key) {
        identity(1, 8301L, provider, "42", "0");
        jdbc.update("update sys_oauth_identity set provider_key = ? where identity_id = 1", key);
        failed(callback("github", state("github")));
        assertThat(path(bind(asUser(8302L), "github"))).isEqualTo("/profile");
        assertThat(jdbc.queryForList("select user_id from sys_oauth_identity order by identity_id = 1 desc", Long.class)).containsExactly(8301L, 8302L);

        jdbc.update("delete from sys_oauth_identity where identity_id <> 1");
        openRegistration();
        ok(exchange(anonymous, ticket("github")));
        assertThat(count("select count(*) from sys_oauth_identity where provider_subject = '42' and user_id not in (8301, 8302)")).isEqualTo(1);
    }

    @Test
    void onlyUsablePlatformsOfTheSameUserCountAsAnotherWayToLogIn() {
        identity(1, 8301L, "github", "42", "0");
        identity(2, 8301L, "linuxdo", "7", "1");
        identity(3, 8302L, "github", "43", "0");
        rejected(unbind(asUser(8301L), 1, null), "必须验证当前密码");
    }

    @Test
    void platformsAreListedByLatestUseAndOnlyTheUsedOneIsTouched() {
        identity(1, 8301L, "github", "42", "0");
        identity(2, 8301L, "linuxdo", "7", "0");
        assertThat(texts(asUser(8301L).get("/system/user/profile/oauth/identities").data(), "providerCode")).containsExactly("linuxdo", "github");
        onlyAffects(Map.of("sys_oauth_identity", "identity_id = 1"), () -> ok(exchange(anonymous, ticket("github"))));
        assertThat(texts(asUser(8301L).get("/system/user/profile/oauth/identities").data(), "providerCode")).containsExactly("github", "linuxdo");
    }
}
