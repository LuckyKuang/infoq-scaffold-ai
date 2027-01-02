package cc.infoq.system.support;

import cc.infoq.common.constant.GlobalConstants;
import cc.infoq.common.exception.user.CaptchaException;
import cc.infoq.common.exception.user.CaptchaExpireException;
import cc.infoq.common.redis.utils.RedisUtils;
import cc.infoq.common.utils.StringUtils;
import cc.infoq.common.web.config.properties.CaptchaProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 图形验证码校验
 *
 * @author Pontus
 */
@Component
@RequiredArgsConstructor
public class CaptchaVerifier {

    private final CaptchaProperties captchaProperties;

    /**
     * 关闭图形验证码时不校验；每张图无论答对答错都只能使用一次
     *
     * @param code 验证码
     * @param uuid 唯一标识
     */
    public void verify(String code, String uuid) {
        if (!captchaProperties.getEnable()) {
            return;
        }
        String captcha = RedisUtils.takeCacheObject(GlobalConstants.CAPTCHA_CODE_KEY + StringUtils.blankToDefault(uuid, ""));
        if (captcha == null) {
            throw new CaptchaExpireException();
        }
        if (!StringUtils.equalsIgnoreCase(code, captcha)) {
            throw new CaptchaException();
        }
    }
}
