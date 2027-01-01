package cc.infoq.system.support.plugin;

import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.utils.SpringUtils;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.mock.env.MockEnvironment;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@Tag("dev")
class OptionalMailHelperTest {

    private GenericApplicationContext context;

    @AfterEach
    void tearDown() {
        if (context != null) {
            context.close();
        }
    }

    @Test
    @DisplayName("isEnabled: should return true when mail.enabled=true")
    void isEnabledShouldReturnTrueWhenPropertyTrue() {
        initContext("mail.enabled", "true");

        assertTrue(OptionalMailHelper.isEnabled());
    }

    @Test
    @DisplayName("isEnabled: should return false when mail.enabled=false")
    void isEnabledShouldReturnFalseWhenPropertyFalse() {
        initContext("mail.enabled", "false");

        assertFalse(OptionalMailHelper.isEnabled());
    }

    @Test
    @DisplayName("sendText: should throw service exception when mail runtime is unavailable")
    void sendTextShouldThrowWhenMailRuntimeUnavailable() {
        initContext("mail.enabled", "true");

        ServiceException failure = assertThrows(ServiceException.class, () -> OptionalMailHelper.sendText("a@b.com", "subject", "body"));
        org.junit.jupiter.api.Assertions.assertEquals("邮件发送失败，请检查邮件配置或联系管理员", failure.getMessage());
    }

    @Test
    @DisplayName("sendText: should explain that the mail plugin is missing or incompatible")
    void sendTextShouldExplainMissingOrIncompatiblePlugin() throws Exception {
        Map<String, byte[]> variants = new java.util.LinkedHashMap<>();
        variants.put("未引入邮件插件，无法发送邮件验证码", null);
        variants.put("cc.infoq.common.mail.utils.MailUtils.sendText(java.lang.String,java.lang.String,java.lang.String,[Ljava.io.File;)",
            new org.springframework.asm.ClassWriter(0) {{
                visit(org.springframework.asm.Opcodes.V17, org.springframework.asm.Opcodes.ACC_PUBLIC, "cc/infoq/common/mail/utils/MailUtils", null, "java/lang/Object", null);
                visitEnd();
            }}.toByteArray());
        for (Map.Entry<String, byte[]> variant : variants.entrySet()) {
            Class<?> isolated = new WithoutMailPlugin(variant.getValue()).loadClass(OptionalMailHelper.class.getName());
            java.lang.reflect.InvocationTargetException failure = assertThrows(java.lang.reflect.InvocationTargetException.class,
                () -> isolated.getMethod("sendText", String.class, String.class, String.class).invoke(null, "a@b.com", "subject", "body"));
            org.junit.jupiter.api.Assertions.assertEquals(ServiceException.class, failure.getTargetException().getClass());
            org.junit.jupiter.api.Assertions.assertEquals(variant.getKey(), failure.getTargetException().getMessage());
        }
    }

    /** 模拟部署包没有带邮件插件，或带了不兼容版本。 */
    private static class WithoutMailPlugin extends ClassLoader {
        private final byte[] replacement;

        WithoutMailPlugin(byte[] replacement) {
            super(OptionalMailHelperTest.class.getClassLoader());
            this.replacement = replacement;
        }

        @Override
        protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
            if (name.startsWith("cc.infoq.common.mail.")) {
                if (replacement == null) {
                    throw new ClassNotFoundException(name);
                }
                Class<?> loaded = findLoadedClass(name);
                return loaded != null ? loaded : defineClass(name, replacement, 0, replacement.length);
            }
            if (!name.equals(OptionalMailHelper.class.getName())) {
                return super.loadClass(name, resolve);
            }
            Class<?> loaded = findLoadedClass(name);
            if (loaded != null) {
                return loaded;
            }
            try (java.io.InputStream source = getParent().getResourceAsStream(name.replace('.', '/') + ".class")) {
                byte[] bytes = source.readAllBytes();
                return defineClass(name, bytes, 0, bytes.length, OptionalMailHelper.class.getProtectionDomain());
            } catch (java.io.IOException e) {
                throw new ClassNotFoundException(name, e);
            }
        }
    }

    private void initContext(String key, String value) {
        MockEnvironment environment = new MockEnvironment();
        environment.setProperty(key, value);

        context = new GenericApplicationContext();
        context.setEnvironment(environment);
        context.refresh();
        new SpringUtils().setApplicationContext(context);
    }
}
