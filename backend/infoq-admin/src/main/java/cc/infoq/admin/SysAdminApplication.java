package cc.infoq.admin;

import cc.infoq.system.service.impl.AdminBootstrapService;
import cn.hutool.crypto.digest.BCrypt;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration;
import org.springframework.context.ConfigurableApplicationContext;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * 启动程序
 */
@Slf4j
@SpringBootApplication(
    scanBasePackages = "cc.infoq",
    exclude = UserDetailsServiceAutoConfiguration.class
)
public class SysAdminApplication {

    private static final String BCRYPT_HASH_STDIN_ARG = "--infoq-bcrypt-hash-stdin";
    private static final String RESET_ADMIN_STDIN_ARG = "--infoq-admin-reset-stdin";
    private static final String ADMIN_USERNAME_ARG = "--infoq.admin.bootstrap.username=";

    public static void main(String[] args) {
        if (args.length == 1 && BCRYPT_HASH_STDIN_ARG.equals(args[0])) {
            int exitCode = printPasswordHash();
            if (exitCode != 0) {
                System.exit(exitCode);
            }
            return;
        }

        if (hasArg(args, RESET_ADMIN_STDIN_ARG)) {
            System.exit(runAdminBootstrap(args));
            return;
        }

        SpringApplication.run(SysAdminApplication.class, args);
        log.info("infoq-scaffold-backend started successfully");
    }

    /**
     * 从标准输入读取密码并输出 BCrypt 摘要。
     *
     * @return 进程退出码
     */
    static int printPasswordHash() {
        String password;
        try {
            password = readStdIn();
        } catch (IOException e) {
            System.err.println("Failed to read password from stdin: " + e.getMessage());
            return 1;
        }
        if (password.isBlank()) {
            System.err.println("Password input must not be blank");
            return 1;
        }
        System.out.print(BCrypt.hashpw(password));
        return 0;
    }

    /**
     * 从标准输入读取密码并重置管理员账号。
     *
     * @return 进程退出码
     */
    static int runAdminBootstrap(String[] args) {
        ConfigurableApplicationContext context = SpringApplication.run(SysAdminApplication.class, args);
        try {
            String password = readStdIn();
            String username = findArgValue(args, ADMIN_USERNAME_ARG);
            int rows = context.getBean(AdminBootstrapService.class).resetAdminCredentials(username, password);
            System.out.println("[admin-bootstrap] user_id=1 rows=" + rows);
            return 0;
        } catch (IOException e) {
            System.err.println("[admin-bootstrap] failed: unable to read password from stdin");
        } catch (RuntimeException e) {
            System.err.println("[admin-bootstrap] failed: " + e.getClass().getSimpleName() + ": " + e.getMessage());
        } finally {
            context.close();
        }
        return 1;
    }

    private static String readStdIn() throws IOException {
        return new String(System.in.readAllBytes(), StandardCharsets.UTF_8).replaceFirst("\\R\\z", "");
    }

    private static boolean hasArg(String[] args, String expected) {
        for (String arg : args) {
            if (expected.equals(arg)) {
                return true;
            }
        }
        return false;
    }

    private static String findArgValue(String[] args, String prefix) {
        for (String arg : args) {
            if (arg.startsWith(prefix)) {
                return arg.substring(prefix.length());
            }
        }
        return null;
    }
}
