package cc.infoq.common.sse.core;

import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.redis.utils.RedisUtils;
import cc.infoq.common.sse.dto.SseMessageDto;
import cc.infoq.common.utils.SpringUtils;
import cn.hutool.core.collection.CollUtil;
import cn.hutool.core.map.MapUtil;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;

/**
 * 管理 Server-Sent Events (SSE) 连接
 *
 * @author Pontus
 */
@Slf4j
public class SseEmitterManager {

    /**
     * 订阅的频道
     */
    private final static String SSE_TOPIC = "global:sse";

    private final static String NODE_ID = UUID.randomUUID().toString();

    private final static Map<Long, Map<String, SseEmitter>> USER_TOKEN_EMITTERS = new ConcurrentHashMap<>();

    static Map<Long, Map<String, SseEmitter>> emitterStore() {
        return USER_TOKEN_EMITTERS;
    }

    public SseEmitterManager() {
        // 定时执行 SSE 心跳检测
        SpringUtils.getBean(ScheduledExecutorService.class)
            .scheduleWithFixedDelay(this::sseMonitor, 60L, 60L, TimeUnit.SECONDS);
    }

    /**
     * 建立与指定用户的 SSE 连接
     *
     * @param userId 用户的唯一标识符，用于区分不同用户的连接
     * @param token  用户的唯一令牌，用于识别具体的连接
     * @return 返回一个 SseEmitter 实例，客户端可以通过该实例接收 SSE 事件
     */
    public SseEmitter connect(Long userId, String token) {
        // 有效期一天，超时后由客户端自动重连
        SseEmitter emitter = new SseEmitter(86400000L);
        // 当 emitter 完成、超时或发生错误时，从映射表中移除对应的连接
        emitter.onCompletion(() -> removeEmitter(userId, token, emitter, false));
        emitter.onTimeout(() -> removeEmitter(userId, token, emitter, true));
        emitter.onError((e) -> removeEmitter(userId, token, emitter, true));

        // 同一用户的登记与移除都在同一把键锁内完成，避免旧连接的完成回调把新连接一起移除
        AtomicReference<SseEmitter> replaced = new AtomicReference<>();
        USER_TOKEN_EMITTERS.compute(userId, (id, existing) -> {
            Map<String, SseEmitter> emitters = existing == null ? new ConcurrentHashMap<>() : existing;
            replaced.set(emitters.put(token, emitter));
            return emitters;
        });
        if (replaced.get() != null) {
            complete(replaced.get());
        }

        try {
            // 向客户端发送一条连接成功的事件
            emitter.send(SseEmitter.event().comment("connected"));
        } catch (IOException e) {
            removeEmitter(userId, token, emitter, false);
            try {
                emitter.completeWithError(e);
            } catch (Exception ex) {
                log.warn("SSE连接初始化清理失败, userId={}", userId, ex);
            }
            log.warn("SSE连接初始化事件发送失败, userId={}", userId, e);
            throw new ServiceException("建立SSE连接失败");
        }
        return emitter;
    }

    /**
     * 断开指定用户的 SSE 连接
     *
     * @param userId 用户的唯一标识符，用于区分不同用户的连接
     * @param token  用户的唯一令牌，用于识别具体的连接
     */
    public void disconnect(Long userId, String token) {
        if (userId == null || token == null) {
            return;
        }
        AtomicReference<SseEmitter> removed = new AtomicReference<>();
        USER_TOKEN_EMITTERS.computeIfPresent(userId, (id, emitters) -> {
            removed.set(emitters.remove(token));
            return emitters.isEmpty() ? null : emitters;
        });
        SseEmitter emitter = removed.get();
        if (emitter == null) {
            return;
        }
        try {
            emitter.send(SseEmitter.event().comment("disconnected"));
        } catch (Exception e) {
            log.warn("SSE断开通知发送失败, userId={}", userId, e);
        }
        complete(emitter);
    }

    /**
     * 应用关闭时主动结束全部连接。SSE 是长期占用的请求，不结束会让 Web 容器的优雅停机一直等到超时
     */
    @EventListener(ContextClosedEvent.class)
    public void closeAll() {
        USER_TOKEN_EMITTERS.forEach((userId, emitters) ->
            emitters.keySet().forEach(token -> disconnect(userId, token)));
    }

    /**
     * SSE 心跳检测，关闭无效连接
     */
    public void sseMonitor() {
        USER_TOKEN_EMITTERS.forEach((userId, emitters) -> emitters.forEach((token, emitter) -> {
            try {
                emitter.send(SseEmitter.event().comment("heartbeat"));
            } catch (Exception ex) {
                // 发送失败说明连接已失效
                log.warn("SSE心跳发送失败, userId={}", userId, ex);
                removeEmitter(userId, token, emitter, true);
            }
        }));
    }

