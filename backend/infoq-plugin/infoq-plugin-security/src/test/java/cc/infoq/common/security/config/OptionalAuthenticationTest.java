package cc.infoq.common.security.config;

import cc.infoq.common.security.config.properties.SecurityProperties;
import cc.infoq.common.security.config.properties.SseProperties;
import jakarta.servlet.Filter;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.core.env.MapPropertySource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockServletContext;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@Tag("dev")
class OptionalAuthenticationTest {

    @Test
    @DisplayName("strict authentication off: requests pass without a token but browser sessions stay protected")
    void authenticationCanBeSwitchedOffExplicitly() throws Exception {
        try (AnnotationConfigWebApplicationContext context = new AnnotationConfigWebApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("test",
                Map.of(SpringSecurityAutoConfiguration.STRICT_AUTHENTICATION_PROPERTY, "false")));
            context.setServletContext(new MockServletContext());
            context.register(MiniappSecurityFilterChainTest.TestConfiguration.class);
            context.refresh();
            Filter chain = context.getBean("springSecurityFilterChain", Filter.class);
            assertEquals(204, status(chain, "GET", "/system/user/list"));
            assertEquals(403, status(chain, "PUT", "/auth/browser-session"));
        }
    }

    private static int status(Filter chain, String method, String path) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.setServletPath(path);
        request.addHeader("X-InfoQ-Browser-Session", "vue");
        request.addHeader("Origin", "http://localhost");
        request.addHeader("clientid", "pc");
        MockHttpServletResponse response = new MockHttpServletResponse();
        chain.doFilter(request, response, (req, res) -> ((HttpServletResponse) res).setStatus(204));
        return response.getStatus();
    }

    @Test
    @DisplayName("public paths: should fall back to defaults when nothing is configured")
    void defaultsApplyWithoutConfiguration() {
        var defaults = SpringSecurityAutoConfiguration.resolvePublicMatchers(null, null);
        assertTrue(defaults.contains("/resource/sse"));
        SecurityProperties properties = new SecurityProperties();
        properties.setExcludes(null);
        SseProperties sse = new SseProperties();
        for (String path : new String[]{null, " "}) {
            sse.setPath(path);
            assertEquals(defaults, SpringSecurityAutoConfiguration.resolvePublicMatchers(properties, sse));
        }
    }
}
