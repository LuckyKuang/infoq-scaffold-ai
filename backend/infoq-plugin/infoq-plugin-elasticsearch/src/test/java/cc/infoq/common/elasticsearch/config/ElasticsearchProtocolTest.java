package cc.infoq.common.elasticsearch.config;

import cc.infoq.common.elasticsearch.ElasticsearchDocument;
import cc.infoq.common.elasticsearch.ElasticsearchIndexDefinition;
import cc.infoq.common.elasticsearch.ElasticsearchOperationException;
import cc.infoq.common.elasticsearch.ElasticsearchOperations;
import cc.infoq.common.elasticsearch.ElasticsearchUnavailableException;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 用本机 HTTP 服务替代 Elasticsearch，验证真正发出的请求和各种响应下插件的状态。 */
@Tag("dev")
class ElasticsearchProtocolTest {

    private final List<String> requests = new CopyOnWriteArrayList<>();
    private final List<String> bodies = new CopyOnWriteArrayList<>();
    private final List<String> credentials = new CopyOnWriteArrayList<>();
    private volatile int pingStatus = 200;
    private volatile int status = 200;
    private volatile String answer = "{\"acknowledged\":true,\"shards_acknowledged\":true,\"index\":\"message-v1\"}";
    private HttpServer server;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            boolean ping = exchange.getRequestMethod().equals("HEAD");
            bodies.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            requests.add(exchange.getRequestMethod() + " " + exchange.getRequestURI().getPath());
            credentials.add(String.valueOf(exchange.getRequestHeaders().getFirst("Authorization")));
            exchange.getResponseHeaders().add("X-Elastic-Product", "Elasticsearch");
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            byte[] content = ping ? new byte[0] : answer.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(ping ? pingStatus : status, ping ? -1 : content.length);
            exchange.getResponseBody().write(content);
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private ApplicationContextRunner application(String... more) {
        return new ApplicationContextRunner().withConfiguration(AutoConfigurations.of(ElasticsearchAutoConfiguration.class))
            .withPropertyValues("infoq.elasticsearch.enabled=true", "infoq.elasticsearch.tls-enabled=false",
                "infoq.elasticsearch.uris=http://127.0.0.1:" + server.getAddress().getPort(),
                "infoq.elasticsearch.connect-timeout=2s", "infoq.elasticsearch.request-timeout=5s")
            .withPropertyValues(more);
    }

    private static ElasticsearchIndexDefinition definition() {
        return new ElasticsearchIndexDefinition("message-v1", Map.of("number_of_shards", "1"),
            Map.of("properties", Map.of("title", Map.of("type", "text"))));
    }

    @Test
    @DisplayName("requests: every operation should reach the documented endpoint")
    void operationsUseTheRestApi() {
        application().run(context -> {
            ElasticsearchOperations operations = context.getBean(ElasticsearchOperations.class);
            operations.createIndex(definition());
            operations.bindAlias("message", "message-v1");
            operations.switchAlias("message", "message-v1", "message-v2");
            operations.deleteIndex("message-v1");
            assertEquals(List.of("HEAD /", "PUT /message-v1", "PUT /message-v1/_alias/message", "POST /_aliases", "DELETE /message-v1"), requests);
            assertTrue(bodies.get(1).contains("\"number_of_shards\":\"1\"") && bodies.get(1).contains("\"type\":\"text\""));
            assertTrue(bodies.get(3).indexOf("\"remove\"") < bodies.get(3).indexOf("\"add\""));
            assertTrue(operations.status().available());
            assertEquals(4, operations.status().successfulOperations());
            assertEquals("null", credentials.getFirst());
        });
    }

    @Test
    @DisplayName("bulk: partial failures must not be reported as success")
    void bulkReportsPartialFailures() {
        application().run(context -> {
            ElasticsearchOperations operations = context.getBean(ElasticsearchOperations.class);
            List<ElasticsearchDocument> documents = List.of(new ElasticsearchDocument("message", "1", Map.of("title", "a")),
                new ElasticsearchDocument("message", "2", Map.of("title", "b")));
            String item = "{\"index\":{\"_index\":\"message\",\"_id\":\"1\",\"status\":201}}";
            answer = "{\"took\":1,\"errors\":false,\"items\":[" + item + "]}";
            operations.bulkIndex(documents);
            assertEquals("POST /_bulk", requests.getLast());
            assertEquals(4, bodies.getLast().strip().lines().count());
            assertTrue(bodies.getLast().contains("\"_id\":\"2\"") && bodies.getLast().contains("{\"title\":\"b\"}"));

            answer = "{\"took\":1,\"errors\":true,\"items\":[" + item
                + ",{\"index\":{\"_index\":\"message\",\"_id\":\"2\",\"status\":400,\"error\":{\"type\":\"mapper_parsing_exception\",\"reason\":\"bad\"}}}]}";
            assertEquals("Elasticsearch bulk operation contains item failures",
                assertThrows(ElasticsearchOperationException.class, () -> operations.bulkIndex(documents)).getMessage());
            assertEquals(1, operations.status().bulkItemFailures());
            assertEquals(1, operations.status().operationFailures());
            assertTrue(operations.status().available());
        });
    }

