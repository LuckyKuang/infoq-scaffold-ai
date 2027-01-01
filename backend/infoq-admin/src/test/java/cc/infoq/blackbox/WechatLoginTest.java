package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.blackbox.support.RemoteServiceStub;
import cc.infoq.system.config.WechatMiniAppProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 依据 docs/specs/auth/spec.md「微信小程序 code 登录」：用 code 换取 openid，再按既有身份关系签发会话。 */
class WechatLoginTest extends BlackboxCase {

    private static final String CLIENT = "edda41a953c4a2604febf8a305b441ce";
    private static final String OPENID = "oABCD1234567890abcdefghijklm";

    @Autowired
    private WechatMiniAppProperties properties;

    private RemoteServiceStub wechat;

    @BeforeEach
    void wechat() {
        wechat = new RemoteServiceStub();
        properties.setSessionEndpoint(wechat.url("/sns/jscode2session"));
        session("{\"openid\":\"" + OPENID + "\",\"session_key\":\"secret-session\",\"unionid\":\"union-1\"}");
        jdbc.update("update sys_oauth_provider set enabled = '0', allow_login = '0' where provider_code = 'wechat_miniapp'");
        jdbc.update("update sys_client set grant_type = 'password,miniapp' where id = 3");
        accounts.user(8401L, "alice", 103L);
        jdbc.update("insert into sys_oauth_identity(identity_id, user_id, provider_code, provider_key, provider_subject, email_verified, status, del_flag, create_time)"
            + " values (1, 8401, 'wechat_miniapp', 'wx-blackbox', ?, 'N', '0', '0', now())", OPENID);
    }

    @AfterEach
    void restore() {
        wechat.close();
        properties.setEnabled(true);
        properties.setAutoRegisterEnabled(false);
        properties.setRequireInviteWhenInviteRegisterEnabled(true);
    }

    /** 微信真实接口返回 JSON 正文，但 Content-Type 是 text/plain。 */
    private void session(String body) {
        wechat.answer("/sns/jscode2session", 200, "text/plain", body);
    }

    private Api.Reply login(String code) {
        return login(with(Map.of(), "clientId", CLIENT, "grantType", "miniapp", "code", code));
    }

    @Test
    void availabilityIsPublicAndRevealsNothingElse() {
        assertThat(anonymous.get("/auth/wechat-miniapp/enabled").data().asBoolean(false)).isTrue();
        properties.setEnabled(false);
        Api.Reply reply = anonymous.get("/auth/wechat-miniapp/enabled");
        assertThat(reply.data().asBoolean(true)).isFalse();
        assertThat(reply.text()).doesNotContain("wx-blackbox");
    }

    @Test
    void boundUserLogsInThroughTheSharedSessionFlow() {
        Api alice = loggedIn(login("js-code"));
        assertThat(alice.get("/system/user/getInfo").data().path("user").path("userName").asString()).isEqualTo("alice");
        assertThat(wechat.calls).singleElement().satisfies(call -> assertThat(call.query()).containsEntry("appid", "wx-blackbox").containsEntry("secret", "wx-blackbox-secret")
            .containsEntry("js_code", "js-code").containsEntry("grant_type", "authorization_code"));
        assertThat(loginLogs("alice", "0", "登录成功")).isEqualTo(1);
        assertThat(count("select count(*) from sys_oauth_identity where last_login_time is not null")).isEqualTo(1);
    }

    @ParameterizedTest
    @ValueSource(strings = {"{\"errcode\":40029,\"errmsg\":\"invalid code\"}", "{\"errcode\":40029,\"openid\":\"" + OPENID + "\"}", "{\"session_key\":\"x\"}", "{\"openid\":\" \"}"})
    void rejectedCodesDoNotLogIn(String body) {
        session(body);
        rejected(login("js-code"), "微信小程序授权已失效或无效");
        assertThat(count("select count(*) from sys_login_info where status = '0'")).isZero();
    }

    @Test
    void outagesAreReportedWithoutLeakingTheSecret() {
        wechat.answer("/sns/jscode2session", 502, "text/html", "<html>");
        rejected(login("js-code"), "微信小程序认证服务暂不可用");
        session("<html>not json</html>");
        rejected(login("js-code"), "微信小程序认证服务暂不可用");
        session("");
        assertThat(login("js-code").code()).isNotEqualTo(200);
        wechat.close();
        Api.Reply reply = login("js-code");
        rejected(reply, "微信小程序认证服务暂不可用");
        assertThat(reply.text()).doesNotContain("wx-blackbox-secret").doesNotContain("127.0.0.1");
    }

