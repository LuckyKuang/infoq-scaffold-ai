package cc.infoq.common.encrypt.utils;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.function.UnaryOperator;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 密钥缺失或长度不对时必须明确拒绝，不能退化成别的结果。 */
@Tag("dev")
class EncryptKeyRulesTest {

    private static final String TEXT = "中文 and 符号!";

    private static void refused(String reason, UnaryOperator<String> operation, String key) {
        String message = assertThrows(IllegalArgumentException.class, () -> operation.apply(key)).getMessage();
        assertTrue(message.contains(reason), message);
    }

    @Test
    @DisplayName("keys: every algorithm should refuse a missing key")
    void missingKeys() {
        for (String blank : new String[]{null, " "}) {
            for (UnaryOperator<String> aes : List.<UnaryOperator<String>>of(key -> EncryptUtils.encryptByAes(TEXT, key),
                key -> EncryptUtils.encryptByAesHex(TEXT, key), key -> EncryptUtils.decryptByAes("00", key))) {
                refused("AES需要传入秘钥信息", aes, blank);
                refused("AES秘钥长度", aes, "x".repeat(15));
                refused("AES秘钥长度", aes, "x".repeat(17));
            }
            for (UnaryOperator<String> sm4 : List.<UnaryOperator<String>>of(key -> EncryptUtils.encryptBySm4(TEXT, key),
                key -> EncryptUtils.encryptBySm4Hex(TEXT, key), key -> EncryptUtils.decryptBySm4("00", key))) {
                refused("SM4需要传入秘钥信息", sm4, blank);
                refused("SM4秘钥长度", sm4, "x".repeat(15));
                refused("SM4秘钥长度", sm4, "x".repeat(17));
            }
            refused("SM2需要传入公钥", key -> EncryptUtils.encryptBySm2(TEXT, key), blank);
            refused("SM2需要传入公钥", key -> EncryptUtils.encryptBySm2Hex(TEXT, key), blank);
            refused("SM2需要传入私钥", key -> EncryptUtils.decryptBySm2("00", key), blank);
            refused("RSA需要传入公钥", key -> EncryptUtils.encryptByRsa(TEXT, key), blank);
            refused("RSA需要传入公钥", key -> EncryptUtils.encryptByRsaHex(TEXT, key), blank);
            refused("RSA需要传入私钥", key -> EncryptUtils.decryptByRsa("00", key), blank);
        }
    }

    @Test
    @DisplayName("keys: every allowed length should decrypt both encodings")
    void allowedLengths() {
        for (int length : new int[]{16, 24, 32}) {
            String key = "k".repeat(length);
            assertEquals(TEXT, EncryptUtils.decryptByAes(EncryptUtils.encryptByAes(TEXT, key), key));
            assertEquals(TEXT, EncryptUtils.decryptByAes(EncryptUtils.encryptByAesHex(TEXT, key), key));
        }
        String key = "k".repeat(16);
        assertEquals(TEXT, EncryptUtils.decryptBySm4(EncryptUtils.encryptBySm4(TEXT, key), key));
        assertEquals(TEXT, EncryptUtils.decryptBySm4(EncryptUtils.encryptBySm4Hex(TEXT, key), key));
        assertNotEquals(EncryptUtils.encryptByAes(TEXT, key), EncryptUtils.encryptBySm4(TEXT, key));
    }
}
