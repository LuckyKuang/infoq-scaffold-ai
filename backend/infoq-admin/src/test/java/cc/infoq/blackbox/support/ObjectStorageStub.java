package cc.infoq.blackbox.support;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;

/** 本机 S3 协议替身：只实现单对象 PUT、GET、DELETE，真实走 AWS SDK 的网络请求。 */
public final class ObjectStorageStub implements AutoCloseable {

    private final HttpServer server;
    public final Map<String, byte[]> objects = new ConcurrentHashMap<>();
    public final Map<String, String> contentTypes = new ConcurrentHashMap<>();
    public volatile boolean failing;

    public ObjectStorageStub() {
        try {
            server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        } catch (IOException e) {
            throw new AssertionError(e);
        }
        server.setExecutor(Executors.newCachedThreadPool(runnable -> {
            Thread thread = new Thread(runnable, "object-storage-stub");
            thread.setDaemon(true);
            return thread;
        }));
        server.createContext("/", this::handle);
        server.start();
    }

    public String endpoint() {
        return "127.0.0.1:" + server.getAddress().getPort();
    }

    private void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            byte[] body = exchange.getRequestBody().readAllBytes();
            String key = exchange.getRequestURI().getPath();
            if (failing) {
                byte[] error = "<Error><Code>AccessDenied</Code><Message>denied</Message></Error>".getBytes();
                exchange.sendResponseHeaders(403, error.length);
                exchange.getResponseBody().write(error);
                return;
            }
            switch (exchange.getRequestMethod()) {
                case "PUT" -> {
                    String encoding = exchange.getRequestHeaders().getFirst("Content-Encoding");
                    objects.put(key, encoding != null && encoding.contains("aws-chunked") ? dechunk(body) : body);
                    contentTypes.put(key, String.valueOf(exchange.getRequestHeaders().getFirst("Content-Type")));
                    exchange.getResponseHeaders().set("ETag", "\"etag\"");
                    exchange.sendResponseHeaders(200, -1);
                }
                case "GET" -> {
                    byte[] content = objects.get(key);
                    if (content == null) {
                        byte[] error = "<Error><Code>NoSuchKey</Code><Message>missing</Message></Error>".getBytes();
                        exchange.sendResponseHeaders(404, error.length);
                        exchange.getResponseBody().write(error);
                        return;
                    }
                    exchange.getResponseHeaders().set("ETag", "\"etag\"");
                    exchange.sendResponseHeaders(200, content.length);
                    exchange.getResponseBody().write(content);
                }
                case "DELETE" -> {
                    objects.remove(key);
                    exchange.sendResponseHeaders(204, -1);
                }
                default -> exchange.sendResponseHeaders(405, -1);
            }
        }
    }

    private static byte[] dechunk(byte[] body) throws IOException {
        ByteArrayInputStream input = new ByteArrayInputStream(body);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        while (true) {
            StringBuilder line = new StringBuilder();
            for (int c = input.read(); c >= 0 && c != '\n'; c = input.read()) {
                line.append((char) c);
            }
            int size = Integer.parseInt(line.toString().trim().split(";")[0], 16);
            if (size == 0) {
                return output.toByteArray();
            }
            output.write(input.readNBytes(size));
            input.readNBytes(2);
        }
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
