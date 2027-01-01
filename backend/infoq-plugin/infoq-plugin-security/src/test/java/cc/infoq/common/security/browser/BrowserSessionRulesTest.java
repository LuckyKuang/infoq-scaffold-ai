package cc.infoq.common.security.browser;

import cc.infoq.common.domain.model.LoginUser;
import cc.infoq.common.security.auth.SecurityTokenAuthentication;
import cc.infoq.common.security.auth.SecurityTokenIssueRequest;
import cc.infoq.common.security.auth.SecurityTokenProperties;
import cc.infoq.common.security.auth.SecurityTokenService;
import cc.infoq.common.security.auth.SecurityTokenSession;
import cc.infoq.common.security.auth.SecurityTokenStore;
import jakarta.servlet.FilterChain;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.redisson.client.RedisException;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.web.csrf.DefaultCsrfToken;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 浏览器恢复会话规则，依据 docs/specs/auth/spec.md「浏览器恢复资源严格隔离」。 */
@Tag("dev")
class BrowserSessionRulesTest {

    private final Map<String, SecurityTokenSession> tokens = new HashMap<>();
    private final Map<String, BrowserSessionStore.Binding> bindings = new HashMap<>();
    private final BrowserSessionProperties properties = new BrowserSessionProperties();
    private final BrowserSessionStore store = new BrowserSessionStore() {
        @Override
        public Binding find(String handle) {
            return bindings.get(handle);
        }

        @Override
        public void save(String handle, Binding value, Duration ttl) {
            bindings.put(handle, value);
        }

        @Override
        public void delete(String handle) {
            bindings.remove(handle);
        }
    };
    private final SecurityTokenStore tokenStore = new SecurityTokenStore() {
        @Override
        public void save(String accessToken, SecurityTokenSession session) {
            tokens.put(session.getTokenDigest(), session);
        }

        @Override
        public Optional<SecurityTokenSession> findByDigest(String digest) {
            return Optional.ofNullable(tokens.get(digest));
        }

        @Override
        public boolean revoke(String token, String digest) {
            return tokens.remove(digest) != null;
        }
    };
    private final SecurityTokenService tokenService;
    private final BrowserSessionService service;

    BrowserSessionRulesTest() {
        SecurityTokenProperties tokenProperties = new SecurityTokenProperties();
        tokenProperties.setSecret("isolated-browser-session-unit-test-secret");
        tokenService = new SecurityTokenService(tokenProperties, tokenStore);
        service = new BrowserSessionService(properties, store, tokenStore, tokenService);
        properties.afterPropertiesSet();
    }

    private SecurityTokenAuthentication issue() {
        LoginUser user = new LoginUser();
        user.setUserId(1L);
        user.setUserType("sys_user");
        var issued = tokenService.issue(new SecurityTokenIssueRequest(user, "pc", "pc", 3600L, -1L, null));
        return tokenService.authenticate(issued.accessToken(), "pc");
    }

    private static String refused(org.junit.jupiter.api.function.Executable action) {
        BrowserSessionException exception = assertThrows(BrowserSessionException.class, action);
        assertEquals(401, exception.status());
        return exception.getMessage();
    }

    @Test
    @DisplayName("bind: should refuse foreign clients and sessions that are about to end")
    void bindingNeedsALiveSessionOfTheSameClient() {
        var login = issue();
        assertTrue(refused(() -> service.bind(login, "app", "react", null)).contains("client_mismatch"));
        login.session().setExpireTime(System.currentTimeMillis() + 500);
        assertTrue(refused(() -> service.bind(login, "pc", "react", null)).contains("expired"));
        login.session().setExpireTime(null);
        assertEquals(properties.getTtlSeconds(), service.bind(login, "pc", "react", null).maxAge());
        assertEquals(1, bindings.size());
    }

    @Test
    @DisplayName("bind: should replace only the previous binding of the same application and client")
    void rebindingReplacesOnlyItsOwnPredecessor() {
        var login = issue();
        var first = service.bind(login, "pc", "react", null);
        var second = service.bind(login, "pc", "react", first.handle());
        assertFalse(bindings.containsKey(first.handle()));
        assertTrue(tokens.containsKey(login.tokenDigest()), "同一令牌重新绑定不能撤销自己");
        service.bind(issue(), "pc", "vue", second.handle());
        assertTrue(bindings.containsKey(second.handle()));
        bindings.get(second.handle()).setClientId("app");
        service.bind(issue(), "pc", "react", second.handle());
        assertTrue(bindings.containsKey(second.handle()));
        service.bind(issue(), "pc", "react", "A".repeat(43));
        assertTrue(tokens.containsKey(login.tokenDigest()));
    }

