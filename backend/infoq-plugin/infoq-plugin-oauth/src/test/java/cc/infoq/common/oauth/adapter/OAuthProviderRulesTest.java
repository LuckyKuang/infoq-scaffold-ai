package cc.infoq.common.oauth.adapter;

import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.oauth.config.properties.OAuthProperties;
import cc.infoq.common.oauth.domain.OAuthIdentityProfile;
import cc.infoq.common.oauth.domain.OAuthPendingSession;
import cc.infoq.common.utils.SpringUtils;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.context.support.StaticMessageSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.net.ServerSocket;
import java.time.Duration;
import java.util.List;
import java.util.function.Consumer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/** 第三方平台的异常应答：任何一步不可信都不能得到身份，也不能长时间占用请求线程。 */
@Tag("dev")
class OAuthProviderRulesTest {

    private final OAuthProperties.Provider provider = new OAuthProperties.Provider();
    private final OAuthPendingSession pending = new OAuthPendingSession();
    private MockRestServiceServer server;
    private GitHubOAuthProviderAdapter github;

    @BeforeAll
    static void messages() {
        GenericApplicationContext context = new GenericApplicationContext();
        context.registerBean("messageSource", StaticMessageSource.class, StaticMessageSource::new);
        context.refresh();
        new SpringUtils().setApplicationContext(context);
    }

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        github = new GitHubOAuthProviderAdapter(builder.build());
        provider.setClientId("id");
        provider.setClientSecret("secret");
        provider.setRedirectUri("https://app.example/callback");
        pending.setState("state");
    }

    private void answers(String... bodies) {
        for (String body : bodies) {
            server.expect(request -> { }).andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
        }
    }

    private void refused(String reason) {
        assertEquals(reason, assertThrows(ServiceException.class, () -> github.fetchProfile(provider, pending, "code")).getMessage());
    }

    @ParameterizedTest
    @ValueSource(strings = {"null", "{}", "{\"access_token\":\" \"}", "{\"error\":\"bad_verification_code\"}", "{\"access_token\":null}"})
    @DisplayName("token: answers without an access token are failures")
    void tokensAreRequired(String body) {
        answers(body);
        refused("auth.oauth.token.exchange.failed");
    }

    @Test
    @DisplayName("profile: missing profiles, subjects and email lists are failures")
    void profilesAreRequired() {
        answers("{\"access_token\":\"t\"}", "null");
        refused("auth.oauth.userinfo.failed");
        server.reset();
        answers("{\"access_token\":\"t\"}", "{\"id\":1}", "null");
        refused("auth.oauth.userinfo.failed");
        server.reset();
        answers("{\"access_token\":\"t\"}", "{\"login\":\"octo\"}", "[]");
        refused("auth.oauth.subject.missing");
    }

    @Test
    @DisplayName("http errors: should never expose what the provider answered")
    void httpErrorsAreSanitised() {
        server.expect(request -> { }).andRespond(withStatus(HttpStatus.UNAUTHORIZED).body("internal detail"));
        refused("auth.oauth.token.exchange.failed");
        server.reset();
        answers("{\"access_token\":\"t\"}");
        server.expect(request -> { }).andRespond(withStatus(HttpStatus.BAD_GATEWAY));
        refused("auth.oauth.userinfo.failed");
        server.reset();
        answers("{\"access_token\":\"t\"}", "{\"id\":1}");
        server.expect(request -> { }).andRespond(withSuccess("<html>", MediaType.TEXT_HTML));
        refused("auth.oauth.userinfo.failed");
    }

    @Test
    @DisplayName("email: only the verified primary address may be trusted, wherever the API lives")
    void onlyVerifiedPrimaryEmails() {
        provider.setUserInfoUri("https://git.example/api/v3/user");
        answers("{\"access_token\":\"t\"}", "{\"id\":1}");
        server.expect(requestTo("https://git.example/api/v3/user/emails")).andRespond(withSuccess(
            "[{},{\"email\":\" \",\"primary\":true,\"verified\":true},{\"email\":\"a@x\",\"primary\":true},{\"email\":\"b@x\",\"verified\":true},{\"email\":\"c@x\",\"primary\":\"true\",\"verified\":\"true\"}]",
            MediaType.APPLICATION_JSON));
        OAuthIdentityProfile profile = github.fetchProfile(provider, pending, "code");
        assertEquals("c@x", profile.getEmail());
        server.reset();
        provider.setUserInfoUri("https://git.example/me");
        answers("{\"access_token\":\"t\"}", "{\"id\":1}");
        server.expect(requestTo("https://api.github.com/user/emails")).andRespond(withSuccess("[]", MediaType.APPLICATION_JSON));
        assertNull(github.fetchProfile(provider, pending, "code").getEmail());
        server.verify();
    }

    @Test
    @DisplayName("pkce: the verifier is only sent when it was used")
    void verifierIsSentOnlyWithPkce() {
        for (boolean enabled : new boolean[]{true, false}) {
            server.reset();
            provider.setPkceEnabled(enabled);
            pending.setCodeVerifier("verifier");
            server.expect(content().string(enabled ? org.hamcrest.Matchers.containsString("code_verifier=verifier") : org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("code_verifier"))))
                .andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));
            refused("auth.oauth.token.exchange.failed");
            server.verify();
        }
    }

    @Test
    @DisplayName("authorize: optional parameters are left out instead of being sent empty")
    void authorizationParameters() {
        pending.setCodeChallenge("challenge");
        assertTrue(github.buildAuthorizationUri(provider, pending).getQuery().contains("code_challenge_method=S256"));
        provider.setPkceEnabled(false);
        for (List<String> scopes : java.util.Arrays.asList(null, List.<String>of())) {
            provider.setScopes(scopes);
            assertEquals("client_id=id&redirect_uri=https://app.example/callback&response_type=code&state=state", github.buildAuthorizationUri(provider, pending).getQuery());
        }
        provider.setPkceEnabled(true);
        pending.setCodeChallenge(null);
        assertFalse(github.buildAuthorizationUri(provider, pending).getQuery().contains("code_challenge"));
    }

    @Test
    @DisplayName("configuration: every client setting is mandatory")
    void clientSettingsAreMandatory() {
        assertTrue(github.isConfigured(provider));
        assertFalse(github.isConfigured(null));
        for (Consumer<OAuthProperties.Provider> removal : List.<Consumer<OAuthProperties.Provider>>of(
            item -> item.setClientId(" "), item -> item.setClientSecret(null), item -> item.setRedirectUri(""))) {
            setUp();
            removal.accept(provider);
            assertFalse(github.isConfigured(provider));
            assertEquals("auth.oauth.provider.not.configured", assertThrows(ServiceException.class, () -> github.buildAuthorizationUri(provider, pending)).getMessage());
        }
    }

    @ParameterizedTest
    @CsvSource({"'',https://t,https://u", "https://a,'',https://u", "https://a,https://t,''"})
    @DisplayName("configuration: providers without built-in addresses need all three")
    void addressesAreMandatory(String authorize, String token, String user) {
        AbstractOAuthProviderAdapter custom = new AbstractOAuthProviderAdapter(RestClient.create()) {
            @Override
            public String providerCode() {
                return "custom";
            }

            @Override
            public OAuthIdentityProfile fetchProfile(OAuthProperties.Provider item, OAuthPendingSession session, String code) {
                return null;
            }

            @Override
            protected String defaultAuthorizeUri() {
                return authorize;
            }

            @Override
            protected String defaultTokenUri() {
                return token;
            }

            @Override
            protected String defaultUserInfoUri() {
                return user;
            }
        };
        assertFalse(custom.isConfigured(provider));
    }

    @Test
    @Timeout(10)
    @DisplayName("timeouts: a provider that never answers should fail quickly")
    void silentProvidersTimeOut() throws Exception {
        try (ServerSocket silent = new ServerSocket(0)) {
            github = new GitHubOAuthProviderAdapter(AbstractOAuthProviderAdapter.restClient(Duration.ofSeconds(1), Duration.ofMillis(200)));
            provider.setTokenUri("http://localhost:" + silent.getLocalPort() + "/token");
            refused("auth.oauth.token.exchange.failed");
        }
    }
}
