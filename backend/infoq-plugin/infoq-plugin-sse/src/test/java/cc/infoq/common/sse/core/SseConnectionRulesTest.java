package cc.infoq.common.sse.core;

import cc.infoq.common.sse.dto.SseMessageDto;
import cc.infoq.common.utils.SpringUtils;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledExecutorService;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

/** SSE 连接登记规则：刷新页面不丢消息，失效连接及时清理，应用关闭时不拖住优雅停机。 */
@Tag("dev")
class SseConnectionRulesTest {

    /** 记录收到的内容，可模拟网络已断开。 */
    private static class Connection extends SseEmitter {
        private final List<String> received = new ArrayList<>();
        private boolean broken;
        private boolean closed;

        @Override
        public void send(SseEventBuilder builder) throws IOException {
            if (broken) {
                throw new IOException("broken pipe");
            }
            received.add(builder.build().stream().map(part -> String.valueOf(part.getData())).collect(Collectors.joining()));
        }

        @Override
        public void complete() {
            closed = true;
            if (broken) {
                throw new IllegalStateException("already completed");
            }
        }
    }

    private AnnotationConfigApplicationContext context;
    private SseEmitterManager manager;

    @BeforeEach
    void start() {
        GenericApplicationContext services = new GenericApplicationContext();
        services.registerBean(ScheduledExecutorService.class, () -> mock(ScheduledExecutorService.class));
        services.refresh();
        new SpringUtils().setApplicationContext(services);
        context = new AnnotationConfigApplicationContext();
        context.registerBean(SseEmitterManager.class);
        context.refresh();
        manager = context.getBean(SseEmitterManager.class);
    }

    @AfterEach
    void stop() {
        context.close();
        SseEmitterManager.emitterStore().clear();
    }

    private Connection connection(long userId, String token) {
        Connection connection = new Connection();
        SseEmitterManager.emitterStore().computeIfAbsent(userId, key -> new ConcurrentHashMap<>()).put(token, connection);
        return connection;
    }

    @Test
    @DisplayName("reconnect: the new connection should stay reachable when the old one finishes meanwhile")
    void reconnectingNeverOrphansTheNewConnection() {
        SseEmitter old = new SseEmitter() {
            @Override
            public void complete() {
                ReflectionTestUtils.invokeMethod(manager, "removeEmitter", 20L, "token", this, false);
            }
        };
        SseEmitterManager.emitterStore().computeIfAbsent(20L, key -> new ConcurrentHashMap<>()).put("token", old);

        SseEmitter current = manager.connect(20L, "token");

        assertEquals(current, SseEmitterManager.emitterStore().get(20L).get("token"));
    }

    @Test
    @DisplayName("shutdown: every open connection should be finished as soon as the application closes")
    void shutdownFinishesEveryConnection() {
        Connection first = connection(20L, "a");
        Connection second = connection(20L, "b");
        Connection broken = connection(21L, "c");
        broken.broken = true;

        context.close();

        assertTrue(first.closed && second.closed && broken.closed);
        assertTrue(SseEmitterManager.emitterStore().isEmpty());
    }

    @Test
    @DisplayName("heartbeat: every connection gets the same single comment and dead ones are forgotten")
    void heartbeatsAreIndependent() {
        Connection first = connection(20L, "a");
        Connection second = connection(20L, "b");
        Connection dead = connection(20L, "c");
        Connection last = connection(21L, "d");
        dead.broken = true;
        last.broken = true;

        manager.sseMonitor();

        assertEquals(List.of(":heartbeat\n\n"), first.received);
        assertEquals(List.of(":heartbeat\n\n"), second.received);
        assertTrue(dead.closed && last.closed);
        assertEquals(List.of(20L), List.copyOf(SseEmitterManager.emitterStore().keySet()));
        assertFalse(SseEmitterManager.emitterStore().get(20L).containsKey("c"));
    }

    @Test
    @DisplayName("messages: should reach exactly the addressed users and survive broken connections")
    void messagesReachTheirRecipients() {
        Connection alice = connection(20L, "a");
        Connection tablet = connection(20L, "b");
        Connection bob = connection(21L, "c");
        tablet.broken = true;
        SseMessageDto message = new SseMessageDto();
        message.setMessage("hello");
        message.setUserIds(Arrays.asList(20L, null, 99L));

        manager.sendPublishedMessage(message);
        manager.sendPublishedMessage(null);

        assertEquals(List.of("event:message\ndata: hello\n\n"), alice.received);
        assertTrue(bob.received.isEmpty());
        assertTrue(tablet.closed);
        message.setUserIds(List.of());
        manager.sendPublishedMessage(message);
        message.setUserIds(null);
        manager.sendPublishedMessage(message);
        assertEquals(2, bob.received.size());
        assertEquals(3, alice.received.size());
    }

    @Test
    @DisplayName("disconnect: only the named connection is closed, unknown ones are ignored")
    void disconnectingIsPrecise() {
        Connection alice = connection(20L, "a");
        Connection tablet = connection(20L, "b");
        manager.disconnect(20L, "missing");
        manager.disconnect(99L, "a");
        manager.disconnect(null, "a");
        manager.disconnect(20L, null);
        assertFalse(alice.closed || tablet.closed);
        manager.disconnect(20L, "a");
        assertTrue(alice.closed);
        assertEquals(List.of(":disconnected\n\n"), alice.received);
        assertFalse(tablet.closed);
        tablet.broken = true;
        assertDoesNotThrow(() -> manager.disconnect(20L, "b"));
        assertTrue(SseEmitterManager.emitterStore().isEmpty());
    }
}
