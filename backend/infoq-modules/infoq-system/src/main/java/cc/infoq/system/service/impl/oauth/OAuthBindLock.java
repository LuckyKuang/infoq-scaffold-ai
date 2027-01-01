package cc.infoq.system.service.impl.oauth;

import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.oauth.domain.OAuthIdentityProfile;
import cc.infoq.common.redis.utils.RedisUtils;
import cc.infoq.common.utils.MessageUtils;
import cc.infoq.common.utils.StringUtils;
import cn.hutool.crypto.SecureUtil;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.redisson.api.RLock;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.concurrent.TimeUnit;

/**
 * 同一第三方账号的绑定与自动注册互斥
 *
 * @author Pontus
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class OAuthBindLock {

    private static final String LOCK_PREFIX = "oauth:bind:";

    /**
     * 在当前事务内加锁，事务结束后才释放：提前释放时，后来者会读不到尚未提交的绑定
     */
    static void acquire(OAuthIdentityProfile profile) {
        RLock lock = RedisUtils.getClient().getLock(LOCK_PREFIX + profile.getProviderCode() + ":" + profile.getProviderKey() + ":" + shortHash(profile.getSubject()));
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (lock.isHeldByCurrentThread()) {
                    lock.unlock();
                }
            }
        });
        try {
            if (!lock.tryLock(3, 30, TimeUnit.SECONDS)) {
                throw new ServiceException(MessageUtils.message("auth.oauth.binding.busy"));
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ServiceException(MessageUtils.message("auth.oauth.binding.busy"));
        }
    }

    static String shortHash(String value) {
        return SecureUtil.sha256(StringUtils.blankToDefault(value, StringUtils.EMPTY)).substring(0, 16);
    }
}
