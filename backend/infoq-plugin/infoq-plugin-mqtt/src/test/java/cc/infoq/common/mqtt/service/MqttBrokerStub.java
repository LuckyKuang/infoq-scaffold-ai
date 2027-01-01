package cc.infoq.common.mqtt.service;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

/** 最小的 MQTT 3.1.1 / 5 服务端：只实现测试用到的报文，让客户端走真实网络协议。 */
final class MqttBrokerStub implements AutoCloseable {

    record Published(String topic, byte[] payload, int qos, boolean retained) {
        String text() {
            return new String(payload, StandardCharsets.UTF_8);
        }
    }

    final List<String> connects = new CopyOnWriteArrayList<>();
    final List<String> subscriptions = new CopyOnWriteArrayList<>();
    final List<Published> published = new CopyOnWriteArrayList<>();
    private final List<Socket> sockets = new CopyOnWriteArrayList<>();
    private final ServerSocket server;
    volatile int connectReason;
    volatile boolean rejectSubscriptions;

    MqttBrokerStub() throws IOException {
        server = new ServerSocket(0);
        Thread.ofVirtual().start(() -> {
            while (!server.isClosed()) {
                try {
                    Socket socket = server.accept();
                    sockets.add(socket);
                    Thread.ofVirtual().start(() -> serve(socket));
                } catch (IOException closed) {
                    return;
                }
            }
        });
    }

    String uri() {
        return "tcp://127.0.0.1:" + server.getLocalPort();
    }

    private void serve(Socket socket) {
        int version = 4;
        try (socket) {
            DataInputStream in = new DataInputStream(socket.getInputStream());
            while (true) {
                int header = in.readUnsignedByte();
                byte[] body = new byte[remainingLength(in)];
                in.readFully(body);
                DataInputStream packet = new DataInputStream(new java.io.ByteArrayInputStream(body));
                switch (header >> 4) {
                    case 1 -> {
                        packet.readUTF();
                        version = packet.readUnsignedByte();
                        int flags = packet.readUnsignedByte();
                        packet.readUnsignedShort();
                        skipProperties(packet, version);
                        connects.add(packet.readUTF() + ((flags & 0x80) != 0 ? ":" + packet.readUTF() : "") + ((flags & 0x40) != 0 ? ":" + packet.readUTF() : ""));
                        send(socket, 0x20, version == 5 ? new byte[]{0, (byte) connectReason, 0} : new byte[]{0, (byte) connectReason});
                        if (connectReason != 0) {
                            return;
                        }
                    }
                    case 3 -> {
                        int qos = (header >> 1) & 3;
                        String topic = packet.readUTF();
                        int id = qos > 0 ? packet.readUnsignedShort() : 0;
                        skipProperties(packet, version);
                        published.add(new Published(topic, packet.readAllBytes(), qos, (header & 1) == 1));
                        if (qos == 1) {
                            send(socket, 0x40, new byte[]{(byte) (id >> 8), (byte) id});
                        }
                    }
                    case 8 -> {
                        int id = packet.readUnsignedShort();
                        skipProperties(packet, version);
                        ByteArrayOutputStream answer = new ByteArrayOutputStream();
                        answer.write(id >> 8);
                        answer.write(id);
                        if (version == 5) {
                            answer.write(0);
                        }
                        while (packet.available() > 0) {
                            subscriptions.add(packet.readUTF());
                            int options = packet.readUnsignedByte();
                            answer.write(rejectSubscriptions ? 0x80 : options & 3);
                        }
                        send(socket, 0x90, answer.toByteArray());
                    }
                    case 12 -> send(socket, 0xD0, new byte[0]);
                    case 14 -> {
                        return;
                    }
                    default -> {
                        // PUBACK 等不需要应答
                    }
                }
            }
        } catch (EOFException | java.net.SocketException closed) {
            // 客户端断开
        } catch (IOException failure) {
            throw new IllegalStateException(failure);
        } finally {
            sockets.remove(socket);
        }
    }

    /** 服务端下发一条消息；properties 为 MQTT 5 属性原始字节，3.1.1 传 null。 */
    void deliver(String topic, String payload, int qos, byte[] properties) throws IOException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        byte[] name = topic.getBytes(StandardCharsets.UTF_8);
        body.write(name.length >> 8);
        body.write(name.length);
        body.write(name);
        if (qos > 0) {
            body.write(0);
            body.write(7);
        }
        if (properties != null) {
            body.write(properties.length);
            body.write(properties);
        }
        body.write(payload.getBytes(StandardCharsets.UTF_8));
        send(sockets.getLast(), 0x30 | qos << 1, body.toByteArray());
    }

    int openConnections() {
        return sockets.size();
    }

    void dropConnections() throws IOException {
        for (Socket socket : sockets) {
            socket.close();
        }
    }

    private static synchronized void send(Socket socket, int header, byte[] body) throws IOException {
        ByteArrayOutputStream packet = new ByteArrayOutputStream();
        packet.write(header);
        int length = body.length;
        do {
            int digit = length % 128;
            length /= 128;
            packet.write(length > 0 ? digit | 0x80 : digit);
        } while (length > 0);
        packet.write(body);
        socket.getOutputStream().write(packet.toByteArray());
    }

    private static int remainingLength(DataInputStream in) throws IOException {
        int value = 0;
        for (int shift = 0; ; shift += 7) {
            int digit = in.readUnsignedByte();
            value |= (digit & 127) << shift;
            if ((digit & 128) == 0) {
                return value;
            }
        }
    }

    private static void skipProperties(DataInputStream packet, int version) throws IOException {
        if (version == 5) {
            packet.skipNBytes(remainingLength(packet));
        }
    }

    static void await(String what, BooleanSupplier condition) {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (!condition.getAsBoolean()) {
            if (System.nanoTime() > deadline) {
                throw new AssertionError("等待超时: " + what);
            }
            java.util.concurrent.locks.LockSupport.parkNanos(5_000_000);
        }
    }

    @Override
    public void close() throws IOException {
        server.close();
        dropConnections();
    }
}
