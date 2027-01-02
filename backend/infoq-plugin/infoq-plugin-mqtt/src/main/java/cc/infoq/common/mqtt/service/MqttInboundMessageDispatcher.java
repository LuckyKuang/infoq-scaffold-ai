package cc.infoq.common.mqtt.service;

import cc.infoq.common.mqtt.MqttInboundMessage;
import cc.infoq.common.mqtt.MqttMessageHandler;
import cc.infoq.common.mqtt.MqttProtocol;
import cc.infoq.common.mqtt.config.MqttProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * 把收到的消息交给每个处理器；处理失败的在内存中延迟重试，不占用接收线程，其他处理器和后续消息不受影响
 */
final class MqttInboundMessageDispatcher implements AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(MqttInboundMessageDispatcher.class);

    private final List<MqttMessageHandler> handlers;
    private final MqttPluginMonitor monitor;
    private final MqttProperties.ConsumeRetry retry;
    /** 第一次需要重试时才创建线程 */
    private final ScheduledThreadPoolExecutor executor =
        new ScheduledThreadPoolExecutor(1, Thread.ofPlatform().daemon().name("mqtt-consume-retry").factory());

    MqttInboundMessageDispatcher(List<MqttMessageHandler> handlers,
                                 MqttPluginMonitor monitor,
                                 MqttProperties.ConsumeRetry retry) {
        this.handlers = handlers;
        this.monitor = monitor;
        this.retry = retry;
        executor.setExecuteExistingDelayedTasksAfterShutdownPolicy(false);
    }

    void dispatch(MqttProtocol protocol, MqttInboundMessage message) {
        for (MqttMessageHandler handler : handlers) {
            handle(protocol, message, handler, 1);
        }
    }

    /**
     * 异常不能抛给 Paho，否则客户端会断开连接
     */
    private void handle(MqttProtocol protocol, MqttInboundMessage message, MqttMessageHandler handler, int attempt) {
        long startedAt = System.nanoTime();
        try {
            handler.handle(message);
            monitor.consumed(protocol, System.nanoTime() - startedAt);
        } catch (RuntimeException ex) {
            monitor.consumeFailed(protocol, ex, System.nanoTime() - startedAt);
            if (retryLater(protocol, message, handler, attempt)) {
                log.warn("MQTT inbound handler failed and will be retried: protocol={}, topicHash={}, attempt={}/{}, failure={}",
                    protocol, topicHash(message.topic()), attempt, retry.getMaxAttempts(), ex.getClass().getSimpleName());
            } else {
                monitor.consumeAbandoned(protocol);
                log.error("MQTT inbound message abandoned: protocol={}, topicHash={}, attempt={}/{}, failure={}",
                    protocol, topicHash(message.topic()), attempt, retry.getMaxAttempts(), ex.getClass().getSimpleName());
            }
        }
    }

    /**
     * @return 次数已用完、等待重试的消息过多或正在关闭时返回 false
     */
    private boolean retryLater(MqttProtocol protocol, MqttInboundMessage message, MqttMessageHandler handler, int attempt) {
        if (attempt >= retry.getMaxAttempts() || executor.getQueue().size() >= retry.getMaxPending()) {
            return false;
        }
        long delayMillis = retry.getInitialDelay().toMillis() << (attempt - 1);
        try {
            executor.schedule(() -> handle(protocol, message, handler, attempt + 1), delayMillis, TimeUnit.MILLISECONDS);
            return true;
        } catch (RejectedExecutionException closing) {
            return false;
        }
    }

    /**
     * 应先断开客户端再关闭，避免继续收到消息
     */
    @Override
    public void close() {
        int pending = executor.getQueue().size();
        executor.shutdown();
        if (pending > 0) {
            log.warn("MQTT consume retries dropped on shutdown: count={}", pending);
        }
    }

    private static String topicHash(String topic) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(topic.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest, 0, 8);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 is unavailable", ex);
        }
    }
}
