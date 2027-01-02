package cc.infoq.common.mqtt.service;

import cc.infoq.common.mqtt.MqttInboundMessage;
import cc.infoq.common.mqtt.MqttProtocol;
import cc.infoq.common.mqtt.MqttProtocolStatus;
import cc.infoq.common.mqtt.MqttPublishCommand;
import cc.infoq.common.mqtt.MqttUnavailableException;
import cc.infoq.common.mqtt.MqttV5Properties;
import cc.infoq.common.mqtt.MqttV5UserProperty;
import cc.infoq.common.mqtt.config.MqttProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static cc.infoq.common.mqtt.service.MqttBrokerStub.await;
import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** MQTT 插件与真实网络协议的交互：连接、订阅、收发、断线重连和各种失败。 */
@Tag("dev")
class MqttProtocolTest {

    private final MqttProperties properties = new MqttProperties();
    private final BlockingQueue<MqttInboundMessage> inbox = new LinkedBlockingQueue<>();
    private MqttBrokerStub broker;
    private MqttPluginMonitor monitor;
    private MqttClientRegistry registry;

    @BeforeEach
    void startBroker() throws Exception {
        broker = new MqttBrokerStub();
        properties.setEnabled(true);
    }

    @AfterEach
    void stop() throws Exception {
        if (registry != null) {
            registry.close();
        }
        broker.close();
    }

    private MqttProperties.ProtocolProperties use(MqttProtocol protocol, String... topics) {
        MqttProperties.ProtocolProperties settings = protocol == MqttProtocol.V5 ? properties.getV5() : properties.getV3();
        settings.setEnabled(true);
        settings.setUri(broker.uri());
        settings.setClientId("node-" + protocol);
        settings.setConnectTimeout(Duration.ofSeconds(3));
        settings.setCompletionTimeout(Duration.ofSeconds(3));
        settings.setSubscriptions(List.of(topics));
        return settings;
    }

    private void start() {
        monitor = new MqttPluginMonitor(properties);
        registry = new MqttClientRegistry(properties, monitor, List.of(inbox::add));
    }

    private MqttProtocolStatus status(MqttProtocol protocol) {
        return monitor.status().protocols().get(protocol);
    }

    private static MqttPublishCommand command(MqttProtocol protocol, int qos, boolean retained) {
        return new MqttPublishCommand(protocol, "device/1", "on".getBytes(), qos, retained, null);
    }

    @ParameterizedTest
    @EnumSource(MqttProtocol.class)
    @DisplayName("connect: should sign in, subscribe every topic, publish and receive")
    void fullRoundTrip(MqttProtocol protocol) throws Exception {
        var settings = use(protocol, "device/+", "alarm/#");
        settings.setUsername("infoq");
        settings.setPassword("secret");
        start();

        assertEquals(List.of("node-" + protocol + ":infoq:secret"), broker.connects);
        assertEquals(List.of("device/+", "alarm/#"), broker.subscriptions);
        assertTrue(status(protocol).connected());
        assertEquals(2, status(protocol).subscriptions());

        registry.publish(command(protocol, 1, true));
        registry.publish(command(protocol, 0, false));
        await("发布到达", () -> broker.published.size() == 2);
        assertEquals("on", broker.published.getFirst().text());
        assertEquals(1, broker.published.getFirst().qos());
        assertTrue(broker.published.getFirst().retained());
        assertFalse(broker.published.getLast().retained());
        assertEquals(2, status(protocol).published());

        broker.deliver("device/1", "42", 1, protocol == MqttProtocol.V5 ? new byte[0] : null);
        MqttInboundMessage message = inbox.poll(5, TimeUnit.SECONDS);
        assertNotNull(message);
        assertEquals("device/1", message.topic());
        assertArrayEquals("42".getBytes(), message.payload());
        assertEquals(1, message.qos());
        assertFalse(message.duplicate());
        await("消费计数", () -> status(protocol).consumed() == 1);
    }