    @Test
    @DisplayName("restore: should refuse unknown, inconsistent and finished bindings and forget them")
    void restoringChecksTheWholeChain() {
        for (String handle : new String[]{null, "", "A".repeat(42), "A".repeat(44), "A".repeat(42) + "+"}) {
            assertTrue(refused(() -> service.restore(handle, "pc", "react")).contains("missing_or_invalid_cookie"));
        }
        assertTrue(refused(() -> service.restore("A".repeat(43), "pc", "react")).contains("missing_or_expired"));

        var login = issue();
        var other = issue();
        var created = service.bind(login, "pc", "react", null);
        login.session().setAccessToken(other.accessToken());
        assertTrue(refused(() -> service.restore(created.handle(), "pc", "react")).contains("inconsistent_session"));
        assertFalse(bindings.containsKey(created.handle()));

        var next = service.bind(other, "pc", "react", null);
        long end = bindings.get(next.handle()).getExpiresAt();
        var lastMoment = new BrowserSessionService(properties, store, tokenStore, tokenService, Clock.fixed(Instant.ofEpochMilli(end - 999), ZoneOffset.UTC));
        assertTrue(refused(() -> lastMoment.restore(next.handle(), "pc", "react")).contains("expired"));
        assertFalse(bindings.containsKey(next.handle()));

        var third = service.bind(other, "pc", "react", null);
        other.session().setExpireTime(null);
        assertTrue(service.restore(third.handle(), "pc", "react").remainingSeconds() > 0);
    }

    @Test
    @DisplayName("delete: should stay inside its application and survive sessions that already ended")
    void deletingIsScoped() {
        var login = issue();
        var created = service.bind(login, "pc", "react", null);
        assertTrue(refused(() -> service.delete(created.handle(), "pc", "vue")).contains("scope_mismatch"));
        assertTrue(bindings.containsKey(created.handle()));
        assertTrue(refused(() -> service.delete(created.handle(), "app", "react")).contains("client_mismatch"));
        assertFalse(bindings.containsKey(created.handle()));
        assertTrue(tokens.containsKey(login.tokenDigest()));
        var again = service.bind(login, "pc", "react", null);
        tokens.clear();
        assertTrue(service.delete(again.handle(), "pc", "react").isEmpty());
        assertTrue(bindings.isEmpty());
    }

