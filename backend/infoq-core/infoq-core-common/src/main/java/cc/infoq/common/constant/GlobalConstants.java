package cc.infoq.common.constant;

/**
 * 全局的key常量 (业务无关的key)
 *
 * @author Pontus
 */
public interface GlobalConstants {

    /**
     * 全局 redis key (业务无关的key)
     */
    String GLOBAL_REDIS_KEY = "global:";

    /**
     * 图形验证码 redis key
     */
    String CAPTCHA_CODE_KEY = GLOBAL_REDIS_KEY + "captcha_codes:";

    /**
     * 邮箱验证码 redis key；与图形验证码分开，邮箱收到的数字不能当作图形验证码使用
     */
    String EMAIL_CODE_KEY = GLOBAL_REDIS_KEY + "email_codes:";

    /**
     * 防重提交 redis key
     */
    String REPEAT_SUBMIT_KEY = GLOBAL_REDIS_KEY + "repeat_submit:";

    /**
     * 限流 redis key
     */
    String RATE_LIMIT_KEY = GLOBAL_REDIS_KEY + "rate_limit:";
}