    @ParameterizedTest
    @EnumSource(MqttProtocol.class)
    @DisplayName("reconnect: should restore every subscription before reporting ready again")
    void reconnectingRestoresSubscriptions(MqttProtocol protocol) throws Exception {
        use(protocol, "device/+");
        start();
        broker.dropConnections();
        await("重连并恢复订阅", () -> status(protocol).reconnects() == 1);
        assertTrue(status(protocol).connected());
        assertNull(status(protocol).lastFailure());
        assertEquals(List.of("device/+", "device/+"), broker.subscriptions);
        broker.deliver("device/9", "back", 0, protocol == MqttProtocol.V5 ? new byte[0] : null);
        assertEquals("device/9", inbox.poll(5, TimeUnit.SECONDS).topic());
    }

    @ParameterizedTest
    @EnumSource(MqttProtocol.class)
    @DisplayName("reconnect: publishers without subscriptions should recover too")
    void reconnectingWithoutSubscriptions(MqttProtocol protocol) throws Exception {
        use(protocol);
        start();
        broker.dropConnections();
        await("重连", () -> status(protocol).reconnects() == 1);
        registry.publish(command(protocol, 0, false));
        await("发布到达", () -> broker.published.size() == 1);
    }

    @ParameterizedTest
    @EnumSource(MqttProtocol.class)
    @DisplayName("reconnect: should stop pretending to be available when subscriptions cannot be restored")
    void lostSubscriptionsMakeTheClientUnavailable(MqttProtocol protocol) throws Exception {
        use(protocol, "device/+");
        start();
        broker.rejectSubscriptions = true;
        broker.dropConnections();
        await("发现订阅失败", () -> status(protocol).connectionFailures() == 1);
        assertFalse(status(protocol).connected());
        assertEquals("MQTT " + protocol + " is unavailable",
            assertThrows(MqttUnavailableException.class, () -> registry.publish(command(protocol, 0, false))).getMessage());
        await("关闭该协议客户端", () -> broker.openConnections() == 0);
    }

    @ParameterizedTest
    @EnumSource(MqttProtocol.class)
    @DisplayName("subscribe: a topic refused by the broker should not look like a working subscription")
    void refusedTopicsAreNotReady(MqttProtocol protocol) {
        use(protocol, "device/+");
        broker.rejectSubscriptions = true;
        start();
        assertFalse(status(protocol).connected());
        assertEquals(0, status(protocol).subscriptions());
        assertEquals(1, status(protocol).connectionFailures());
        await("关闭该协议客户端", () -> broker.openConnections() == 0);
        properties.setRequired(true);
        assertThrows(MqttUnavailableException.class, this::start);
    }

    @ParameterizedTest
    @EnumSource(MqttProtocol.class)
    @DisplayName("unavailable: refused or unreachable brokers only stop the application when required")
    void unavailableBrokers(MqttProtocol protocol) throws Exception {
        use(protocol, "device/+");
        broker.connectReason = protocol == MqttProtocol.V5 ? 0x87 : 5;
        start();
        assertFalse(status(protocol).connected());
        assertEquals(1, status(protocol).connectionFailures());
        assertEquals(protocol == MqttProtocol.V5 ? "MqttException" : "MqttSecurityException", status(protocol).lastFailure());
        assertEquals("MQTT " + protocol + " is unavailable",
            assertThrows(MqttUnavailableException.class, () -> registry.publish(command(protocol, 0, false))).getMessage());

        properties.setRequired(true);
        assertEquals("MQTT " + protocol + " connection failed", assertThrows(MqttUnavailableException.class, this::start).getMessage());
        broker.close();
        assertEquals("MQTT " + protocol + " connection failed", assertThrows(MqttUnavailableException.class, this::start).getMessage());
    }

    @ParameterizedTest
    @EnumSource(MqttProtocol.class)
    @DisplayName("configuration: clients that cannot be created are reported the same way")
    void brokenAddresses(MqttProtocol protocol) {
        use(protocol).setUri("foo://127.0.0.1");
        start();
        assertEquals("IllegalArgumentException", status(protocol).lastFailure());
        properties.setRequired(true);
        assertEquals("MQTT " + protocol + " client creation failed", assertThrows(MqttUnavailableException.class, this::start).getMessage());
    }

