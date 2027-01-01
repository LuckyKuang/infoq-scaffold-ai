package cc.infoq.blackbox.support;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 本机 SMTP 替身：收下真实发出的邮件，供用例读取收件人、标题和验证码。 */
public final class MailServerStub implements AutoCloseable {

    public record Mail(List<String> recipients, String source) {

        public String content() {
            String[] parts = source.split("\r\n\r\n", 2);
            Matcher encoded = Pattern.compile("base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)").matcher(source);
            return encoded.find() ? new String(Base64.getMimeDecoder().decode(encoded.group(1)), StandardCharsets.UTF_8) : parts[parts.length - 1];
        }

        public String code() {
            Matcher code = Pattern.compile("验证码为：(\\d+)").matcher(content());
            if (!code.find()) {
                throw new AssertionError("mail has no verification code: " + content());
            }
            return code.group(1);
        }
    }

    private final ServerSocket server;
    private final List<Mail> mails = new CopyOnWriteArrayList<>();
    private volatile boolean enabled;
    private volatile boolean rejecting;

    public MailServerStub() {
        try {
            server = new ServerSocket(0, 50, InetAddress.getLoopbackAddress());
        } catch (IOException e) {
            throw new AssertionError(e);
        }
        Thread.ofVirtual().name("mail-server-stub").start(this::accept);
    }

    public void reset() {
        mails.clear();
        enabled = false;
        rejecting = false;
    }

    public MailServerStub enable() {
        enabled = true;
        return this;
    }

    public void rejectMails() {
        rejecting = true;
    }

    public boolean isEnabled() {
        return enabled;
    }

    public int port() {
        return server.getLocalPort();
    }

    public List<Mail> mails() {
        return mails;
    }

    private void accept() {
        while (!server.isClosed()) {
            try {
                Socket socket = server.accept();
                Thread.ofVirtual().start(() -> serve(socket));
            } catch (IOException e) {
                return;
            }
        }
    }

    private void serve(Socket connection) {
        try (connection; BufferedReader input = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
            OutputStream output = connection.getOutputStream();
            reply(output, "220 stub");
            List<String> recipients = new ArrayList<>();
            for (String line = input.readLine(); line != null; line = input.readLine()) {
                String command = line.toUpperCase();
                if (command.startsWith("RCPT")) {
                    recipients.add(line.substring(line.indexOf('<') + 1, line.indexOf('>')));
                    reply(output, rejecting ? "550 mailbox unavailable" : "250 ok");
                } else if (command.startsWith("DATA")) {
                    reply(output, "354 go");
                    StringBuilder source = new StringBuilder();
                    for (String data = input.readLine(); data != null && !".".equals(data); data = input.readLine()) {
                        source.append(data).append("\r\n");
                    }
                    mails.add(new Mail(List.copyOf(recipients), source.toString()));
                    recipients.clear();
                    reply(output, "250 stored");
                } else if (command.startsWith("QUIT")) {
                    reply(output, "221 bye");
                    return;
                } else {
                    reply(output, "250 ok");
                }
            }
        } catch (IOException ignored) {
            // 客户端断开即结束本次会话
        }
    }

    private static void reply(OutputStream output, String line) throws IOException {
        output.write((line + "\r\n").getBytes(StandardCharsets.US_ASCII));
        output.flush();
    }

    @Override
    public void close() throws IOException {
        server.close();
    }
}
