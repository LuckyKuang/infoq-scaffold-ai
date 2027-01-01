package cc.infoq.common.security.auth;

import cc.infoq.common.domain.dto.RoleDTO;
import cc.infoq.common.domain.model.LoginUser;
import cc.infoq.common.exception.SecurityDependencyException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.Mockito;
import org.springframework.mock.web.MockHttpServletRequest;
import tools.jackson.databind.ObjectMapper;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Consumer;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 令牌规则：签名、算法、声明、会话一致性以及绝对/空闲过期的边界。 */
@Tag("dev")
class SecurityTokenRulesTest {

    private static final String SECRET = "isolated-token-rules-unit-test-secret";
    private static final Instant NOW = Instant.parse("2026-05-26T00:00:00Z");
    private static final Base64.Encoder URL = Base64.getUrlEncoder().withoutPadding();

    /** 只替换 Redis：会话保存在内存里，令牌规则全部真实执行。 */
    private static final class MemoryStore extends SecurityTokenStore {
        private final Map<String, SecurityTokenSession> sessions = new HashMap<>();
        private Duration touched;

        @Override
        public void save(String accessToken, SecurityTokenSession session) {
            sessions.put(session.getTokenDigest(), session);
        }

        @Override
        public Optional<SecurityTokenSession> findByDigest(String digest) {
            return Optional.ofNullable(sessions.get(digest));
        }

        @Override
        public void touch(SecurityTokenSession session, Duration activeTimeout) {
            touched = activeTimeout;
        }

        @Override
        public boolean revoke(String accessToken, String digest) {
            return sessions.remove(digest) != null;
        }
    }

    private final MemoryStore store = new MemoryStore();
    private final SecurityTokenProperties properties = new SecurityTokenProperties();
    private SecurityTokenService service;

    @BeforeEach
    void setUp() {
        properties.setSecret(SECRET);
        properties.setAllowedClockSkew(Duration.ofSeconds(30));
        service = at(NOW);
    }

    private SecurityTokenService at(Instant instant) {
        return new SecurityTokenService(properties, store, new ObjectMapper(), Clock.fixed(instant, ZoneOffset.UTC));
    }

    private static LoginUser user() {
        LoginUser user = new LoginUser();
        user.setUserId(20L);
        user.setUserType("sys_user");
        user.setUsername("alice");
        return user;
    }

    private String issue(Long timeout, Long activeTimeout) {
        return service.issue(new SecurityTokenIssueRequest(user(), "pc", "pc", timeout, activeTimeout, null)).accessToken();
    }

    private static String reason(org.junit.jupiter.api.function.Executable action) {
        return assertThrows(SecurityAuthenticationException.class, action).getMessage();
    }

    private static String signed(String header, String payload) throws Exception {
        String input = URL.encodeToString(header.getBytes(StandardCharsets.UTF_8)) + "." + URL.encodeToString(payload.getBytes(StandardCharsets.UTF_8));
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return input + "." + URL.encodeToString(mac.doFinal(input.getBytes(StandardCharsets.US_ASCII)));
    }

    @Test
    @DisplayName("issue: should require a user and a client, and fall back to the configured lifetimes")
    void issuingNeedsAnIdentity() {
        assertEquals("loginUser is required", reason(() -> service.issue(new SecurityTokenIssueRequest(null, "pc", "pc", 1L, 1L, null))));
        assertEquals("clientId is required", reason(() -> service.issue(new SecurityTokenIssueRequest(user(), " ", "pc", 1L, 1L, null))));
        properties.setTtl(Duration.ofMinutes(30));
        properties.setActiveTimeout(Duration.ofMinutes(5));
        LoginUser user = user();
        user.setDeviceType("app");
        SecurityTokenClaims claims = service.parse(service.issue(new SecurityTokenIssueRequest(user, "pc", " ", null, null, null)).accessToken());
        assertEquals(NOW.plusSeconds(1800), claims.expiresAt());
        assertEquals(NOW.plusSeconds(300), claims.activeExpiresAt());
        assertEquals("app", claims.deviceType());
    }

    @ParameterizedTest
    @CsvSource({"3600,0,true", "3600,3600,true", "3600,3601,false", "1,1,true", "1,2,false"})
    @DisplayName("authenticate: should accept the token through its last second and end the session afterwards")
    void absoluteExpiry(long timeout, long elapsed, boolean accepted) {
        String token = issue(timeout, -1L);
        SecurityTokenService later = at(NOW.plusSeconds(elapsed));
        if (accepted) {
            assertEquals("alice", later.authenticate(token, "pc").loginUser().getUsername());
            return;
        }
        assertEquals("token is expired", reason(() -> later.authenticate(token, "pc")));
        assertEquals("token session is missing or revoked", reason(() -> service.authenticate(token, "pc")));
    }

