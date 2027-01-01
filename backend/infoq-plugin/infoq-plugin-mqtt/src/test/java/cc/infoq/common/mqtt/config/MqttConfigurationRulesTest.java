package cc.infoq.common.mqtt.config;

import cc.infoq.common.mqtt.MqttInboundMessage;
import cc.infoq.common.mqtt.MqttProtocol;
import cc.infoq.common.mqtt.MqttPublishCommand;
import cc.infoq.common.mqtt.MqttV5Properties;
import cc.infoq.common.mqtt.MqttV5UserProperty;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.function.Consumer;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 配置错误必须在启动时指出具体项，而不是运行后才暴露。 */
@Tag("dev")
class MqttConfigurationRulesTest {

    private static MqttProperties valid(MqttProtocol protocol, String uri, boolean tls) {
        MqttProperties properties = new MqttProperties();
        properties.setEnabled(true);
        MqttProperties.ProtocolProperties settings = protocol == MqttProtocol.V5 ? properties.getV5() : properties.getV3();
        settings.setEnabled(true);
        settings.setUri(uri);
        settings.setClientId("node");
        settings.setTlsEnabled(tls);
        return properties;
    }

    private static String refused(MqttProperties properties) {
        return assertThrows(IllegalStateException.class, () -> MqttPropertiesValidator.validate(properties)).getMessage();
    }

    @ParameterizedTest
    @CsvSource({
        "V3_1_1,tcp://h:1,false,true", "V3_1_1,ws://h:1,false,true", "V3_1_1,ssl://h:1,true,true", "V3_1_1,WSS://h:1,true,true",
        "V3_1_1,ssl://h:1,false,false", "V3_1_1,tcp://h:1,true,false", "V5,tcp://h:1,false,true", "V5,ssl://h:1,true,true",
        "V5,ws://h:1,false,false", "V5,wss://h:1,true,false", "V5,tcp://h:1,true,false"
    })
    @DisplayName("tls: the address scheme must match the TLS switch of each protocol")
    void schemesMatchTls(MqttProtocol protocol, String uri, boolean tls, boolean accepted) {
        MqttProperties properties = valid(protocol, uri, tls);
        if (accepted) {
            assertDoesNotThrow(() -> MqttPropertiesValidator.validate(properties));
        } else {
            assertTrue(refused(properties).contains("requires a"), () -> refused(properties));
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"bad uri", "//h", "tcp:h", "tcp://u:p@h", "tcp://h?x=1", "tcp://h#x", " "})
    @DisplayName("address: only a plain scheme and host is allowed")
    void addressesArePlain(String uri) {
        assertTrue(refused(valid(MqttProtocol.V5, uri, false)).contains("URI"));
        assertTrue(refused(valid(MqttProtocol.V5, null, false)).contains("URI"));
    }

    @ParameterizedTest
    @EnumSource(MqttProtocol.class)
    @DisplayName("settings: every limit is checked at its boundary")
    void limits(MqttProtocol protocol) {
        for (Consumer<MqttProperties.ProtocolProperties> change : List.<Consumer<MqttProperties.ProtocolProperties>>of(
            item -> item.setClientId(null), item -> item.setClientId(" "), item -> item.setQos(-1), item -> item.setQos(3),
            item -> item.setConnectTimeout(null), item -> item.setConnectTimeout(Duration.ZERO), item -> item.setConnectTimeout(Duration.ofSeconds(-1)),
            item -> item.setConnectTimeout(Duration.ofMillis(999)), item -> item.setConnectTimeout(Duration.ofSeconds(Integer.MAX_VALUE + 1L)),
            item -> item.setCompletionTimeout(null), item -> item.setCompletionTimeout(Duration.ZERO), item -> item.setCompletionTimeout(Duration.ofSeconds(-1)),
            item -> item.setCompletionTimeout(Duration.ofNanos(1)), item -> item.setCompletionTimeout(Duration.ofSeconds(Long.MAX_VALUE)),
            item -> item.setSubscriptions(null), item -> item.setSubscriptions(Arrays.asList("a", null)), item -> item.setSubscriptions(List.of(" ")))) {
            MqttProperties properties = valid(protocol, "tcp://h", false);
            change.accept(protocol == MqttProtocol.V5 ? properties.getV5() : properties.getV3());
            assertTrue(refused(properties).startsWith("MQTT " + protocol));
        }
        for (Consumer<MqttProperties.ProtocolProperties> change : List.<Consumer<MqttProperties.ProtocolProperties>>of(
            item -> item.setQos(0), item -> item.setQos(2), item -> item.setConnectTimeout(Duration.ofSeconds(1)),
            item -> item.setConnectTimeout(Duration.ofSeconds(Integer.MAX_VALUE)), item -> item.setCompletionTimeout(Duration.ofMillis(1)))) {
            MqttProperties properties = valid(protocol, "tcp://h", false);
            change.accept(protocol == MqttProtocol.V5 ? properties.getV5() : properties.getV3());
            assertDoesNotThrow(() -> MqttPropertiesValidator.validate(properties));
        }
    }