    @Test
    void codesAreForwardedLiterally() {
        ok(login("a b&appid=other+%zz{}"));
        assertThat(wechat.calls.getLast().query()).containsEntry("js_code", "a b&appid=other+%zz{}").containsEntry("appid", "wx-blackbox");
        rejected(login(""), "登录 code 不能为空");
    }

    @Test
    void platformSwitchIdentityAndUserStateAreRespected() {
        jdbc.update("update sys_oauth_provider set allow_login = '1' where provider_code = 'wechat_miniapp'");
        rejected(login("js-code"), "OAuth 平台未启用");
        jdbc.update("update sys_oauth_provider set allow_login = '0', enabled = '1' where provider_code = 'wechat_miniapp'");
        rejected(login("js-code"), "OAuth 平台未启用");
        jdbc.update("update sys_oauth_provider set enabled = '0' where provider_code = 'wechat_miniapp'");
        jdbc.update("update sys_oauth_identity set status = '1'");
        rejected(login("js-code"), "身份绑定已停用");
        jdbc.update("update sys_oauth_identity set status = '0'");
        jdbc.update("update sys_user set status = '1' where user_id = 8401");
        rejected(login("js-code"), "您的账号：alice 已禁用");
        jdbc.update("update sys_user set status = '0', del_flag = '1' where user_id = 8401");
        rejected(login("js-code"), "不存在");
        rejected(login(with(Map.of(), "clientId", APP_CLIENT, "grantType", "miniapp", "code", "js-code")), "认证权限类型错误");
    }

    @Test
    void unknownVisitorsAreRegisteredOnlyWhenAllowed() {
        jdbc.update("delete from sys_oauth_identity");
        rejected(login("js-code"), "OAuth 自动注册未启用");
        properties.setAutoRegisterEnabled(true);
        jdbc.update("update sys_oauth_provider set allow_auto_register = '0' where provider_code = 'wechat_miniapp'");
        rejected(login("js-code"), "当前系统没有开启注册功能");
        config("sys.account.registerUser", true);
        config("sys.account.inviteRegister", true);
        ok(admin.delete("/system/config/refreshCache"));
        rejected(login("js-code"), "未受邀请用户无法登录");
        config("sys.account.inviteRegister", false);
        ok(admin.delete("/system/config/refreshCache"));
        ok(login("js-code"));
        ok(login("js-code"));
        assertThat(jdbc.queryForList("select * from sys_oauth_identity")).singleElement().satisfies(identity -> assertThat(identity)
            .containsEntry("provider_key", "wx-blackbox").containsEntry("open_id", OPENID).containsEntry("union_id", "union-1"));
        assertThat(count("select count(*) from sys_user where user_name like 'oauth_%' and length(email) <= 50")).isEqualTo(1);
    }

    @Test
    void unrecordedLoginsLeaveNoSession() {
        loginLeavesNoSessionWhenItCannotBeRecorded(() -> login("js-code"));
    }

    @Test
    void incompleteConfigurationStopsTheApplicationFromStarting() {
        var strategy = context.getBean(cc.infoq.system.service.impl.WechatMiniAppAuthStrategy.class);
        String appId = properties.getAppId();
        String secret = properties.getSecret();
        String endpoint = properties.getSessionEndpoint();
        for (Runnable missing : java.util.List.<Runnable>of(() -> properties.setAppId(""), () -> properties.setSecret(" "), () -> properties.setSessionEndpoint(null))) {
            missing.run();
            try {
                org.assertj.core.api.Assertions.assertThatThrownBy(strategy::afterPropertiesSet).hasMessageContaining("配置不完整");
            } finally {
                properties.setAppId(appId);
                properties.setSecret(secret);
                properties.setSessionEndpoint(endpoint);
            }
        }
        strategy.afterPropertiesSet();
    }

    @Test
    void emptyAnswersAndForeignGrantTypesAreRejected() {
        session("null");
        rejected(login("js-code"), "失效");
        var strategy = context.getBean(cc.infoq.system.service.impl.WechatMiniAppAuthStrategy.class);
        var client = context.getBean(cc.infoq.system.service.SysClientService.class).queryByClientId(CLIENT);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> strategy.loginForResult("{\"clientId\":\"" + CLIENT + "\",\"grantType\":\"password\",\"code\":\"x\"}", client)).hasMessage("认证权限类型错误");
    }

    @Test
    void explicitSuccessCodesAreAccepted() {
        session("{\"openid\":\"" + OPENID + "\",\"errcode\":0,\"errmsg\":\"ok\"}");
        ok(login("js-code"));
        session("{\"openid\":\"" + OPENID + "\",\"errcode\":40029}");
        rejected(login("js-code"), "失效");
    }
}