    @ParameterizedTest
    @CsvSource({"300,true", "301,false"})
    @DisplayName("authenticate: should end idle sessions, otherwise renew the idle window only")
    void idleExpiry(long elapsed, boolean accepted) {
        String token = issue(3600L, 300L);
        SecurityTokenService later = at(NOW.plusSeconds(elapsed));
        if (accepted) {
            later.authenticate(token, "pc");
            assertEquals(Duration.ofSeconds(300), store.touched);
            return;
        }
        assertEquals("token active timeout is expired", reason(() -> later.authenticate(token, "pc")));
        assertTrue(store.sessions.isEmpty());
        assertNull(store.touched);
    }

    @Test
    @DisplayName("authenticate: never expiring and partially recorded sessions are not renewed")
    void sessionsWithoutIdleTimeout() {
        String token = issue(-1L, -1L);
        SecurityTokenSession session = store.sessions.values().iterator().next();
        assertEquals(-1L, session.getExpireTime());
        at(NOW.plus(Duration.ofDays(3650))).authenticate(token, "pc");
        session.setActiveExpireTime(null);
        session.setExpireTime(null);
        service.authenticate(token, "pc");
        session.setActiveExpireTime(NOW.toEpochMilli() + 1);
        session.setLastAccessTime(null);
        service.authenticate(token, "pc");
        assertNull(store.touched);
        assertFalse(session.isExpired(Long.MAX_VALUE));
    }

    @Test
    @DisplayName("authenticate: should reject sessions that do not belong to the presented token")
    void sessionsMustMatchTheToken() {
        Map<String, Consumer<SecurityTokenSession>> tampering = Map.of(
            "token digest does not match session", session -> session.setTokenDigest("other"),
            "JWT id does not match session", session -> session.setJwtId("other"),
            "token clientId does not match session", session -> session.setClientId("other"));
        tampering.forEach((message, change) -> {
            String token = issue(3600L, -1L);
            change.accept(store.sessions.get(service.digest(token)));
            assertEquals(message, reason(() -> service.authenticate(token, "pc")));
        });
        for (Consumer<SecurityTokenSession> change : List.<Consumer<SecurityTokenSession>>of(
            session -> session.setLoginId("sys_user:21"), session -> session.setUserType("app_user"), session -> session.setUserId(21L))) {
            String token = issue(3600L, -1L);
            change.accept(store.sessions.get(service.digest(token)));
            assertEquals("token identity does not match session", reason(() -> service.authenticate(token, "pc")));
        }
        String token = issue(3600L, -1L);
        assertEquals("request clientId does not match token session", reason(() -> service.authenticate(token, "app")));
        assertEquals("request clientId is required", reason(() -> service.authenticate(token, "")));
        assertEquals("access token is required", reason(() -> service.authenticate(" ", "pc")));
        assertDoesNotThrow(() -> service.authenticate(" " + token + " ", " pc "));
        assertTrue(service.revoke(token));
        assertFalse(service.revoke(token));
        assertEquals("token session is missing or revoked", reason(() -> service.authenticate(token, "pc")));
    }

    @Test
    @DisplayName("parse: should reject forged, downgraded and malformed tokens")
    void forgedTokensAreRejected() throws Exception {
        String token = issue(3600L, -1L);
        String[] parts = token.split("\\.");
        String payload = new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
        for (String malformed : List.of("x", "a.b", "a.b.c.d", token + ".x")) {
            assertEquals("JWT format is invalid", reason(() -> service.parse(malformed)), malformed);
        }
        String forged = URL.encodeToString(payload.replace("20", "1").getBytes(StandardCharsets.UTF_8));
        assertEquals("JWT signature is invalid", reason(() -> service.parse(parts[0] + "." + forged + "." + parts[2])));
        assertEquals("JWT signature is invalid", reason(() -> service.parse(parts[0] + "." + parts[1] + ".AAAA")));
        assertEquals("JWT algorithm is unsupported", reason(() -> service.parse(signed("{\"alg\":\"none\"}", payload))));
        assertEquals("JWT algorithm is unsupported", reason(() -> service.parse(signed("{}", payload))));
        assertEquals("JWT JSON parsing failed", reason(() -> service.parse(signed("not json", payload))));
        assertEquals("JWT JSON parsing failed", reason(() -> service.parse(signed("{\"alg\":\"HS256\"}", "[1]"))));
        assertEquals(20L, service.parse(signed("{\"alg\":\"HS256\"}", payload)).userId());
        assertEquals(20L, service.parse(signed("{\"alg\":\"HS256\"}", payload.replace("20,", "\"20\","))).userId());

        SecurityTokenProperties other = new SecurityTokenProperties();
        other.setSecret("another-deployment-secret-for-unit-test");
        assertEquals("JWT signature is invalid", reason(() -> new SecurityTokenService(other, store).parse(token)));
    }

