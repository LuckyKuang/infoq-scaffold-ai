package cc.infoq.common.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 登录类型
 *
 * @author Pontus
 */
@Getter
@AllArgsConstructor
public enum LoginType {

    /**
     * 密码登录
     */
    PASSWORD("user.password.retry.limit.exceed", "user.password.retry.limit.count", "user.password.not.match"),

    /**
     * 邮箱登录
     */
    EMAIL("email.code.retry.limit.exceed", "email.code.retry.limit.count", "email.code.retry.limit.count");

    /**
     * 登录重试超出限制提示
     */
    final String retryLimitExceed;

    /**
     * 登录重试限制计数提示，写入登录日志
     */
    final String retryLimitCount;

    /**
     * 未锁定时返回给登录者的失败提示，不得暴露账号是否存在
     */
    final String loginFailed;
}
