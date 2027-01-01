package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import org.junit.jupiter.api.Test;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/** 依据 docs/specs/notification 与 auth：实时通道认证、公告推送、登录欢迎消息和主动断开。 */
class RealtimeTest extends BlackboxCase {

    /** 一条真实的 SSE 长连接，逐行收集服务端输出。 */
    private final class Stream implements AutoCloseable {
        private final BlockingQueue<String> lines = new LinkedBlockingQueue<>();
        private final HttpClient http = HttpClient.newHttpClient();
        private final HttpResponse<java.io.InputStream> response;

        private Stream(String token) throws Exception {
            response = http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/resource/sse?clientid=" + Api.PC_CLIENT))
                .header("Authorization", "Bearer " + token).build(), HttpResponse.BodyHandlers.ofInputStream());
            Thread.ofVirtual().start(() -> {
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(response.body(), StandardCharsets.UTF_8))) {
                    for (String line = reader.readLine(); line != null; line = reader.readLine()) {
                        if (!line.isBlank()) {
                            lines.add(line);
                        }
                    }
                } catch (java.io.IOException ignored) {
                    // 连接关闭
                }
                lines.add("<closed>");
            });
            assertThat(next(5)).isEqualTo(":connected");
        }

        private String next(long seconds) throws InterruptedException {
            return lines.poll(seconds, TimeUnit.SECONDS);
        }

        @Override
        public void close() {
            http.shutdownNow();
        }
    }

    @Test
    void noticesReachConnectedRecipientsWithAPreciseMessageId() throws Exception {
        accounts.user(8801L, "alice", 103L);
        accounts.user(8802L, "bob", 103L);
        jdbc.update("update sys_user set status = '1' where user_id = 8802");
        try (Stream alice = new Stream(accounts.token(8801L)); Stream bob = new Stream(accounts.token(8802L))) {
            ok(admin.post("/system/notice", Map.of("noticeTitle", "停机", "noticeType", "1", "noticeContent", "内容", "status", "0")));
            assertThat(alice.next(5)).isEqualTo("event:message");
            String payload = alice.next(5);
            Long id = value("select message_id from sys_message", Long.class);
            assertThat(payload).startsWith("data:").contains("\"type\":\"message\"").contains("\"messageId\":\"" + id + "\"").doesNotContain("停机").doesNotContain("内容");
            assertThat(bob.next(1)).isNull();
        }
    }

    @Test
    void failedPublishingPushesNothing() throws Exception {
        accounts.user(8801L, "alice", 103L);
        try (Stream alice = new Stream(accounts.token(8801L))) {
            jdbc.execute("alter table sys_message_recipient rename to sys_message_recipient_away");
            try {
                assertThat(admin.post("/system/notice", Map.of("noticeTitle", "停机", "noticeType", "1", "noticeContent", "内容", "status", "0")).code()).isNotEqualTo(200);
            } finally {
                jdbc.execute("alter table sys_message_recipient_away rename to sys_message_recipient");
            }
            assertThat(count("select count(*) from sys_notice where notice_title = '停机'")).isZero();
            assertThat(count("select count(*) from sys_message")).isZero();
            assertThat(alice.next(1)).isNull();
        }
    }

    @Test
    void loginIsGreetedAboutFiveSecondsLater() throws Exception {
        accounts.user(8801L, "alice", 103L);
        try (Stream alice = new Stream(accounts.token(8801L))) {
            long start = System.nanoTime();
            ok(login(password("alice", "admin123")));
            assertThat(alice.next(8)).isEqualTo("event:message");
            assertThat(Duration.ofNanos(System.nanoTime() - start)).isBetween(Duration.ofMillis(4500), Duration.ofSeconds(8));
            assertThat(alice.next(1)).contains("好，欢迎登录 infoq-scaffold-backend 后台管理系统");
        }
    }

    @Test
    void reconnectingReplacesAndClosingEndsTheStream() throws Exception {
        accounts.user(8801L, "alice", 103L);
        String token = accounts.token(8801L);
        try (Stream first = new Stream(token); Stream second = new Stream(token)) {
            assertThat(first.next(5)).isEqualTo("<closed>");
            ok(anonymous.bearer(token).get("/resource/sse/close"));
            assertThat(second.next(5)).isEqualTo(":disconnected");
            assertThat(second.next(5)).isEqualTo("<closed>");
            ok(anonymous.bearer(token).get("/resource/sse/close"));
        }
    }

    @Test
    void streamRequiresAValidTokenAndMatchingClient() {
        String token = accounts.admin();
        assertThat(anonymous.get("/resource/sse").text()).doesNotContain(":connected");
        assertThat(anonymous.bearer("forged").get("/resource/sse").text()).doesNotContain(":connected");
        assertThat(anonymous.header("clientid", APP_CLIENT).bearer(token).get("/resource/sse").text()).doesNotContain(":connected");
        assertThat(anonymous.get("/resource/sse/close").status()).isEqualTo(401);
    }

    @Test
    void repeatedSubmissionsAreRejectedPerUserForFiveSeconds() {
        Map<String, Object> post = Map.of("deptId", 103, "postCode", "qa", "postName", "测试岗", "postSort", 1, "status", "0");
        ok(admin.post("/system/post", post));
        rejected(admin.post("/system/post", post), "不允许重复提交");
        redis.advance(Duration.ofSeconds(6));
        rejected(admin.post("/system/post", post), "岗位名称已存在");
        rejected(admin.post("/system/post", post), "岗位名称已存在");
        rejected(as("system:post:add").post("/system/post", post), "岗位名称已存在");
    }

    @Test
    void helpersReachEveryoneAndReportOutages() throws Exception {
        accounts.user(8801L, "alice", 103L);
        try (Stream alice = new Stream(accounts.token(8801L))) {
            cc.infoq.system.support.plugin.OptionalSseHelper.publishAll("系统维护");
            assertThat(alice.next(5)).isEqualTo("event:message");
            assertThat(alice.next(5)).isEqualTo("data: 系统维护");
        }
        redis.failAllCommands();
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> cc.infoq.system.support.plugin.OptionalSseHelper.publishAll("x")).hasMessageStartingWith("SSE全量消息推送失败");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> cc.infoq.system.support.plugin.OptionalSseHelper.publishToUsers(java.util.List.of(8801L), "x")).hasMessageStartingWith("SSE消息推送失败");
        redis.recover();
    }

    @Test
    void shutdownEndsOpenPagesImmediately() throws Exception {
        accounts.user(8801L, "alice", 103L);
        try (Stream alice = new Stream(accounts.token(8801L))) {
            context.getBean(cc.infoq.common.sse.core.SseEmitterManager.class).closeAll();
            assertThat(alice.next(5)).isEqualTo(":disconnected");
            assertThat(alice.next(5)).as("连接不结束会让优雅停机一直等到超时").isEqualTo("<closed>");
        }
    }
}
