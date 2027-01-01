package cc.infoq.blackbox.support;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/** 面向真实 HTTP 端口的最小客户端，只表达请求与响应，不了解任何内部实现。 */
public final class Api {

    public static final String PC_CLIENT = "e5cd7e4891bf95d1d19206ce24a7b32e";
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    private final String baseUrl;
    /** 与前端约定的接口加密密钥对：客户端用公钥加密 AES 密钥，服务端用私钥解密。 */
    private static final String REQUEST_PRIVATE_KEY = "MIIBVAIBADANBgkqhkiG9w0BAQEFAASCAT4wggE6AgEAAkEAqhHyZfSsYourNxaY7Nt+PrgrxkiA50efORdI5U5lsW79MmFnusUA355oaSXcLhu5xxB3"
        + "8SMSyP2KvuKNPuH3owIDAQABAkAfoiLyL+Z4lf4Myxk6xUDgLaWGximj20CUf+5BKKnlrK+Ed8gAkM0HqoTt2UZwA5E2MzS4EI2gjfQhz5X28uqxAiEA3wNF"
        + "xfrCZlSZHb0gn2zDpWowcSxQAgiCstxGUoOqlW8CIQDDOerGKH5OmCJ4Z21v+F25WaHYPxCFMvwxpcw99EcvDQIgIdhDTIqD2jfYjPTY8Jj3EDGPbH2HHuff"
        + "vflECt3Ek60CIQCFRlCkHpi7hthhYhovyloRYsM+IS9h/0BzlEAuO0ktMQIgSPT3aFAgJYwKpqRYKlLDVcflZFCKY7u3UP8iWi1Qw0Y=";

    private final Map<String, String> headers = new LinkedHashMap<>();
    private boolean encrypted;

    public Api(int port) {
        this.baseUrl = "http://127.0.0.1:" + port;
        headers.put("clientid", PC_CLIENT);
    }

    private Api(Api source) {
        this.baseUrl = source.baseUrl;
        this.headers.putAll(source.headers);
        this.encrypted = source.encrypted;
    }

    /** 按接口加密约定提交 JSON：随机 AES 密钥加密正文，RSA 公钥加密该密钥并放入 encrypt-key 头。 */
    public Api encrypted() {
        Api copy = new Api(this);
        copy.encrypted = true;
        return copy;
    }

    public Api header(String name, String value) {
        Api copy = new Api(this);
        if (value == null) {
            copy.headers.remove(name);
        } else {
            copy.headers.put(name, value);
        }
        return copy;
    }

    public Api bearer(String token) {
        return header("Authorization", token == null ? null : "Bearer " + token);
    }

    public Reply get(String path) {
        return send("GET", path, null, null);
    }

    public Reply delete(String path) {
        return send("DELETE", path, null, null);
    }

    public Reply post(String path, Object body) {
        return json("POST", path, body);
    }

    public Reply put(String path, Object body) {
        return json("PUT", path, body);
    }

    public Reply json(String method, String path, Object body) {
        byte[] content = body == null ? null
            : (body instanceof String text ? text : JSON.writeValueAsString(body)).getBytes(StandardCharsets.UTF_8);
        if (!encrypted || content == null) {
            return send(method, path, "application/json", content);
        }
        byte[] key = java.util.UUID.randomUUID().toString().replace("-", "").getBytes(StandardCharsets.US_ASCII);
        var base64 = java.util.Base64.getEncoder();
        String envelope = base64.encodeToString(cipher("RSA/ECB/PKCS1Padding", requestPublicKey(), base64.encode(key)));
        byte[] payload = base64.encode(cipher("AES/ECB/PKCS5Padding", new javax.crypto.spec.SecretKeySpec(key, "AES"), content));
        return header("encrypt-key", envelope).send(method, path, "application/json", payload);
    }

    private static byte[] cipher(String algorithm, java.security.Key key, byte[] content) {
        try {
            var cipher = javax.crypto.Cipher.getInstance(algorithm);
            cipher.init(javax.crypto.Cipher.ENCRYPT_MODE, key);
            return cipher.doFinal(content);
        } catch (java.security.GeneralSecurityException e) {
            throw new AssertionError(e);
        }
    }

    private static java.security.Key requestPublicKey() {
        try {
            var factory = java.security.KeyFactory.getInstance("RSA");
            var secret = (java.security.interfaces.RSAPrivateCrtKey) factory.generatePrivate(
                new java.security.spec.PKCS8EncodedKeySpec(java.util.Base64.getDecoder().decode(REQUEST_PRIVATE_KEY)));
            return factory.generatePublic(new java.security.spec.RSAPublicKeySpec(secret.getModulus(), secret.getPublicExponent()));
        } catch (java.security.GeneralSecurityException e) {
            throw new AssertionError(e);
        }
    }

    public Reply upload(String method, String path, String field, String fileName, String contentType, byte[] content) {
        String boundary = "----blackbox-boundary";
        var body = new java.io.ByteArrayOutputStream();
        body.writeBytes(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + field + "\"; filename=\"" + fileName
            + "\"\r\nContent-Type: " + contentType + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.writeBytes(content);
        body.writeBytes(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        return send(method, path, "multipart/form-data; boundary=" + boundary, body.toByteArray());
    }

    public Reply send(String method, String path, String contentType, byte[] body) {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(baseUrl + path.replace(" ", "%20")))
            .timeout(Duration.ofSeconds(20))
            .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(body));
        headers.forEach(request::header);
        if (contentType != null) {
            request.header("Content-Type", contentType);
        }
        try {
            return new Reply(HTTP.send(request.build(), HttpResponse.BodyHandlers.ofByteArray()));
        } catch (IOException e) {
            throw new AssertionError(method + " " + path + " failed", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AssertionError(e);
        }
    }

    /** 一次 HTTP 响应。业务码沿用项目约定：HTTP 状态之外，响应体 code 为 200 才表示成功。 */
    public record Reply(HttpResponse<byte[]> raw) {

        public int status() {
            return raw.statusCode();
        }

        public String text() {
            return new String(raw.body(), StandardCharsets.UTF_8);
        }

        public JsonNode body() {
            return JSON.readTree(raw.body());
        }

        public int code() {
            return body().path("code").asInt(-1);
        }

        public String msg() {
            return body().path("msg").asString("");
        }

        public JsonNode data() {
            return body().path("data");
        }

        public JsonNode rows() {
            return body().path("rows");
        }

        public long total() {
            return body().path("total").asLong(-1);
        }

        @Override
        public String toString() {
            return status() + " " + text();
        }
    }
}