    private static MockHttpServletRequest request(String method, String path) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.setServletPath(path);
        request.addHeader("X-InfoQ-Browser-Session", "react");
        request.addHeader("clientid", "pc");
        return request;
    }

    private MockHttpServletResponse guard(MockHttpServletRequest request, FilterChain chain) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        new BrowserSessionGuardFilter(properties, new BrowserSessionCookies(properties), new ObjectMapper()).doFilter(request, response, chain);
        return response;
    }

    @ParameterizedTest
    @CsvSource(nullValues = "-", value = {
        "http://localhost, -, GET, 200", "http://LOCALHOST:80/, -, GET, 200", "http://localhost:81, -, GET, 403", "::not a uri, -, GET, 403", "null, -, GET, 403",
        "http://localhost, cross-site, GET, 403", "-, same-origin, GET, 200", "-, same-site, GET, 403", "-, -, GET, 403", "-, same-origin, HEAD, 403"
    })
    @DisplayName("guard: only configured origins, or same-origin CSRF reads without an Origin header, may pass")
    void originsAreExact(String origin, String site, String method, int status) throws Exception {
        MockHttpServletRequest request = request(method, "/auth/browser-session/csrf");
        if (origin != null) {
            request.addHeader("Origin", origin);
        }
        if (site != null) {
            request.addHeader("Sec-Fetch-Site", site);
        }
        MockHttpServletResponse response = guard(request, (req, res) -> { });
        assertEquals(status, response.getStatus());
        assertEquals("no-store", response.getHeader("Cache-Control"));
    }

    @Test
    @DisplayName("guard: should report outages, and sign the browser out locally when deleting")
    void outagesAreReported() throws Exception {
        FilterChain outage = (req, res) -> {
            throw new RedisException("redis://secret-host down");
        };
        for (String method : List.of("DELETE", "POST")) {
            MockHttpServletRequest request = request(method, "/auth/browser-session");
            request.addHeader("Origin", "http://localhost");
            MockHttpServletResponse response = guard(request, outage);
            assertEquals(503, response.getStatus());
            assertFalse(response.getContentAsString().contains("secret-host"));
            assertEquals("DELETE".equals(method), response.getHeader("Set-Cookie") != null);
        }
        MockHttpServletRequest notCsrf = request("GET", "/auth/browser-session");
        notCsrf.addHeader("Sec-Fetch-Site", "same-origin");
        assertEquals(403, guard(notCsrf, outage).getStatus(), "只有读取 CSRF 令牌可以省略来源");
        MockHttpServletRequest missingScope = new MockHttpServletRequest("GET", "/auth/browser-session/csrf");
        missingScope.setServletPath("/auth/browser-session/csrf");
        assertEquals(403, guard(missingScope, outage).getStatus());
        MockHttpServletRequest elsewhere = new MockHttpServletRequest("GET", "/auth/login");
        elsewhere.setServletPath("/auth/login");
        assertNull(guard(elsewhere, (req, res) -> { }).getHeader("Cache-Control"));
        for (String client : new String[]{null, "-x", "a b", "a".repeat(129)}) {
            MockHttpServletRequest request = new MockHttpServletRequest("DELETE", "/auth/browser-session");
            request.setServletPath("/auth/browser-session");
            request.addHeader("X-InfoQ-Browser-Session", "vue");
            request.addHeader("Origin", "http://127.0.0.1");
            if (client != null) {
                request.addHeader("clientid", client);
            }
            assertEquals(400, guard(request, outage).getStatus(), client);
        }
    }

    @Test
    @DisplayName("cookies: duplicates are never trusted and CSRF tokens belong to one application")
    void cookiesAreUnambiguous() {
        BrowserSessionCookies cookies = new BrowserSessionCookies(properties);
        MockHttpServletRequest request = request("DELETE", "/auth/browser-session");
        assertNull(cookies.read(request, "react", "pc"));
        String name = cookies.name("react", "pc");
        request.setCookies(new Cookie("other", "x"), new Cookie(name, "a"));
        assertEquals("a", cookies.read(request, "react", "pc"));
        request.setCookies(new Cookie(name, "a"), new Cookie(name, "a"));
        assertFalse(BrowserSessionService.validHandle(cookies.read(request, "react", "pc")));

        properties.setSecure(true);
        assertTrue(cookies.name("vue", "pc").startsWith("__Secure-"));
        BrowserSessionCsrfRepository csrf = new BrowserSessionCsrfRepository(properties);
        MockHttpServletResponse response = new MockHttpServletResponse();
        csrf.saveToken(csrf.generateToken(request), request, response);
        assertTrue(response.getHeader("Set-Cookie").startsWith("__Secure-InfoQ-CSRF-react="));
        assertTrue(response.getHeader("Set-Cookie").contains("Secure"));
        MockHttpServletResponse removal = new MockHttpServletResponse();
        csrf.saveToken(null, request, removal);
        assertTrue(removal.getHeader("Set-Cookie").contains("Max-Age=0"));
        assertNull(csrf.loadToken(request));
        MockHttpServletRequest foreign = new MockHttpServletRequest();
        foreign.addHeader("X-InfoQ-Browser-Session", "angular");
        assertThrows(IllegalArgumentException.class, () -> csrf.saveToken(new DefaultCsrfToken("h", "p", "t"), foreign, response));
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "https://a.example?x=1", "https://a.example#x", "https://user@a.example", "https://a.example/app", "ftp://a.example", "a.example",
        "mailto:a@example.com", "https://a_b", "https://a.example:0", "https://a.example:65536"
    })
    @DisplayName("production: the public address must be one plain HTTPS root origin")
    void publicAddressMustBeAnOrigin(String address) {
        BrowserSessionProperties production = production(address);
        assertThrows(IllegalArgumentException.class, production::afterPropertiesSet);
    }

    @Test
    @DisplayName("production/development: should normalise origins and refuse mixed settings")
    void deploymentModes() {
        for (String address : List.of("https://a.example", "HTTPS://A.EXAMPLE:443/")) {
            BrowserSessionProperties production = production(address);
            production.afterPropertiesSet();
            assertEquals(Set.of("https://a.example"), production.getAllowedOrigins());
        }
        BrowserSessionProperties port = production("https://a.example:8443");
        port.setOrigins(null);
        port.afterPropertiesSet();
        assertEquals(Set.of("https://a.example:8443"), port.getAllowedOrigins());
        for (String empty : new String[]{null, " "}) {
            assertThrows(IllegalArgumentException.class, production(empty)::afterPropertiesSet);
        }
        BrowserSessionProperties wrongPath = production("https://a.example");
        wrongPath.setCookiePath("/dev-api/auth/browser-session");
        assertThrows(IllegalArgumentException.class, wrongPath::afterPropertiesSet);
        BrowserSessionProperties unknown = new BrowserSessionProperties();
        unknown.setDeploymentMode("staging");
        assertThrows(IllegalArgumentException.class, unknown::afterPropertiesSet);

        BrowserSessionProperties development = new BrowserSessionProperties();
        development.setOrigins(null);
        assertThrows(IllegalArgumentException.class, development::afterPropertiesSet);
        development.setPublicBaseUrl("http://127.0.0.1:8080/");
        development.afterPropertiesSet();
        assertEquals(Set.of("http://127.0.0.1:8080"), development.getAllowedOrigins());
        for (String origin : List.of("http://u@localhost", "http://localhost?x", "http://localhost#x", "http://localhost:0", "http://localhost:65536", "localhost")) {
            assertThrows(IllegalArgumentException.class, () -> BrowserSessionProperties.normalizeOrigin(origin), origin);
        }
        assertEquals("http://localhost:443", BrowserSessionProperties.normalizeOrigin("http://localhost:443"));
        for (List<String> origins : List.of(java.util.Arrays.asList((String) null), List.of(" "), List.of("https://localhost"), List.of("http://localhost/app"))) {
            development.setOrigins(origins);
            assertThrows(IllegalArgumentException.class, development::afterPropertiesSet, origins.toString());
        }
    }

    private static BrowserSessionProperties production(String address) {
        BrowserSessionProperties production = new BrowserSessionProperties();
        production.setDeploymentMode("production");
        production.setPublicBaseUrl(address);
        production.setOrigins(List.of());
        production.setSecure(true);
        production.setCookiePath("/prod-api/auth/browser-session");
        return production;
    }
}
