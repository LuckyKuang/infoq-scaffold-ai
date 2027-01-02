package cc.infoq.common.mqtt.service;

import cc.infoq.common.mqtt.MqttInboundMessage;
import cc.infoq.common.mqtt.MqttMessageHandler;
import cc.infoq.common.mqtt.MqttProtocol;
import cc.infoq.common.mqtt.MqttProtocolStatus;
import cc.infoq.common.mqtt.config.MqttProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import static cc.infoq.common.mqtt.service.MqttBrokerStub.await;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@Tag("dev")
class MqttInboundMessageDispatcherTest {

    private final MqttProperties properties = new MqttProperties();
    private final List<MqttInboundMessage> received = new CopyOnWriteArrayList<>();
    private MqttPluginMonitor monitor;
    private MqttInboundMessageDispatcher dispatcher;

    @BeforeEach
    void useShortDelay() {
        properties.getConsumeRetry().setInitialDelay(Duration.ofMillis(20));
    }

    @AfterEach
    void close() {
        dispatcher.close();
    }

    private void start(MqttMessageHandler... handlers) {
        monitor = new MqttPluginMonitor(properties);
        dispatcher = new MqttInboundMessageDispatcher(List.of(handlers), monitor, properties.getConsumeRetry());
    }

    private MqttProtocolStatus status() {
        return monitor.status().protocols().get(MqttProtocol.V5);
    }

    private static MqttInboundMessage message(String topic) {
        return new MqttInboundMessage(MqttProtocol.V5, topic, new byte[0], 1, false, false, Instant.now(), null);
    }

    /** 前几次处理失败，之后成功。 */
    private static MqttMessageHandler failing(int times, List<Long> attempts) {
        return message -> {
            attempts.add(System.nanoTime());
            if (attempts.size() <= times) {
                throw new IllegalStateException("handler failure");
            }
        };
    }

    @Test
    @DisplayName("retry: only the failed handler should see the message again, and waits double")
    void failedHandlersAreRetriedUntilTheySucceed() throws Exception {
        List<Long> attempts = new CopyOnWriteArrayList<>();
        start(failing(2, attempts), received::add);
        MqttInboundMessage message = message("device/event");

        dispatcher.dispatch(MqttProtocol.V5, message);

        assertEquals(List.of(message), received, "其他处理器不等待重试");
        await("重试成功", () -> status().consumed() == 2);
        assertEquals(3, attempts.size());
        assertTrue(attempts.get(1) - attempts.get(0) >= Duration.ofMillis(20).toNanos());
        assertTrue(attempts.get(2) - attempts.get(1) >= Duration.ofMillis(40).toNanos());
        assertEquals(List.of(message), received);
        assertEquals(2, status().consumeFailures());
        assertEquals(0, status().consumeAbandoned());
        assertEquals("IllegalStateException", status().lastFailure());
    }

    @Test
    @DisplayName("retry: should run away from the receiving thread and not delay later messages")
    void retriesDoNotBlockLaterMessages() throws Exception {
        List<String> threads = new CopyOnWriteArrayList<>();
        start(message -> {
            threads.add(message.topic() + "@" + Thread.currentThread().getName());
            if (message.topic().equals("bad") && threads.size() == 1) {
                throw new IllegalStateException("handler failure");
            }
        });

        dispatcher.dispatch(MqttProtocol.V5, message("bad"));
        dispatcher.dispatch(MqttProtocol.V5, message("good"));

        String receiver = Thread.currentThread().getName();
        await("重试", () -> threads.size() == 3);
        assertEquals(List.of("bad@" + receiver, "good@" + receiver, "bad@mqtt-consume-retry"), threads);
        assertNotEquals("mqtt-consume-retry", receiver);
    }

    @Test
    @DisplayName("abandon: should stop after the configured number of attempts")
    void messagesAreAbandonedAfterTheLastAttempt() throws Exception {
        List<Long> attempts = new CopyOnWriteArrayList<>();
        start(failing(Integer.MAX_VALUE, attempts));

        dispatcher.dispatch(MqttProtocol.V5, message("device/event"));

        await("放弃", () -> status().consumeAbandoned() == 1);
        Thread.sleep(200);
        assertEquals(3, attempts.size());
        assertEquals(3, status().consumeFailures());
        assertEquals(1, status().consumeAbandoned());
        assertEquals(0, status().consumed());
    }

    @Test
    @DisplayName("abandon: one attempt means no retry")
    void retriesCanBeTurnedOff() throws Exception {
        properties.getConsumeRetry().setMaxAttempts(1);
        List<Long> attempts = new CopyOnWriteArrayList<>();
        start(failing(Integer.MAX_VALUE, attempts));

        dispatcher.dispatch(MqttProtocol.V5, message("device/event"));

        assertEquals(1, status().consumeAbandoned());
        Thread.sleep(100);
        assertEquals(1, attempts.size());
    }

    @Test
    @DisplayName("abandon: should not keep more waiting messages than allowed")
    void waitingMessagesAreLimited() {
        properties.getConsumeRetry().setInitialDelay(Duration.ofHours(1));
        properties.getConsumeRetry().setMaxPending(2);
        start(failing(Integer.MAX_VALUE, new CopyOnWriteArrayList<>()));

        for (int i = 0; i < 3; i++) {
            dispatcher.dispatch(MqttProtocol.V5, message("device/event"));
        }

        assertEquals(3, status().consumeFailures());
        assertEquals(1, status().consumeAbandoned());
    }

    @Test
    @DisplayName("close: waiting messages should be dropped and no new retry accepted")
    void closingStopsRetries() throws Exception {
        List<Long> attempts = new CopyOnWriteArrayList<>();
        start(failing(Integer.MAX_VALUE, attempts));
        dispatcher.dispatch(MqttProtocol.V5, message("device/event"));

        dispatcher.close();
        dispatcher.dispatch(MqttProtocol.V5, message("device/event"));

        assertEquals(1, status().consumeAbandoned());
        Thread.sleep(100);
        assertEquals(2, attempts.size());
    }
}