    /**
     * 订阅SSE消息主题，并提供一个消费者函数来处理接收到的消息
     *
     * @param consumer 处理SSE消息的消费者函数
     */
    public void subscribeMessage(Consumer<SseMessageDto> consumer) {
        RedisUtils.subscribe(SSE_TOPIC, SseMessageDto.class, consumer);
    }

    /**
     * 向指定的用户会话发送消息
     *
     * @param userId  要发送消息的用户id
     * @param message 要发送的消息内容
     */
    public void sendMessage(Long userId, String message) {
        sendMessage(userId, message, null, null, 1);
    }

    private void sendMessage(Long userId, String message, String correlationId, Long messageId, int recipients) {
        Map<String, SseEmitter> emitters = USER_TOKEN_EMITTERS.get(userId);
        if (MapUtil.isNotEmpty(emitters)) {
            for (Map.Entry<String, SseEmitter> entry : emitters.entrySet()) {
                try {
                    entry.getValue().send(SseEmitter.event()
                        .name("message")
                        .data(message));
                } catch (Exception e) {
                    log.warn("Push client send failed, correlationId:{}, messageId:{}, recipients:{}, channel:SSE, status:failed, connection:unknown, type:{}",
                        correlationId, messageId, recipients, e.getClass().getSimpleName());
                    removeEmitter(userId, entry.getKey(), entry.getValue(), true);
                }
            }
        }
    }

    /**
     * 本机全用户会话发送消息
     *
     * @param message 要发送的消息内容
     */
    public void sendMessage(String message) {
        for (Long userId : USER_TOKEN_EMITTERS.keySet()) {
            sendMessage(userId, message);
        }
    }

    /**
     * 将已发布消息投递到当前节点持有的 SSE 连接。
     */
    public void sendPublishedMessage(SseMessageDto message) {
        if (message == null) {
            return;
        }
        if (CollUtil.isNotEmpty(message.getUserIds())) {
            message.getUserIds().stream()
                .filter(userId -> userId != null)
                .forEach(userId -> sendMessage(userId, message.getMessage(), message.getCorrelationId(), message.getMessageId(), message.getUserIds().size()));
            return;
        }
        sendMessage(message.getMessage());
    }

    /**
     * 判断消息是否由当前节点发布。
     */
    public boolean isLocalSource(String sourceNodeId) {
        return NODE_ID.equals(sourceNodeId);
    }

    String currentNodeId() {
        return NODE_ID;
    }

    private void removeEmitter(Long userId, String token, SseEmitter emitter, boolean complete) {
        AtomicBoolean removed = new AtomicBoolean();
        USER_TOKEN_EMITTERS.computeIfPresent(userId, (id, emitters) -> {
            removed.set(emitters.remove(token, emitter));
            return emitters.isEmpty() ? null : emitters;
        });
        if (removed.get() && complete) {
            complete(emitter);
        }
    }

    private void complete(SseEmitter emitter) {
        try {
            emitter.complete();
        } catch (Exception e) {
            log.warn("SSE连接关闭失败, type={}", e.getClass().getSimpleName());
        }
    }

    /**
     * 发布SSE订阅消息
     *
     * @param sseMessageDto 要发布的SSE消息对象
     */
    public void publishMessage(SseMessageDto sseMessageDto) {
        SseMessageDto broadcastMessage = new SseMessageDto();
        broadcastMessage.setMessage(sseMessageDto.getMessage());
        broadcastMessage.setUserIds(sseMessageDto.getUserIds());
        broadcastMessage.setSourceNodeId(NODE_ID);
        broadcastMessage.setCorrelationId(sseMessageDto.getCorrelationId());
        broadcastMessage.setMessageId(sseMessageDto.getMessageId());
        RedisUtils.publish(SSE_TOPIC, broadcastMessage, consumer -> {
            log.debug("SSE topic published, recipients:{}", sseMessageDto.getUserIds() == null ? 0 : sseMessageDto.getUserIds().size());
        });
        sendPublishedMessage(broadcastMessage);
    }

    /**
     * 向所有的用户发布订阅的消息(群发)
     *
     * @param message 要发布的消息内容
     */
    public void publishAll(String message) {
        SseMessageDto broadcastMessage = new SseMessageDto();
        broadcastMessage.setMessage(message);
        broadcastMessage.setSourceNodeId(NODE_ID);
        RedisUtils.publish(SSE_TOPIC, broadcastMessage, consumer -> {
            log.debug("SSE broadcast topic published");
        });
        sendPublishedMessage(broadcastMessage);
    }
}