    @Test
    @DisplayName("protocols: one failing protocol should not take the other down")
    void protocolsAreIndependent() throws Exception {
        use(MqttProtocol.V3_1_1).setUri("tcp://127.0.0.1:1");
        use(MqttProtocol.V5, "device/+");
        start();
        assertFalse(status(MqttProtocol.V3_1_1).connected());
        assertTrue(status(MqttProtocol.V5).connected());
        registry.publish(command(MqttProtocol.V5, 1, false));
        await("发布到达", () -> broker.published.size() == 1);
        registry.close();
        registry.close();
        assertThrows(MqttUnavailableException.class, () -> registry.publish(command(MqttProtocol.V5, 1, false)));
    }

    @Test
    @DisplayName("v5: message properties should survive in both directions")
    void v5PropertiesAreMapped() throws Exception {
        use(MqttProtocol.V5, "device/+");
        start();
        // 响应主题 0x08、内容类型 0x03、过期 0x02、关联数据 0x09、用户属性 0x26
        byte[] raw = {0x08, 0, 1, 'r', 0x03, 0, 1, 'j', 0x02, 0, 0, 0, 60, 0x09, 0, 2, 1, 2, 0x26, 0, 1, 'k', 0, 1, 'v'};
        broker.deliver("device/1", "42", 0, raw);
        MqttV5Properties received = inbox.poll(5, TimeUnit.SECONDS).v5Properties();
        assertEquals("r", received.responseTopic());
        assertEquals("j", received.contentType());
        assertEquals(60L, received.messageExpiryIntervalSeconds());
        assertArrayEquals(new byte[]{1, 2}, received.correlationData());
        assertEquals(List.of(new MqttV5UserProperty("k", "v")), received.userProperties());

        registry.publish(new MqttPublishCommand(MqttProtocol.V5, "device/1", new byte[0], 1, false, received));
        await("带属性发布到达", () -> broker.published.size() == 1);
        assertNull(PahoV5MqttClient.fromPahoProperties(null));
    }

    @ParameterizedTest
    @EnumSource(MqttProtocol.class)
    @DisplayName("handlers: failures should be retried without dropping the connection")
    void handlerFailuresAreRetried(MqttProtocol protocol) throws Exception {
        byte[] properties5 = protocol == MqttProtocol.V5 ? new byte[0] : null;
        use(protocol, "device/+");
        properties.getConsumeRetry().setInitialDelay(Duration.ofMillis(200));
        List<String> seen = new CopyOnWriteArrayList<>();
        monitor = new MqttPluginMonitor(properties);
        registry = new MqttClientRegistry(properties, monitor, List.of(message -> {
            seen.add(message.topic());
            if (message.topic().endsWith("bad")) {
                throw new IllegalStateException("broken payload");
            }
        }));
        broker.deliver("device/bad", "x", 0, properties5);
        broker.deliver("device/good", "x", 0, properties5);
        await("重试结束", () -> status(protocol).consumeAbandoned() == 1);
        assertEquals(List.of("device/bad", "device/good", "device/bad", "device/bad"), seen);
        assertEquals(1, status(protocol).consumed());
        assertEquals(3, status(protocol).consumeFailures());
        assertEquals(1, broker.connects.size());
        assertTrue(status(protocol).connected());
    }

    @Test
    @DisplayName("close: waiting retries should not run after the application released its resources")
    void closingDropsWaitingRetries() throws Exception {
        use(MqttProtocol.V5, "device/+");
        properties.getConsumeRetry().setInitialDelay(Duration.ofMillis(300));
        List<String> seen = new CopyOnWriteArrayList<>();
        monitor = new MqttPluginMonitor(properties);
        registry = new MqttClientRegistry(properties, monitor, List.of(message -> {
            seen.add(message.topic());
            throw new IllegalStateException("broken payload");
        }));
        broker.deliver("device/bad", "x", 0, new byte[0]);
        await("第一次处理失败", () -> status(MqttProtocol.V5).consumeFailures() == 1);

        registry.close();

        Thread.sleep(600);
        assertEquals(List.of("device/bad"), seen);
    }
}
