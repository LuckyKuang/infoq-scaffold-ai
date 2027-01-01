package cc.infoq.common.elasticsearch.config;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

@Tag("dev")
class ElasticsearchPropertiesValidatorTest {

    @Test
    void shouldRejectSubMillisecondTimeout() {
        ElasticsearchProperties properties = validProperties();
        properties.setConnectTimeout(Duration.ofNanos(999_999));

        assertEquals("Elasticsearch connect timeout must be between 1 millisecond and 2147483647 milliseconds", assertThrows(IllegalStateException.class, () -> ElasticsearchPropertiesValidator.validate(properties)).getMessage());
    }

    @Test
    void shouldRejectTimeoutBeyondHttpClientIntegerMilliseconds() {
        ElasticsearchProperties properties = validProperties();
        properties.setRequestTimeout(Duration.ofMillis(Integer.MAX_VALUE).plusMillis(1));

        assertEquals("Elasticsearch request timeout must be between 1 millisecond and 2147483647 milliseconds", assertThrows(IllegalStateException.class, () -> ElasticsearchPropertiesValidator.validate(properties)).getMessage());
    }

    @Test
    void shouldAcceptTimeoutWithinHttpClientIntegerMilliseconds() {
        assertDoesNotThrow(() -> ElasticsearchPropertiesValidator.validate(validProperties()));
    }

    private static ElasticsearchProperties validProperties() {
        ElasticsearchProperties properties = new ElasticsearchProperties();
        properties.setEnabled(true);
        properties.setTlsEnabled(false);
        properties.setUris(List.of("http://localhost:9200"));
        return properties;
    }
}
