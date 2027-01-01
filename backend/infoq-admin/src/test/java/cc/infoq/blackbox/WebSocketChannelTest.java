package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.common.websocket.dto.WebSocketMessageDto;
import cc.infoq.common.websocket.utils.WebSocketClusterUtils;
import cc.infoq.common.websocket.utils.WebSocketUtils;
import org.junit.jupiter.api.Test;
import org.redisson.api.RSet;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** WebSocket 通道：握手认证、只投递给本人、多端同时收到，以及集群节点登记的维护。 */
class WebSocketChannelTest extends BlackboxCase {

    private static final String USER_NODES = "global:websocket:user:nodes:";
    private static final String NODE_USERS = "global:websocket:node:users:";

    /** 一条真实的 WebSocket 连接。 */
    private final class Page implements WebSocket.Listener, AutoCloseable {
        private final BlockingQueue<String> messages = new LinkedBlockingQueue<>();
        private final HttpClient http = HttpClient.newHttpClient();
        private final WebSocket socket;

        private Page(String token, String clientId) {
            WebSocket.Builder builder = http.newWebSocketBuilder();
            if (token != null) {
                builder.header("Authorization", "Bearer " + token);
            }
            socket = builder.buildAsync(URI.create("ws://127.0.0.1:" + port + "/resource/websocket" + (clientId == null ? "" : "?clientid=" + clientId)), this).join();
        }

        private Page(String token) {
            this(token, Api.PC_CLIENT);
        }

        @Override
        public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
            messages.add(data.toString());
            webSocket.request(1);
            return null;
        }

        private String next() throws InterruptedException {
            return messages.poll(5, TimeUnit.SECONDS);
        }

        private void leave() {
            socket.sendClose(WebSocket.NORMAL_CLOSURE, "").join();
        }

        @Override
        public void close() {
            http.shutdownNow();
        }
    }

    private static WebSocketMessageDto message(String text, Long... users) {
        WebSocketMessageDto message = new WebSocketMessageDto();
        message.setMessage(text);
        message.setSessionKeys(java.util.Arrays.asList(users));
        return message;
    }

    private RSet<String> registry(long userId) {
        return redis.client().getSet(USER_NODES + userId);
    }

    private Set<String> nodesOf(long userId) {
        return registry(userId).readAll();
    }

    private static void eventually(java.util.function.BooleanSupplier condition) throws InterruptedException {
        for (int i = 0; i < 500 && !condition.getAsBoolean(); i++) {
            Thread.sleep(10);
        }
        assertThat(condition.getAsBoolean()).isTrue();
    }

    @Test
    void handshakesNeedAValidTokenOfTheSameClient() {
        accounts.user(8801L, "alice", 103L);
        String token = accounts.token(8801L);
        assertThatThrownBy(() -> new Page(null)).isInstanceOf(CompletionException.class);
        assertThatThrownBy(() -> new Page("not-a-token")).isInstanceOf(CompletionException.class);
        assertThatThrownBy(() -> new Page(token, null)).isInstanceOf(CompletionException.class);
        assertThatThrownBy(() -> new Page(token, APP_CLIENT)).isInstanceOf(CompletionException.class);
        assertThat(nodesOf(8801L)).isEmpty();
    }

    @Test
    void messagesReachEveryPageOfTheAddressedUserOnly() throws Exception {
        accounts.user(8801L, "alice", 103L);
        accounts.user(8802L, "bob", 103L);
        try (Page desktop = new Page(accounts.token(8801L)); Page phone = new Page(accounts.token(8801L)); Page bob = new Page(accounts.token(8802L))) {
            eventually(() -> nodesOf(8801L).size() == 1 && nodesOf(8802L).size() == 1
                && cc.infoq.common.websocket.holder.WebSocketSessionHolder.sessionCount(8801L) == 2);
            assertThat(WebSocketUtils.publishMessage(message("hello", 8801L, 8801L, null, 9999L))).isEqualTo(1);
            assertThat(desktop.next()).isEqualTo("hello");
            assertThat(phone.next()).isEqualTo("hello");

            desktop.socket.sendText("echo", true).join();
            assertThat(desktop.next()).isEqualTo("echo");
            assertThat(phone.next()).isEqualTo("echo");
            assertThat(bob.messages).isEmpty();

            WebSocketUtils.publishAll("everyone");
            assertThat(desktop.next()).isEqualTo("everyone");
            assertThat(bob.next()).isEqualTo("everyone");

            desktop.leave();
            eventually(() -> cc.infoq.common.websocket.holder.WebSocketSessionHolder.sessionCount(8801L) == 1);
            assertThat(WebSocketUtils.publishMessage(message("still here", 8801L))).isEqualTo(1);
            assertThat(phone.next()).isEqualTo("everyone");
            assertThat(phone.next()).isEqualTo("still here");
            phone.leave();
            eventually(() -> nodesOf(8801L).isEmpty());
            assertThat(WebSocketUtils.publishMessage(message("nobody", 8801L))).isZero();
            assertThat(WebSocketUtils.publishMessage(message("nobody", (Long) null))).isZero();
            assertThat(WebSocketUtils.publishMessage(new WebSocketMessageDto())).isZero();
        }
    }

    @Test
    void noticesArriveOnTheWebSocketToo() throws Exception {
        accounts.user(8801L, "alice", 103L);
        try (Page alice = new Page(accounts.token(8801L))) {
            eventually(() -> nodesOf(8801L).size() == 1);
            ok(admin.post("/system/notice", Map.of("noticeTitle", "停机", "noticeType", "1", "noticeContent", "内容", "status", "0")));
            Long id = value("select message_id from sys_message", Long.class);
            assertThat(alice.next()).contains("\"messageId\":\"" + id + "\"").doesNotContain("停机");
        }
    }

    @Test
    void registrationsOfDeadNodesAreForgotten() throws Exception {
        accounts.user(8801L, "alice", 103L);
        try (Page alice = new Page(accounts.token(8801L))) {
            eventually(() -> nodesOf(8801L).size() == 1);
            String here = WebSocketClusterUtils.currentNodeId();
            registry(8801L).add("dead");
            registry(8802L).add("dead");
            assertThat(WebSocketUtils.publishMessage(message("x", 8801L, 8802L))).isEqualTo(1);
            assertThat(nodesOf(8801L)).containsExactly(here);
            assertThat(nodesOf(8802L)).isEmpty();

            registry(8802L).add("dead");
            redis.client().<Object>getSet(NODE_USERS + "dead").addAll(List.of("8802", "broken"));
            WebSocketClusterUtils.cleanupStaleNodeRegistrations();
            assertThat(nodesOf(8802L)).isEmpty();
            assertThat(redis.keys().stream().filter(key -> key.startsWith(NODE_USERS))).containsExactly(NODE_USERS + here);

            // Redis 数据丢失后由心跳补登记；本机已离线的用户同时清掉
            registry(8801L).delete();
            redis.client().<Object>getSet(NODE_USERS + here).add("8803");
            registry(8803L).add(here);
            WebSocketClusterUtils.syncCurrentNodeUsers();
            assertThat(nodesOf(8801L)).containsExactly(here);
            assertThat(nodesOf(8803L)).isEmpty();
            assertThat(redis.client().<Object>getSet(NODE_USERS + here).readAll()).containsExactly("8801");

            WebSocketClusterUtils.unregisterCurrentNode();
            assertThat(WebSocketUtils.publishMessage(message("x", 8801L))).isZero();
            WebSocketClusterUtils.refreshNodeHeartbeat();
        }
    }
}
