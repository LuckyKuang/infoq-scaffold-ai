package cc.infoq.common.security.filter;

import cc.infoq.common.domain.model.LoginUser;
import cc.infoq.common.security.auth.SecurityTokenAuthentication;
import cc.infoq.common.security.auth.SecurityTokenProperties;
import cc.infoq.common.security.auth.SecurityTokenResolver;
import cc.infoq.common.security.auth.SecurityTokenService;
import cc.infoq.common.security.auth.SecurityTokenSession;
import cc.infoq.common.security.browser.BrowserSessionProperties;
import cc.infoq.common.security.config.SpringSecurityAutoConfiguration;
import cc.infoq.common.security.handler.SecurityAccessDeniedHandler;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.csrf.MissingCsrfTokenException;
import tools.jackson.databind.ObjectMapper;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 请求令牌到登录身份的转换：浏览器会话绑定只认请求头，角色统一补 ROLE_ 前缀。 */
@Tag("dev")
class SecurityTokenAuthenticationFilterTest {

    private final SecurityTokenService tokens = mock(SecurityTokenService.class);
    private final List<String> rejections = new ArrayList<>();
    private Set<String> authorities;

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
    }

    private void send(String method, String path, String authorization, LoginUser user) throws Exception {
        authorities = null;
        rejections.clear();
        SecurityTokenSession session = new SecurityTokenSession();
        session.setLoginUser(user);
        when(tokens.authenticate(anyString(), anyString())).thenReturn(new SecurityTokenAuthentication("token", "digest", null, session));
        when(tokens.shortDigest(anyString())).thenReturn("short");
        var filter = new SecurityTokenAuthenticationFilter(new SecurityTokenResolver(new SecurityTokenProperties()), tokens,
            (request, response, exception) -> rejections.add(exception.getMessage()));
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.setServletPath(path);
        request.addHeader("clientid", "pc");
        request.addParameter("Authorization", "Bearer query-token");
        if (authorization != null) {
            request.addHeader("Authorization", authorization);
        }
        filter.doFilter(request, new MockHttpServletResponse(), (req, res) -> {
            var authentication = SecurityContextHolder.getContext().getAuthentication();
            authorities = new TreeSet<>();
            if (authentication != null) {
                authentication.getAuthorities().stream().map(GrantedAuthority::getAuthority).forEach(authorities::add);
            }
        });
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("browser session: binding should only accept a token from the request header")
    void bindingNeedsTheHeader() throws Exception {
        for (String header : new String[]{null, "Bearer", "Bearer a b", "Basic abc"}) {
            send("PUT", "/auth/browser-session", header, new LoginUser());
            assertEquals(List.of("browser session requires an explicit HEADER Bearer"), rejections, header);
            assertNull(authorities);
        }
        send("PUT", "/auth/browser-session", "bearer abc", new LoginUser());
        assertTrue(rejections.isEmpty());
        send("POST", "/auth/browser-session", null, new LoginUser());
        assertEquals(Set.of(), authorities, "恢复会话不使用请求里的令牌");
    }

    @Test
    @DisplayName("authorities: should combine menu permissions and prefixed roles, ignoring blanks")
    void authoritiesComeFromTheSession() throws Exception {
        LoginUser user = new LoginUser();
        user.setMenuPermission(new HashSet<>(Arrays.asList("system:user:list", " ", null)));
        user.setRolePermission(new HashSet<>(Arrays.asList("admin", "ROLE_staff", "", null)));
        send("GET", "/system/user/list", "Bearer abc", user);
        assertEquals(Set.of("system:user:list", "ROLE_admin", "ROLE_staff"), authorities);
        send("GET", "/system/user/list", "Bearer abc", new LoginUser());
        assertEquals(Set.of(), authorities);
        send("GET", "/system/user/list", "Bearer abc", null);
        assertEquals(Set.of(), authorities);
    }

    @Test
    @DisplayName("cors/access denied: should answer exact origins only and never leak the reason")
    void originsAndDenials() throws Exception {
        BrowserSessionProperties properties = new BrowserSessionProperties();
        properties.afterPropertiesSet();
        var cors = new SpringSecurityAutoConfiguration().browserSessionCorsConfiguration(properties);
        assertEquals("http://LOCALHOST", cors.checkOrigin("http://LOCALHOST"));
        for (String origin : new String[]{null, "null", "http://localhost:81", "::"}) {
            assertNull(cors.checkOrigin(origin), origin);
        }
        for (AccessDeniedException reason : List.of(new AccessDeniedException("internal"), new MissingCsrfTokenException("internal"))) {
            MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/auth/browser-session");
            request.setServletPath("/auth/browser-session");
            MockHttpServletResponse response = new MockHttpServletResponse();
            new SecurityAccessDeniedHandler(new ObjectMapper()).handle(request, response, reason);
            assertEquals(403, response.getStatus());
            assertFalse(response.getContentAsString().contains("internal"));
        }
    }
}