    @Test
    @DisplayName("errors: a rejected request should keep the connection, a lost server should recover by itself")
    void failuresAndRecovery() {
        application().run(context -> {
            ElasticsearchOperations operations = context.getBean(ElasticsearchOperations.class);
            status = 400;
            answer = "{\"error\":{\"type\":\"resource_already_exists_exception\",\"reason\":\"exists\"},\"status\":400}";
            assertEquals("Elasticsearch operation failed",
                assertThrows(ElasticsearchOperationException.class, () -> operations.createIndex(definition())).getMessage());
            assertTrue(operations.status().available());

            InetSocketAddress address = server.getAddress();
            server.stop(0);
            assertEquals("Elasticsearch operation connection failed",
                assertThrows(ElasticsearchUnavailableException.class, () -> operations.deleteIndex("message-v1")).getMessage());
            assertFalse(operations.status().available());
            assertEquals("Elasticsearch connection failed",
                assertThrows(ElasticsearchUnavailableException.class, () -> operations.deleteIndex("message-v1")).getMessage());

            server = HttpServer.create(address, 0);
            server.createContext("/", exchange -> {
                exchange.getResponseHeaders().add("X-Elastic-Product", "Elasticsearch");
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                boolean ping = exchange.getRequestMethod().equals("HEAD");
                byte[] content = "{\"acknowledged\":true}".getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, ping ? -1 : content.length);
                if (!ping) {
                    exchange.getResponseBody().write(content);
                }
                exchange.close();
            });
            server.start();
            operations.deleteIndex("message-v1");
            assertTrue(operations.status().available());
            assertNull(operations.status().lastFailure());
        });
    }

    @Test
    @DisplayName("startup: an unreachable optional server is used as soon as it is back, a required one stops the application")
    void startupAvailability() {
        pingStatus = 503;
        application().run(context -> {
            ElasticsearchOperations operations = context.getBean(ElasticsearchOperations.class);
            assertFalse(operations.status().available());
            assertEquals(1, operations.status().connectionFailures());
            assertThrows(ElasticsearchUnavailableException.class, () -> operations.deleteIndex("message-v1"));
            pingStatus = 200;
            operations.deleteIndex("message-v1");
            assertTrue(operations.status().available());
            assertTrue(requests.contains("DELETE /message-v1"));
        });
        pingStatus = 404;
        application("infoq.elasticsearch.required=true").run(context -> {
            Throwable cause = context.getStartupFailure();
            while (cause.getCause() != null && !(cause instanceof ElasticsearchUnavailableException)) {
                cause = cause.getCause();
            }
            assertInstanceOf(ElasticsearchUnavailableException.class, cause);
            assertEquals("Elasticsearch client initialization failed", cause.getMessage());
        });
    }

    @Test
    @DisplayName("credentials: should be sent once the server asks for them")
    void credentialsAreSent() throws IOException {
        InetSocketAddress address = server.getAddress();
        server.stop(0);
        server = HttpServer.create(address, 0);
        server.createContext("/", exchange -> {
            String header = exchange.getRequestHeaders().getFirst("Authorization");
            exchange.getResponseHeaders().add("X-Elastic-Product", "Elasticsearch");
            if (header == null) {
                exchange.getResponseHeaders().add("WWW-Authenticate", "Basic realm=\"security\"");
            } else {
                credentials.add(new String(Base64.getDecoder().decode(header.substring("Basic ".length())), StandardCharsets.UTF_8));
            }
            exchange.sendResponseHeaders(header == null ? 401 : 200, -1);
            exchange.close();
        });
        server.start();
        application("infoq.elasticsearch.username=elastic", "infoq.elasticsearch.password=secret").run(context ->
            assertTrue(context.getBean(ElasticsearchOperations.class).status().available()));
        assertEquals(List.of("elastic:secret"), credentials);
    }

    @Test
    @DisplayName("arguments: blank names and empty batches are rejected before any request")
    void argumentsAreChecked() {
        application().run(context -> {
            ElasticsearchOperations operations = context.getBean(ElasticsearchOperations.class);
            for (String blank : new String[]{null, " "}) {
                assertEquals("index must not be blank", assertThrows(IllegalArgumentException.class, () -> operations.deleteIndex(blank)).getMessage());
                assertEquals("alias must not be blank", assertThrows(IllegalArgumentException.class, () -> operations.bindAlias(blank, "a")).getMessage());
                assertEquals("targetIndex must not be blank", assertThrows(IllegalArgumentException.class, () -> operations.switchAlias("a", "b", blank)).getMessage());
            }
            assertThrows(IllegalArgumentException.class, () -> operations.bulkIndex(null));
            assertThrows(IllegalArgumentException.class, () -> operations.bulkIndex(List.of()));
            assertThrows(NullPointerException.class, () -> operations.bulkIndex(Arrays.asList((ElasticsearchDocument) null)));
            assertEquals(List.of("HEAD /"), requests);
        });
    }
}
