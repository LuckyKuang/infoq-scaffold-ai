package cc.infoq.common.oauth.support;

import cn.hutool.crypto.digest.DigestUtil;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

import java.security.SecureRandom;
import java.util.Base64;

@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class OAuthPkceUtils {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    public static String secureToken() {
        byte[] bytes = new byte[32];
        SECURE_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public static String codeChallenge(String verifier) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(DigestUtil.sha256(verifier));
    }
}
