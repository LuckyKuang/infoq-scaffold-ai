package cc.infoq.common.mqtt.service;

import cc.infoq.common.mqtt.MqttProtocol;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

final class MqttReconnectFailureHandler {

    private static final Logger log = LoggerFactory.getLogger(MqttReconnectFailureHandler.class);

    private MqttReconnectFailureHandler() {
    }

    static void closeUnavailableClient(MqttProtocol protocol,
                                       MqttProtocolClient client,
                                       MqttPluginMonitor monitor,
                                       Throwable failure) {
        monitor.connectionFailed(protocol, failure);
        // 订阅结果由 Paho 的回调线程通知，而 Paho 禁止在回调线程里断开连接
        Thread.ofVirtual().name("mqtt-close-" + protocol).start(() -> {
            try {
                client.close();
            } catch (Exception closeFailure) {
                log.warn("MQTT {} close after reconnect subscription failure: {}", protocol,
                    closeFailure.getClass().getSimpleName());
            }
        });
    }
}