    @ParameterizedTest
    @CsvSource({"3630,true", "3631,false"})
    @DisplayName("parse: should tolerate exactly the configured clock skew")
    void clockSkew(long elapsed, boolean accepted) {
        String token = issue(3600L, -1L);
        SecurityTokenService later = at(NOW.plusSeconds(elapsed));
        if (accepted) {
            assertNotNull(later.parse(token));
        } else {
            assertEquals("JWT is expired", reason(() -> later.parse(token)));
        }
    }

    @Test
    @DisplayName("issue: should report tokens that cannot be created")
    void unserialisableTokensAreReported() {
        ObjectMapper broken = Mockito.mock(ObjectMapper.class);
        Mockito.when(broken.writeValueAsString(Mockito.any())).thenThrow(Mockito.mock(tools.jackson.core.JacksonException.class));
        SecurityTokenService failing = new SecurityTokenService(properties, store, broken, Clock.systemUTC());
        assertEquals("JWT JSON serialization failed", reason(() -> failing.issue(new SecurityTokenIssueRequest(user(), "pc", "pc", 1L, 1L, null))));
        assertTrue(store.sessions.isEmpty());
    }

    @Test
    @DisplayName("digest: should be the SHA-256 of the token and never reveal it")
    void digests() {
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", service.digest("abc"));
        assertEquals("ba7816bf8f01", service.shortDigest("abc"));
        assertEquals("access token is required", reason(() -> service.digest(null)));
        RoleDTO complete = new RoleDTO();
        complete.setRoleId(6L);
        LoginUser user = user();
        assertEquals(Set.of(), store.extractRoleIds(null));
        assertEquals(Set.of(), store.extractRoleIds(user));
        user.setRoles(Arrays.asList(null, new RoleDTO(), complete));
        assertEquals(Set.of(6L), store.extractRoleIds(user));
    }

    @ParameterizedTest
    @ValueSource(strings = {"jti", "sub", "userId", "userType", "clientid", "iat", "exp"})
    @DisplayName("claims: every identifying claim is mandatory")
    void claimsAreMandatory(String claim) {
        SecurityTokenClaims claims = service.parse(issue(3600L, 300L));
        Map<String, Object> payload = claims.toJwtPayload("issuer");
        assertEquals(claims, SecurityTokenClaims.fromJwtPayload(payload));
        assertTrue(payload.containsKey(claim), payload.keySet().toString());
        payload.remove(claim);
        assertTrue(reason(() -> SecurityTokenClaims.fromJwtPayload(payload)).endsWith("is required"));
    }

    @Test
    @DisplayName("resolve: should honour the configured prefix exactly")
    void tokenPrefixes() {
        SecurityTokenResolver resolver = new SecurityTokenResolver(properties);
        for (String header : List.of("Bearer", "Basic abc", "Bearer\u2003\u2003")) {
            MockHttpServletRequest request = new MockHttpServletRequest();
            request.addHeader("Authorization", header);
            assertThrows(SecurityAuthenticationException.class, () -> resolver.resolve(request), header);
        }
        MockHttpServletRequest request = new MockHttpServletRequest();
        assertTrue(resolver.resolve(request).isEmpty());
        assertTrue(resolver.resolveClientId(request).isEmpty());
        request.addHeader("Authorization", "  bEARER   abc  ");
        request.addParameter("clientid", " pc ");
        assertEquals("abc", resolver.resolve(request).orElseThrow().token());
        assertEquals(new SecurityResolvedClientId("pc", SecurityTokenSource.QUERY), resolver.resolveClientId(request).orElseThrow());
        properties.setTokenPrefix("");
        assertEquals("bEARER   abc", resolver.resolve(request).orElseThrow().token());
    }

    @Test
    @DisplayName("revoke: should hide dependency details when sessions of a login cannot be ended")
    void revocationOutagesAreSanitised() {
        SecurityTokenStore unavailable = Mockito.mock(SecurityTokenStore.class);
        Mockito.when(unavailable.revokeByLoginId("sys_user:20")).thenThrow(new org.redisson.client.RedisException("redis://secret"));
        SecurityDependencyException failure = assertThrows(SecurityDependencyException.class,
            () -> new SecurityTokenService(properties, unavailable).revokeByLoginId("sys_user:20"));
        assertEquals("revoke_login", failure.operation());
        assertFalse(String.valueOf(failure.getMessage()).contains("secret"));
    }

    @Test
    @DisplayName("issue: should never return an unsigned token when the key is unusable")
    void unusableKeysNeverProduceTokens() {
        SecurityTokenProperties broken = Mockito.spy(properties);
        Mockito.doReturn(new byte[0]).when(broken).requireSigningSecret();
        assertEquals("JWT signature generation failed", reason(() -> new SecurityTokenService(broken, store)
            .issue(new SecurityTokenIssueRequest(user(), "pc", "pc", 1L, 1L, null))));
        assertTrue(store.sessions.isEmpty());
    }
}
