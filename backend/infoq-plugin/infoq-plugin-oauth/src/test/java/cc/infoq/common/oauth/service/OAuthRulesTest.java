package cc.infoq.common.oauth.service;

import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.oauth.adapter.OAuthProviderAdapter;
import cc.infoq.common.oauth.adapter.OAuthProviderRegistry;
import cc.infoq.common.oauth.config.properties.OAuthProperties;
import cc.infoq.common.oauth.domain.OAuthCallbackRequest;
import cc.infoq.common.oauth.domain.OAuthIdentityProfile;
import cc.infoq.common.oauth.domain.OAuthLoginTicketPayload;
import cc.infoq.common.oauth.domain.OAuthPendingSession;
import cc.infoq.common.oauth.support.OAuthBrowserBinding;
import cc.infoq.common.oauth.support.OAuthPkceUtils;
import cc.infoq.common.oauth.support.OAuthRedirectValidator;
import cc.infoq.common.utils.SpringUtils;
import cn.hutool.crypto.SecureUtil;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.redisson.api.RBucket;
import org.redisson.api.RedissonClient;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.context.support.StaticMessageSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;

import java.net.URI;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 第三方登录流程规则：state 与票据只能在发起的浏览器里使用一次，失败原因只给出统一提示。 */
@Tag("dev")
class OAuthRulesTest {

    private final OAuthProperties properties = new OAuthProperties();
    private final OAuthProperties.Provider provider = new OAuthProperties.Provider();
    private final OAuthProviderAdapter adapter = mock(OAuthProviderAdapter.class);
    private final Map<String, Object> redis = new HashMap<>();
    private final RedissonClient client = mock(RedissonClient.class);
    private OAuthFlowService flow;
    private OAuthLoginTicketService tickets;

    @BeforeAll
    static void messages() {
        GenericApplicationContext context = new GenericApplicationContext();
        context.registerBean("messageSource", StaticMessageSource.class, StaticMessageSource::new);
        context.refresh();
        new SpringUtils().setApplicationContext(context);
    }

    @BeforeEach
    void setUp() {
        when(client.getBucket(anyString())).thenAnswer(call -> bucket(call.getArgument(0)));
        when(adapter.providerCode()).thenReturn("github");
        when(adapter.isConfigured(provider)).thenReturn(true);
        when(adapter.buildAuthorizationUri(any(), any())).thenReturn(URI.create("https://provider.example/authorize"));
        properties.setEnabled(true);
        properties.getProviders().put("github", provider);
        flow = new OAuthFlowService(properties, new OAuthProviderRegistry(List.of(adapter)), new OAuthRedisStateStore(client, properties));
        tickets = new OAuthLoginTicketService(client, properties);
    }

    @SuppressWarnings("unchecked")
    private RBucket<Object> bucket(String key) {
        RBucket<Object> bucket = mock(RBucket.class);
        when(bucket.getAndDelete()).thenAnswer(call -> redis.remove(key));
        org.mockito.Mockito.doAnswer(call -> redis.put(key, call.getArgument(0))).when(bucket).set(any(), any(java.time.Duration.class));
        return bucket;
    }

    private static void refused(String reason, org.junit.jupiter.api.function.Executable action) {
        assertEquals(reason, assertThrows(ServiceException.class, action).getMessage());
    }

    private static OAuthCallbackRequest answer(String code, String state) {
        OAuthCallbackRequest request = new OAuthCallbackRequest();
        request.setCode(code);
        request.setState(state);
        return request;
    }

    @Test
    @DisplayName("authorize: should require an enabled and configured provider")
    void authorizationNeedsConfiguration() {
        when(adapter.isConfigured(provider)).thenReturn(false);
        refused("auth.oauth.provider.not.configured", () -> flow.createAuthorization("github", "pc", "/", "browser"));
        assertFalse(flow.isProviderConfigured("github"));
        properties.getProviders().clear();
        refused("auth.oauth.provider.not.configured", () -> flow.createAuthorization("github", "pc", "/", "browser"));
        properties.setEnabled(null);
        refused("auth.oauth.disabled", () -> flow.createAuthorization("github", "pc", "/", "browser"));
        refused("auth.oauth.disabled", () -> flow.handleCallback("github", answer("code", "state"), "browser"));
        assertFalse(flow.isEnabled());
        assertTrue(redis.isEmpty());
    }

