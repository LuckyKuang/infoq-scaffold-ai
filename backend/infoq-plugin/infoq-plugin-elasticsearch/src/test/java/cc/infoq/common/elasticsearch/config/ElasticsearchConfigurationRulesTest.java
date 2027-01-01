package cc.infoq.common.elasticsearch.config;

import cc.infoq.common.elasticsearch.ElasticsearchDocument;
import cc.infoq.common.elasticsearch.ElasticsearchIndexDefinition;
import cc.infoq.common.elasticsearch.ElasticsearchUnavailableException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 配置和参数错误必须在启动或调用前指出。 */
@Tag("dev")
class ElasticsearchConfigurationRulesTest {

    private static ElasticsearchProperties changed(Consumer<ElasticsearchProperties> change) {
        ElasticsearchProperties properties = new ElasticsearchProperties();
        properties.setEnabled(true);
        properties.setUris(new ArrayList<>(List.of("https://es:9200")));
        change.accept(properties);
        return properties;
    }

    private static void refused(String reason, Consumer<ElasticsearchProperties> change) {
        String message = assertThrows(IllegalStateException.class, () -> ElasticsearchPropertiesValidator.validate(changed(change))).getMessage();
        assertTrue(message.contains(reason), message);
    }

    private static void accepted(Consumer<ElasticsearchProperties> change) {
        assertDoesNotThrow(() -> ElasticsearchPropertiesValidator.validate(changed(change)));
    }

    @Test
    @DisplayName("settings: each mistake should be named")
    void settings() {
        accepted(item -> { });
        accepted(item -> {
            item.setEnabled(false);
            item.setUris(null);
        });
        accepted(item -> item.setUris(Arrays.asList(null, " ", "HTTPS://es:9200")));
        accepted(item -> {
            item.setUsername("elastic");
            item.setPassword("secret");
        });
        accepted(item -> {
            item.setTlsEnabled(false);
            item.setUris(List.of("http://es:9200"));
        });
        refused("at least one URI", item -> item.setUris(null));
        refused("at least one URI", item -> item.setUris(Arrays.asList(null, " ")));
        refused("configured together", item -> item.setUsername("elastic"));
        refused("configured together", item -> item.setPassword("secret"));
        refused("configured together", item -> {
            item.setUsername("elastic");
            item.setPassword(" ");
        });
        refused("URI is invalid", item -> item.setUris(List.of("bad uri")));
        refused("scheme and host", item -> item.setUris(List.of("//es:9200")));
        refused("scheme and host", item -> item.setUris(List.of("https:es")));
        refused("requires https", item -> item.setUris(List.of("https://es:9200", "http://es:9200")));
        refused("requires http URI", item -> item.setTlsEnabled(false));
    }

    @Test
    @DisplayName("timeouts: both limits are inclusive")
    void timeouts() {
        for (Duration timeout : new Duration[]{Duration.ofMillis(1), Duration.ofMillis(Integer.MAX_VALUE)}) {
            accepted(item -> item.setConnectTimeout(timeout));
            accepted(item -> item.setRequestTimeout(timeout));
        }
        for (Duration timeout : new Duration[]{null, Duration.ZERO, Duration.ofSeconds(-1), Duration.ofNanos(1),
            Duration.ofMillis(Integer.MAX_VALUE + 1L), Duration.ofSeconds(Long.MAX_VALUE)}) {
            refused("connect timeout", item -> item.setConnectTimeout(timeout));
            refused("request timeout", item -> item.setRequestTimeout(timeout));
        }
    }

    @Test
    @DisplayName("definitions: only JSON values are allowed and later changes have no effect")
    void definitionsAreJson() {
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("null", null);
        for (Object value : List.of("s", true, (byte) 1, (short) 1, 1, 1L, BigInteger.ONE, BigDecimal.ONE, 1.5f, 1.5d, Map.of("a", List.of(1, "b")))) {
            values.put(value.getClass().getSimpleName(), value);
        }
        List<Object> list = new ArrayList<>(List.of("x"));
        values.put("list", list);
        ElasticsearchIndexDefinition definition = new ElasticsearchIndexDefinition("i", values, Map.of());
        assertEquals(values, definition.settings());
        list.add("y");
        values.clear();
        assertEquals(List.of("x"), definition.settings().get("list"));

        for (Object bad : List.of(Float.NaN, Float.POSITIVE_INFINITY, Double.NaN, Double.NEGATIVE_INFINITY, new Object())) {
            String message = assertThrows(IllegalArgumentException.class,
                () -> new ElasticsearchIndexDefinition("i", Map.of("a", List.of(1, bad)), Map.of())).getMessage();
            assertTrue(message.startsWith("settings.a[1] must"), message);
        }
        Map<Object, Object> numbered = new HashMap<>(Map.of(1, "x"));
        assertEquals("mappings.a keys must be strings", assertThrows(IllegalArgumentException.class,
            () -> new ElasticsearchIndexDefinition("i", Map.of(), Map.of("a", numbered))).getMessage());
        assertThrows(NullPointerException.class, () -> new ElasticsearchIndexDefinition("i", null, Map.of()));
        for (String blank : new String[]{null, " "}) {
            assertThrows(IllegalArgumentException.class, () -> new ElasticsearchIndexDefinition(blank, Map.of(), Map.of()));
            assertThrows(IllegalArgumentException.class, () -> new ElasticsearchDocument(blank, "1", Map.of()));
            assertThrows(IllegalArgumentException.class, () -> new ElasticsearchDocument("i", blank, Map.of()));
        }
        assertThrows(NullPointerException.class, () -> new ElasticsearchDocument("i", "1", null));
    }

    @Test
    @DisplayName("close: a failing client should surface its cause")
    void closingReportsFailures() {
        IllegalStateException cause = new IllegalStateException("still busy");
        ElasticsearchClientResources resources = new ElasticsearchClientResources(() -> {
            throw cause;
        }, null);
        assertEquals(cause, assertThrows(ElasticsearchUnavailableException.class, resources::close).getCause());
    }
}
