package cc.infoq.common.mqtt.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

@Data
@ConfigurationProperties("infoq.mqtt")
public class MqttProperties {

    private boolean enabled;
    private boolean required;
    private ProtocolProperties v3 = new ProtocolProperties();
    private ProtocolProperties v5 = new ProtocolProperties();
    private ConsumeRetry consumeRetry = new ConsumeRetry();

    /** 消息处理失败后的重试，两个协议共用 */
    @Data
    public static class ConsumeRetry {

        /** 处理次数上限，包括第一次；1 表示不重试 */
        private int maxAttempts = 3;
        /** 第一次重试前的等待时间，之后每次加倍 */
        private Duration initialDelay = Duration.ofSeconds(1);
        /** 等待重试的消息数量上限，超过后新的失败消息不再重试 */
        private int maxPending = 1000;
    }

    @Data
    public static class ProtocolProperties {

        private boolean enabled;
        private String uri;
        private String clientId;
        private String username;
        private String password;
        private boolean tlsEnabled;
        private int qos = 1;
        private boolean automaticReconnect = true;
        private Duration connectTimeout = Duration.ofSeconds(10);
        private Duration completionTimeout = Duration.ofSeconds(10);
        private List<String> subscriptions = new ArrayList<>();
    }
}
