package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/** 依据 docs/specs/auth/spec.md「浏览器恢复资源严格隔离」：绑定、恢复、退出以及来源、CSRF、作用域边界。 */
class BrowserSessionTest extends BlackboxCase {

    private static final String PATH = "/auth/browser-session";

    /** 一个浏览器标签：保存 cookie，按前端约定携带来源、作用域与 CSRF 头。 */
    private final class Browser {
        private final String scope;
        private final Map<String, String> jar = new LinkedHashMap<>();
        private String csrf;
        private String origin = "http://localhost";
        private String client = Api.PC_CLIENT;

        private Browser(String scope) {
            this.scope = scope;
        }

        private Api.Reply send(String method, String path, String token) {
            Api api = anonymous.bearer(token).header("X-InfoQ-Browser-Session", scope).header("Origin", origin).header("clientid", client).header("X-XSRF-TOKEN", csrf);
            if (!jar.isEmpty()) {
                api = api.header("Cookie", jar.entrySet().stream().map(cookie -> cookie.getKey() + "=" + cookie.getValue()).collect(Collectors.joining("; ")));
            }
            Api.Reply reply = api.send(method, path, null, null);
            for (String header : cookies(reply)) {
                String[] pair = header.split(";", 2)[0].split("=", 2);
                if (header.contains("01 Jan 1970")) {
                    jar.remove(pair[0]);
                } else {
                    jar.put(pair[0], pair[1]);
                }
            }
            return reply;
        }

        private Browser ready() {
            Api.Reply reply = send("GET", PATH + "/csrf", null);
            ok(reply);
            assertThat(reply.data().path("headerName").asString()).isEqualTo("X-XSRF-TOKEN");
            csrf = reply.data().path("token").asString();
            return this;
        }

        private Api.Reply bind(String token) {
            return send("PUT", PATH, token);
        }

        private Api.Reply restore() {
            return send("POST", PATH, null);
        }

        private Api.Reply logout() {
            return send("DELETE", PATH, null);
        }

        private String handle() {
            return jar.entrySet().stream().filter(cookie -> cookie.getKey().startsWith("InfoQ-BS-")).map(Map.Entry::getValue).findFirst().orElse(null);
        }
    }

    private String token;
    private Browser react;

    @BeforeEach
    void open() {
        accounts.user(8501L, "alice", 103L);
        token = accounts.token(8501L);
        react = new Browser("react").ready();
    }

    private static List<String> cookies(Api.Reply reply) {
        return reply.raw().headers().allValues("Set-Cookie");
    }

    private int access(String token) {
        return anonymous.bearer(token).get("/system/user/getInfo").status();
    }

    private static void denied(Api.Reply reply, int status, String category) {
        assertThat(reply.status()).as(reply.toString()).isEqualTo(status);
        assertThat(reply.msg()).isEqualTo(category);
    }

    @Test
    void refreshRestoresTheOriginalTokenWithoutExtendingIt() {
        Api.Reply bound = react.bind(token);
        ok(bound);
        assertThat(cookies(bound)).anySatisfy(cookie -> assertThat(cookie).startsWith("InfoQ-BS-react-").contains("HttpOnly").contains("SameSite=Strict")
            .contains("Path=/dev-api/auth/browser-session").doesNotContain("Domain").doesNotContain("Secure"));
        assertThat(bound.raw().headers().firstValue("Cache-Control")).contains("no-store");
        assertThat(react.handle()).hasSize(43);
        assertThat(redis.keys()).noneMatch(key -> key.contains(react.handle()));
        Api.Reply restored = react.restore();
        ok(restored);
        assertThat(restored.data().path("access_token").asString()).isEqualTo(token);
        assertThat(restored.data().path("client_id").asString()).isEqualTo(Api.PC_CLIENT);
        assertThat(restored.data().path("expire_in").asLong()).isBetween(3500L, 3600L);
        ok(react.restore());
    }

    @Test
    void restoreCookieNeverAuthenticatesBusinessRequests() {
        ok(react.bind(token));
        assertThat(react.send("GET", "/system/user/getInfo", null).status()).isEqualTo(401);
    }

