package cc.infoq.common.security.browser;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

@Tag("dev")
class BrowserSessionPropertiesTest {
    @Test
    void productionOnlyUsesControlledHttpsOriginAndSecureExternalCookiePath() {
        var properties = production();
        properties.afterPropertiesSet();
        assertEquals(java.util.Set.of("https://admin.example.com"), properties.getAllowedOrigins());
        properties.setOrigins(List.of("https://other.example.com"));
        assertEquals("production browser sessions require HTTPS, Secure cookies and only INFOQ_PUBLIC_BASE_URL", assertThrows(IllegalArgumentException.class, properties::afterPropertiesSet).getMessage());
        properties.setOrigins(List.of());
        properties.setSecure(false);
        assertEquals("production browser sessions require HTTPS, Secure cookies and only INFOQ_PUBLIC_BASE_URL", assertThrows(IllegalArgumentException.class, properties::afterPropertiesSet).getMessage());
        properties.setSecure(true);
        properties.setPublicBaseUrl("http://admin.example.com");
        assertEquals("production browser sessions require HTTPS, Secure cookies and only INFOQ_PUBLIC_BASE_URL", assertThrows(IllegalArgumentException.class, properties::afterPropertiesSet).getMessage());
        properties.setPublicBaseUrl("https://admin.example.com/path");
        assertEquals("browser session public URL must be a root origin", assertThrows(IllegalArgumentException.class, properties::afterPropertiesSet).getMessage());
    }

    @Test
    void developmentRequiresExplicitLoopbackOriginsAndBoundedTtl() {
        var properties = new BrowserSessionProperties();
        properties.setOrigins(List.of("http://app.localhost", "http://localhost:5173/", "http://[::1]:80"));
        properties.afterPropertiesSet();
        for (String invalid : List.of("http://evil-localhost", "http://localhost.evil", "http://localtest.me", "http://*.localhost", "null", "http://localhost/path")) {
            properties.setOrigins(List.of(invalid));
            assertThrows(IllegalArgumentException.class, properties::afterPropertiesSet, invalid);
        }
        properties.setOrigins(List.of("http://localhost"));
        for (long invalid : new long[]{0, -1, 2592001}) {
            properties.setTtlSeconds(invalid);
            assertEquals("browser session TTL must be 1..2592000 seconds", assertThrows(IllegalArgumentException.class, properties::afterPropertiesSet).getMessage());
        }
        properties.setTtlSeconds(30);
        properties.setCookiePath("/auth/browser-session");
        assertEquals("browser session cookie path must match the external API prefix", assertThrows(IllegalArgumentException.class, properties::afterPropertiesSet).getMessage());
    }

    private BrowserSessionProperties production() {
        var properties = new BrowserSessionProperties();
        properties.setDeploymentMode("production");
        properties.setPublicBaseUrl("https://ADMIN.example.com:443/");
        properties.setOrigins(List.of());
        properties.setSecure(true);
        properties.setCookiePath("/prod-api/auth/browser-session");
        return properties;
    }
}
