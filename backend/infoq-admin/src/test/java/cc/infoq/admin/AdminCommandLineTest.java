package cc.infoq.admin;

import cc.infoq.common.exception.ServiceException;
import cc.infoq.system.service.impl.AdminBootstrapService;
import cn.hutool.crypto.digest.BCrypt;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;
import org.mockito.Mockito;
import org.springframework.boot.SpringApplication;
import org.springframework.context.ConfigurableApplicationContext;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.PrintStream;
import java.lang.management.ManagementFactory;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 部署脚本使用的两条命令：密码只从标准输入读取，失败时返回非 0。 */
@Tag("dev")
class AdminCommandLineTest {

    private static final String RESET = "--infoq-admin-reset-stdin";

    private final InputStream in = System.in;
    private final PrintStream out = System.out;
    private final PrintStream err = System.err;
    private final ByteArrayOutputStream printed = new ByteArrayOutputStream();
    private final ByteArrayOutputStream complained = new ByteArrayOutputStream();

    @BeforeEach
    void capture() {
        System.setOut(new PrintStream(printed, true, StandardCharsets.UTF_8));
        System.setErr(new PrintStream(complained, true, StandardCharsets.UTF_8));
    }

    @AfterEach
    void restore() {
        System.setIn(in);
        System.setOut(out);
        System.setErr(err);
    }

    private static void typed(String text) {
        System.setIn(new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
    }

    private static InputStream broken() {
        return new InputStream() {
            @Override
            public int read() throws IOException {
                throw new IOException("closed");
            }
        };
    }

    @Test
    @DisplayName("hash: only the final line break is dropped and the password itself is never printed")
    void hashing() {
        for (String ending : List.of("", "\n", "\r\n")) {
            printed.reset();
            typed(" 密码 a1 " + ending);
            SysAdminApplication.main(new String[]{"--infoq-bcrypt-hash-stdin"});
            String hash = printed.toString(StandardCharsets.UTF_8);
            assertTrue(BCrypt.checkpw(" 密码 a1 ", hash));
            assertFalse(hash.contains("密码"));
        }
        typed(" \n");
        assertEquals(1, SysAdminApplication.printPasswordHash());
        System.setIn(broken());
        assertEquals(1, SysAdminApplication.printPasswordHash());
        assertEquals("Password input must not be blank\nFailed to read password from stdin: closed\n", complained.toString(StandardCharsets.UTF_8).replace("\r", ""));
    }

    private int reset(AdminBootstrapService service, String... args) {
        ConfigurableApplicationContext context = Mockito.mock(ConfigurableApplicationContext.class);
        Mockito.when(context.getBean(AdminBootstrapService.class)).thenReturn(service);
        try (MockedStatic<SpringApplication> spring = Mockito.mockStatic(SpringApplication.class)) {
            spring.when(() -> SpringApplication.run(SysAdminApplication.class, args)).thenReturn(context);
            int exitCode = SysAdminApplication.runAdminBootstrap(args);
            Mockito.verify(context).close();
            return exitCode;
        }
    }

    @Test
    @DisplayName("reset: the typed password reaches the named account and failures are reported")
    void resetting() {
        AdminBootstrapService service = Mockito.mock(AdminBootstrapService.class);
        Mockito.when(service.resetAdminCredentials("root", "secret 1")).thenReturn(1);
        typed("secret 1\n");
        assertEquals(0, reset(service, RESET, "--infoq.admin.bootstrap.username=root"));
        assertEquals("[admin-bootstrap] user_id=1 rows=1\n", printed.toString(StandardCharsets.UTF_8).replace("\r", ""));

        typed("secret 1\n");
        Mockito.when(service.resetAdminCredentials(null, "secret 1")).thenThrow(new ServiceException("管理员账号不能为空"));
        assertEquals(1, reset(service, RESET));
        System.setIn(broken());
        assertEquals(1, reset(service, RESET));
        String complaints = complained.toString(StandardCharsets.UTF_8);
        assertTrue(complaints.contains("[admin-bootstrap] failed: ServiceException: 管理员账号不能为空"), complaints);
        assertTrue(complaints.contains("[admin-bootstrap] failed: unable to read password from stdin"), complaints);
        assertFalse(complaints.contains("secret"));
    }

    @Test
    @DisplayName("process: scripts see a non-zero exit code when a command fails")
    void exitCodes() throws Exception {
        assertEquals(1, launch("\n", "--infoq-bcrypt-hash-stdin"));
        assertEquals(1, launch("secret\n", RESET, "--spring.config.location=file:/does/not/exist/"));
    }

    private static int launch(String typed, String... args) throws Exception {
        List<String> command = new ArrayList<>(List.of(Path.of(System.getProperty("java.home"), "bin", "java").toString(), "-XX:TieredStopAtLevel=1", "-Xshare:auto"));
        ManagementFactory.getRuntimeMXBean().getInputArguments().stream().filter(option -> option.startsWith("-javaagent:") && option.contains("jacoco")).forEach(command::add);
        command.addAll(List.of("-cp", System.getProperty("surefire.test.class.path", System.getProperty("java.class.path")), SysAdminApplication.class.getName()));
        command.addAll(List.of(args));
        Process process = new ProcessBuilder(command).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
        try (var input = process.getOutputStream()) {
            input.write(typed.getBytes(StandardCharsets.UTF_8));
        }
        if (!process.waitFor(20, TimeUnit.SECONDS)) {
            process.destroyForcibly();
            throw new AssertionError("command did not finish");
        }
        return process.exitValue();
    }
}