    @Test
    @DisplayName("protocols: at least one is needed and they cannot share a client id")
    void protocolCombinations() {
        MqttProperties none = new MqttProperties();
        assertDoesNotThrow(() -> MqttPropertiesValidator.validate(none));
        none.setEnabled(true);
        assertEquals("infoq.mqtt.enabled=true requires v3 or v5 to be enabled", refused(none));
        none.setV3(null);
        assertEquals("MQTT v3 and v5 configuration must not be null", refused(none));
        none.setV3(new MqttProperties.ProtocolProperties());
        none.setV5(null);
        assertEquals("MQTT v3 and v5 configuration must not be null", refused(none));

        MqttProperties both = valid(MqttProtocol.V3_1_1, "tcp://h", false);
        both.setV5(both.getV3());
        assertEquals("MQTT v3 and v5 client IDs must be different", refused(both));
        both.setV5(valid(MqttProtocol.V5, "tcp://h", false).getV5());
        both.getV5().setClientId("other");
        assertDoesNotThrow(() -> MqttPropertiesValidator.validate(both));
    }

    @Test
    @DisplayName("messages: should be complete, bounded and immune to later changes")
    void messagesAreValidated() {
        byte[] payload = {1};
        MqttV5Properties v5 = new MqttV5Properties(null, null, null, null, null);
        assertEquals(List.of(), v5.userProperties());
        for (String topic : new String[]{null, " "}) {
            assertThrows(IllegalArgumentException.class, () -> new MqttPublishCommand(MqttProtocol.V5, topic, payload, 0, false, null));
            assertThrows(IllegalArgumentException.class, () -> new MqttInboundMessage(MqttProtocol.V5, topic, payload, 0, false, false, Instant.now(), null));
            assertThrows(IllegalArgumentException.class, () -> new MqttV5UserProperty(topic, "v"));
        }
        for (int qos : new int[]{-1, 3}) {
            assertThrows(IllegalArgumentException.class, () -> new MqttPublishCommand(MqttProtocol.V5, "t", payload, qos, false, null));
            assertThrows(IllegalArgumentException.class, () -> new MqttInboundMessage(MqttProtocol.V5, "t", payload, qos, false, false, Instant.now(), null));
        }
        assertThrows(IllegalArgumentException.class, () -> new MqttPublishCommand(MqttProtocol.V3_1_1, "t", payload, 0, false, v5));
        assertThrows(IllegalArgumentException.class, () -> new MqttInboundMessage(MqttProtocol.V3_1_1, "t", payload, 0, false, false, Instant.now(), v5));
        assertThrows(NullPointerException.class, () -> new MqttV5UserProperty("k", null));
        for (long expiry : new long[]{-1, MqttV5Properties.MAX_MESSAGE_EXPIRY_INTERVAL_SECONDS + 1}) {
            assertThrows(IllegalArgumentException.class, () -> new MqttV5Properties(null, null, null, expiry, null));
        }
        for (long expiry : new long[]{0, MqttV5Properties.MAX_MESSAGE_EXPIRY_INTERVAL_SECONDS}) {
            assertEquals(expiry, new MqttV5Properties(null, null, null, expiry, null).messageExpiryIntervalSeconds());
        }
        MqttInboundMessage message = new MqttInboundMessage(MqttProtocol.V5, "t", payload, 2, false, false, Instant.now(), new MqttV5Properties(null, payload, null, null, null));
        payload[0] = 9;
        message.payload()[0] = 9;
        message.v5Properties().correlationData()[0] = 9;
        assertEquals(1, message.payload()[0]);
        assertEquals(1, message.v5Properties().correlationData()[0]);
    }
}