    @Test
    void bindingNeedsAnExplicitBearerHeader() {
        assertThat(react.bind(null).status()).isEqualTo(401);
        assertThat(react.send("PUT", PATH + "?Authorization=Bearer%20" + token + "&token=" + token, null).status()).isEqualTo(401);
        assertThat(react.bind("forged").status()).isEqualTo(401);
        assertThat(react.handle()).isNull();
    }

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {
        "angular, http://localhost, client, 403, scope_rejected",
        "null, http://localhost, client, 403, scope_rejected",
        "react, https://localhost, client, 403, origin_rejected",
        "react, http://localhost:8080, client, 403, origin_rejected",
        "react, http://evil.example, client, 403, origin_rejected",
        "react, null, client, 403, origin_rejected",
        "react, http://localhost/path, client, 403, origin_rejected",
        "react, not a url, client, 403, origin_rejected",
        "react, http://127.0.0.1, bad client, 400, invalid_client_id",
        "react, http://127.0.0.1:80, null, 400, invalid_client_id"
    })
    void guardRejectsForeignRequestsBeforeTheSessionIsTouched(String scope, String origin, String client, int status, String category) {
        ok(react.bind(token));
        Browser other = new Browser(scope);
        other.jar.putAll(react.jar);
        other.csrf = react.csrf;
        other.origin = origin;
        other.client = "client".equals(client) ? Api.PC_CLIENT : client;
        Api.Reply reply = other.restore();
        denied(reply, status, category);
        assertThat(cookies(reply)).isEmpty();
        ok(react.restore());
    }

    @Test
    void csrfBootstrapWithoutOriginIsSameOriginOnly() {
        Api request = anonymous.header("X-InfoQ-Browser-Session", "vue");
        ok(request.header("Sec-Fetch-Site", "same-origin").get(PATH + "/csrf"));
        denied(request.get(PATH + "/csrf"), 403, "origin_rejected");
        denied(request.header("Sec-Fetch-Site", "same-site").get(PATH + "/csrf"), 403, "origin_rejected");
        denied(request.header("Origin", "http://localhost").header("Sec-Fetch-Site", "cross-site").get(PATH + "/csrf"), 403, "origin_rejected");
    }

    /** 开发环境前后端端口不同：只有受控来源能通过浏览器预检并携带 cookie。 */
    @Test
    void preflightAllowsOnlyControlledOrigins() {
        Api preflight = anonymous.header("clientid", null).header("Access-Control-Request-Method", "PUT")
            .header("Access-Control-Request-Headers", "authorization, clientid, content-type, x-infoq-browser-session, x-xsrf-token");
        var allowed = preflight.header("Origin", "http://localhost").send("OPTIONS", PATH, null, null).raw().headers();
        assertThat(allowed.firstValue("Access-Control-Allow-Origin")).contains("http://localhost");
        assertThat(allowed.firstValue("Access-Control-Allow-Credentials")).contains("true");
        assertThat(allowed.firstValue("Access-Control-Allow-Methods").orElse("").split(",\\s*|,")).containsExactlyInAnyOrder("GET", "PUT", "POST", "DELETE", "OPTIONS");
        assertThat(allowed.firstValue("Access-Control-Allow-Headers").orElse("").toLowerCase()).contains("authorization", "clientid", "content-type", "x-infoq-browser-session", "x-xsrf-token");
        assertThat(allowed.firstValue("Access-Control-Max-Age")).contains("600");
        var foreign = preflight.header("Origin", "https://evil.example").send("OPTIONS", PATH, null, null);
        assertThat(foreign.status()).isEqualTo(403);
        assertThat(foreign.raw().headers().firstValue("Access-Control-Allow-Origin")).isEmpty();
    }

    @Test
    void writesNeedTheCsrfTokenAndRejectionKeepsTheSession() {
        ok(react.bind(token));
        String valid = react.csrf;
        for (String forged : new String[]{null, "wrong"}) {
            react.csrf = forged;
            for (Api.Reply reply : List.of(react.restore(), react.logout(), react.bind(token))) {
                assertThat(reply.status()).isEqualTo(403);
                assertThat(cookies(reply)).noneMatch(cookie -> cookie.startsWith("InfoQ-BS-"));
            }
        }
        react.csrf = valid;
        ok(react.restore());
    }

    @Test
    void missingOrUnknownHandlesAreAnonymousAndClearTheCookies() {
        Api.Reply reply = react.restore();
        denied(reply, 401, "missing_or_invalid_cookie");
        assertThat(cookies(reply)).anyMatch(cookie -> cookie.startsWith("InfoQ-BS-react-") && cookie.contains("Max-Age=0"))
            .anyMatch(cookie -> cookie.startsWith("InfoQ-CSRF-react=;") && cookie.contains("Expires=Thu, 01 Jan 1970"));
        react.ready();
        ok(react.bind(token));
        String name = react.jar.keySet().stream().filter(key -> key.startsWith("InfoQ-BS-")).findFirst().orElseThrow();
        react.jar.put(name, "A".repeat(43));
        denied(react.restore(), 401, "missing_or_expired");
        react.ready();
        react.jar.put(name, "short");
        denied(react.restore(), 401, "missing_or_invalid_cookie");
    }

    @Test
    void revokedSessionsCannotBeRestored() {
        ok(react.bind(token));
        ok(admin.put("/system/user/changeStatus", Map.of("userId", 8501, "status", "1")));
        denied(react.restore(), 401, "revoked");
        assertThat(react.handle()).isNull();
    }

    @Test
    void logoutRevokesTheTokenKeepsTheAuditAndIsIdempotent() {
        ok(react.bind(token));
        String handle = react.handle();
        ok(react.logout());
        assertThat(access(token)).isEqualTo(401);
        assertThat(react.handle()).isNull();
        assertThat(count("select count(*) from sys_login_info where user_name = 'alice' and msg = '退出成功'")).isEqualTo(1);
        ok(react.ready().logout());
        assertThat(count("select count(*) from sys_login_info where user_name = 'alice'")).isEqualTo(1);
        assertThat(handle).isNotNull();
    }

    @Test
    void applicationsKeepSeparateSessions() {
        Browser vue = new Browser("vue").ready();
        String other = accounts.token(8501L);
        ok(react.bind(token));
        ok(vue.bind(other));
        assertThat(vue.restore().data().path("access_token").asString()).isEqualTo(other);
        ok(react.logout());
        assertThat(vue.restore().data().path("access_token").asString()).isEqualTo(other);
        Browser mixed = new Browser("react").ready();
        vue.jar.forEach((name, value) -> mixed.jar.put(name.replace("-vue", "-react"), name.contains("CSRF") ? mixed.jar.get("InfoQ-CSRF-react") : value));
        denied(mixed.restore(), 401, "scope_mismatch");
        ok(vue.restore());
    }

    @Test
    void bindingANewTokenReplacesThePreviousSessionOfTheSameApplication() {
        ok(react.bind(token));
        String first = react.handle();
        ok(react.bind(token));
        assertThat(react.handle()).isNotEqualTo(first);
        assertThat(access(token)).isEqualTo(200);
        String next = accounts.token(8501L);
        ok(react.bind(next));
        assertThat(access(token)).isEqualTo(401);
        assertThat(react.restore().data().path("access_token").asString()).isEqualTo(next);
    }

    @Test
    void handleOnlyWorksForItsClient() {
        ok(react.bind(token));
        String handle = react.handle();
        Browser app = new Browser("react");
        app.client = "428a8310cd442757ae699df5d894f051";
        app.ready();
        app.jar.put(react.jar.keySet().stream().filter(key -> key.startsWith("InfoQ-BS-")).findFirst().orElseThrow(), handle);
        denied(app.restore(), 401, "missing_or_invalid_cookie");
        assertThat(app.ready().bind(token).status()).isEqualTo(401);
        ok(react.restore());
    }

    @Test
    void duplicateCookiesAreNotTrusted() {
        ok(react.bind(token));
        String cookies = react.jar.entrySet().stream().map(cookie -> cookie.getKey() + "=" + cookie.getValue()).collect(Collectors.joining("; "));
        String duplicate = react.jar.entrySet().stream().filter(cookie -> cookie.getKey().startsWith("InfoQ-BS-")).map(cookie -> cookie.getKey() + "=" + cookie.getValue()).findFirst().orElseThrow();
        Api.Reply reply = anonymous.header("X-InfoQ-Browser-Session", "react").header("Origin", "http://localhost").header("X-XSRF-TOKEN", react.csrf)
            .header("Cookie", cookies + "; " + duplicate).send("POST", PATH, null, null);
        denied(reply, 401, "missing_or_invalid_cookie");
    }

    @Test
    void dependencyOutagesAreNeitherAnonymousNorSuccessful() {
        ok(react.bind(token));
        redis.failAllCommands();
        Api.Reply restore = react.restore();
        denied(restore, 503, "dependency_unavailable");
        assertThat(cookies(restore)).noneMatch(cookie -> cookie.startsWith("InfoQ-BS-"));
        denied(react.bind(token), 503, "dependency_unavailable");
        redis.recover();
        ok(react.restore());
        redis.failAllCommands();
        Api.Reply logout = react.logout();
        denied(logout, 503, "dependency_unavailable");
        assertThat(react.handle()).isNull();
        redis.recover();
        assertThat(access(token)).isEqualTo(200);
    }

    @Test
    void restoreEndsWithTheToken() {
        ok(react.bind(token));
        redis.advance(java.time.Duration.ofSeconds(3601));
        assertThat(react.restore().status()).isEqualTo(401);
    }
}
