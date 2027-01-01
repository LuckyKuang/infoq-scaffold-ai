package cc.infoq.common.security.browser;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;

/** 浏览器会话 Cookie：按范围和客户端隔离，HTTPS 环境使用 __Secure- 前缀，重复 Cookie 一律视为无效。 */
@Tag("dev")
class BrowserSessionCookiesTest {

    private static BrowserSessionCookies cookies(boolean secure) {
        BrowserSessionProperties properties = new BrowserSessionProperties();
        properties.setSecure(secure);
        return new BrowserSessionCookies(properties);
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void writtenCookiesAreProtectedAndCanBeReadBack(boolean secure) {
        BrowserSessionCookies cookies = cookies(secure);
        MockHttpServletResponse response = new MockHttpServletResponse();
        cookies.write(response, "admin", "pc", "handle-1", 60);
        String header = response.getHeader("Set-Cookie");
        String name = header.substring(0, header.indexOf('='));
        assertThat(name.startsWith("__Secure-")).isEqualTo(secure);
        assertThat(header.contains("; Secure")).isEqualTo(secure);
        assertThat(header).contains("=handle-1;", "HttpOnly", "SameSite=Strict", "Max-Age=60", "Path=");

        MockHttpServletRequest request = new MockHttpServletRequest();
        assertThat(cookies.read(request, "admin", "pc")).isNull();
        request.setCookies(new Cookie("theme", "dark"), new Cookie(name, "handle-1"));
        assertThat(cookies.read(request, "admin", "pc")).isEqualTo("handle-1");
        assertThat(cookies.read(request, "admin", "app")).isNull();
        assertThat(cookies.read(request, "other", "pc")).isNull();
        request.setCookies(new Cookie(name, "handle-1"), new Cookie(name, "handle-2"));
        assertThat(cookies.read(request, "admin", "pc")).isNotIn("handle-1", "handle-2").isNotBlank();
    }
}
