package cc.infoq.common.oauth.domain;

import lombok.Data;

import java.util.LinkedHashMap;
import java.util.Map;

@Data
public class OAuthIdentityProfile {

    private String providerCode;

    private String providerKey;

    private String subject;

    private String unionId;

    private String openId;

    private String username;

    private String nickname;

    private String email;

    private Boolean emailVerified = false;

    /**
     * 平台是否确认该账号有效；未确认的账号不得自动注册本地账号
     */
    private boolean accountVerified = true;

    private String avatar;

    private Map<String, Object> rawAttributes = new LinkedHashMap<>();
}