    @Test
    @DisplayName("authorize: PKCE should be used unless the provider cannot handle it")
    void pkceIsOptionalPerProvider() {
        String state = flow.createAuthorization("github", "pc", "/", "browser").getState();
        OAuthPendingSession pending = (OAuthPendingSession) redis.get("oauth:state:github:" + state);
        assertEquals(OAuthPkceUtils.codeChallenge(pending.getCodeVerifier()), pending.getCodeChallenge());
        provider.setPkceEnabled(false);
        OAuthPendingSession plain = (OAuthPendingSession) redis.get("oauth:state:github:" + flow.createAuthorization("github", "pc", "/", "browser").getState());
        assertNull(plain.getCodeVerifier());
        assertNotEquals(pending.getNonce(), plain.getNonce());
        // RFC 7636 附录 B 的标准示例
        assertEquals("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", OAuthPkceUtils.codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"));
    }

    @Test
    @DisplayName("callback: should accept the matching browser once and nothing else")
    void callbacksAreBoundToTheBrowser() {
        OAuthIdentityProfile profile = new OAuthIdentityProfile();
        when(adapter.fetchProfile(any(), any(), anyString())).thenReturn(profile);
        refused("auth.oauth.callback.invalid", () -> flow.handleCallback("github", null, "browser"));
        OAuthCallbackRequest denied = answer("code", "state");
        denied.setError("access_denied");
        refused("auth.oauth.denied", () -> flow.handleCallback("github", denied, "browser"));
        refused("auth.oauth.state.invalid", () -> flow.handleCallback("github", answer("code", " "), "browser"));

        String stolen = flow.createAuthorization("github", "pc", "/", "browser").getState();
        refused("auth.oauth.state.invalid", () -> flow.handleCallback("github", answer("code", stolen), "other browser"));
        refused("auth.oauth.state.invalid", () -> flow.handleCallback("github", answer("code", stolen), "browser"));
        String foreign = flow.createAuthorization("github", "pc", "/", "browser").getState();
        ((OAuthPendingSession) redis.get("oauth:state:github:" + foreign)).setProviderCode("linuxdo");
        refused("auth.oauth.state.invalid", () -> flow.handleCallback("github", answer("code", foreign), "browser"));
        String empty = flow.createAuthorization("github", "pc", "/", "browser").getState();
        refused("auth.oauth.callback.invalid", () -> flow.handleCallback("github", answer(" ", empty), "browser"));
        String removed = flow.createAuthorization("github", "pc", "/", "browser").getState();
        properties.getProviders().clear();
        refused("auth.oauth.provider.not.configured", () -> flow.handleCallback("github", answer("code", removed), "browser"));
        verify(adapter, never()).fetchProfile(any(), any(), anyString());

        properties.getProviders().put("github", provider);
        String valid = flow.createAuthorization("github", "pc", "/profile", "browser").getState();
        var result = flow.handleCallback("github", answer("code", valid), "browser");
        assertEquals(profile, result.getProfile());
        assertEquals("/profile", result.getRedirect());
        assertEquals("pc", result.getClientId());
    }

    @Test
    @DisplayName("ticket: should be usable once by the browser that earned it")
    void ticketsAreSingleUse() {
        OAuthLoginTicketPayload payload = new OAuthLoginTicketPayload();
        payload.setBrowserBinding("browser");
        String ticket = tickets.createTicket(payload, "bind:");
        assertTrue(ticket.startsWith("bind:"));
        assertEquals(payload, tickets.consumeTicket(ticket, "browser"));
        refused("auth.oauth.ticket.invalid", () -> tickets.consumeTicket(ticket, "browser"));
        refused("auth.oauth.ticket.invalid", () -> tickets.consumeTicket("", "browser"));
        String stolen = tickets.createTicket(payload, null);
        refused("auth.oauth.ticket.invalid", () -> tickets.consumeTicket(stolen, "other"));
        refused("auth.oauth.ticket.invalid", () -> tickets.consumeTicket(stolen, "browser"));
    }

    @Test
    @DisplayName("browser binding: should depend on the user agent and tolerate missing request data")
    void browserBindings() {
        RequestContextHolder.resetRequestAttributes();
        assertEquals("", OAuthBrowserBinding.resolve(null));
        MockHttpServletRequest request = new MockHttpServletRequest();
        String unknown = OAuthBrowserBinding.resolve(request);
        request.addHeader("User-Agent", "Firefox");
        assertNotEquals(unknown, OAuthBrowserBinding.resolve(request));
        assertEquals(64, SecureUtil.sha256("x").length());
        assertEquals(64, unknown.length());
    }

    @ParameterizedTest
    @ValueSource(strings = {"/x%C2%A0", "/x%EF%BB%BF", "/x%EF%BF%BD", "/x%00", "/x%20", "/./a", "/a/.", "/%2525252525252561"})
    @DisplayName("redirect: encoded blanks, control characters and endless encodings are refused")
    void disguisedRedirectsAreRefused(String redirect) {
        refused("auth.oauth.redirect.invalid", () -> OAuthRedirectValidator.requireSafeRelativeRedirect(redirect));
    }

    @ParameterizedTest
    @CsvSource({"/react?x/,/react?x/cb", "/react#x/,/react#x/cb", "/react,/react/cb", "/react/,/vue/cb", "/react/,/react/cb?x", "/react/,/react/cb#x"})
    @DisplayName("frontend mapping: every entry must be a plain directory with a page below it")
    void brokenMappingsAreRefused(String base, String target) {
        properties.getFrontendCallbackPaths().put(base, target);
        refused("OAuth frontend callback mapping is invalid", () -> properties.resolveFrontendCallbackPath("/react/index"));
    }

    @Test
    @DisplayName("frontend mapping: the most specific frontend should win")
    void mostSpecificFrontendWins() {
        assertEquals("/oauth/callback", properties.resolveFrontendCallbackPath("/anything"));
        properties.getFrontendCallbackPaths().put("/react/admin/", "/react/admin/cb");
        properties.getFrontendCallbackPaths().put("/react/", "/react/cb");
        assertEquals("/react/admin/cb", properties.resolveFrontendCallbackPath("/react/admin/users?q=1"));
        assertEquals("/react/admin/cb", properties.resolveFrontendCallbackPath("/react/admin"));
        assertEquals("/react/cb", properties.resolveFrontendCallbackPath("/react/administrator"));
        refused("OAuth redirect has no configured frontend callback", () -> properties.resolveFrontendCallbackPath("/vue/index"));
        properties.getFrontendCallbackPaths().put("/", "/cb");
        assertEquals("/cb", properties.resolveFrontendCallbackPath("/vue/index"));
    }
}
