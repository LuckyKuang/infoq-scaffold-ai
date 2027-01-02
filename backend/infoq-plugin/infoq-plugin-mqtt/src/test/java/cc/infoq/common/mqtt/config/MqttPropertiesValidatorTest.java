package cc.infoq.common.mqtt.config;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Duration;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

@Tag("dev")
class MqttPropertiesValidatorTest {

    @Test
    void shouldRejectConnectTimeoutBelowOneSecond() {
        MqttProperties properties = validV3Properties();
        properties.getV3().setConnectTimeout(Duration.ofMillis(999));

        assertEquals("MQTT V3_1_1 connect timeout must be between 1 second and 2147483647 seconds", assertThrows(IllegalStateException.class, () -> MqttPropertiesValidator.validate(properties)).getMessage());
    }

    @Test
    void shouldRejectCompletionTimeoutBelowOneMillisecond() {
        MqttProperties properties = validV3Properties();
        properties.getV3().setCompletionTimeout(Duration.ofNanos(999_999));

        assertEquals("MQTT V3_1_1 completion timeout must be at least 1 millisecond", assertThrows(IllegalStateException.class, () -> MqttPropertiesValidator.validate(properties)).getMessage());
    }

    @ParameterizedTest
    @CsvSource({
        "0,  PT1S,     1, max attempts must be between 1 and 10",
        "11, PT1S,     1, max attempts must be between 1 and 10",
        "3,  PT0S,     1, initial delay must be between 1 millisecond and 1 hour",
        "3,  PT1H0.1S, 1, initial delay must be between 1 millisecond and 1 hour",
        "3,  ,         1, initial delay must be between 1 millisecond and 1 hour",
        "3,  PT1S,     0, max pending must be positive"
    })
    void shouldRejectUnusableConsumeRetry(int attempts, Duration delay, int pending, String reason) {
        assertEquals("MQTT consume retry " + reason, assertThrows(IllegalStateException.class,
            () -> MqttPropertiesValidator.validate(retrying(attempts, delay, pending))).getMessage());
    }

    @Test
    void shouldAcceptConsumeRetryBounds() {
        assertDoesNotThrow(() -> MqttPropertiesValidator.validate(retrying(1, Duration.ofMillis(1), 1)));
        assertDoesNotThrow(() -> MqttPropertiesValidator.validate(retrying(10, Duration.ofHours(1), 1)));
        MqttProperties missing = validV3Properties();
        missing.setConsumeRetry(null);
        assertEquals("MQTT consume retry configuration must not be null",
            assertThrows(IllegalStateException.class, () -> MqttPropertiesValidator.validate(missing)).getMessage());
    }

    private static MqttProperties retrying(int attempts, Duration delay, int pending) {
        MqttProperties properties = validV3Properties();
        properties.getConsumeRetry().setMaxAttempts(attempts);
        properties.getConsumeRetry().setInitialDelay(delay);
        properties.getConsumeRetry().setMaxPending(pending);
        return properties;
    }

    @Test
    void shouldRejectBlankSubscription() {
        MqttProperties properties = validV3Properties();
        properties.getV3().setSubscriptions(List.of("device/events", " "));

        assertEquals("MQTT V3_1_1 subscriptions must not contain blank topics", assertThrows(IllegalStateException.class, () -> MqttPropertiesValidator.validate(properties)).getMessage());
    }

    @Test
    void shouldRejectTlsUriWhenTlsIsDisabled() {
        MqttProperties properties = validV3Properties();
        properties.getV3().setUri("ssl://localhost:8883");

        assertEquals("MQTT V3_1_1 without TLS requires a tcp or ws URI", assertThrows(IllegalStateException.class, () -> MqttPropertiesValidator.validate(properties)).getMessage());
    }

    @Test
    void shouldRejectUriWithCredentialsOrQuery() {
        MqttProperties properties = validV3Properties();
        properties.getV3().setUri("tcp://user:password@localhost:1883?trace=true");

        assertEquals("MQTT V3_1_1 URI must not include credentials, query, or fragment", assertThrows(IllegalStateException.class, () -> MqttPropertiesValidator.validate(properties)).getMessage());
    }

    @Test
    void shouldRejectWebSocketUriForMqttV5() {
        MqttProperties properties = validV3Properties();
        properties.getV3().setEnabled(false);
        properties.getV5().setEnabled(true);
        properties.getV5().setUri("ws://localhost:80/mqtt");
        properties.getV5().setClientId("mqtt-v5-test");

        assertEquals("MQTT V5 without TLS requires a tcp URI", assertThrows(IllegalStateException.class, () -> MqttPropertiesValidator.validate(properties)).getMessage());
    }

    @Test
    void shouldAcceptSecondPrecisionTimeoutAndNonBlankSubscriptions() {
        MqttProperties properties = validV3Properties();
        properties.getV3().setSubscriptions(List.of("device/events"));

        assertDoesNotThrow(() -> MqttPropertiesValidator.validate(properties));
    }

    private static MqttProperties validV3Properties() {
        MqttProperties properties = new MqttProperties();
        properties.setEnabled(true);
        properties.getV3().setEnabled(true);
        properties.getV3().setUri("tcp://localhost:1883");
        properties.getV3().setClientId("mqtt-v3-test");
        return properties;
    }
}
