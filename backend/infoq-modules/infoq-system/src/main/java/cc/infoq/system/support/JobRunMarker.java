package cc.infoq.system.support;

import cc.infoq.common.redis.utils.RedisUtils;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;

/**
 * 任务执行期间持有的标记，用来区分“仍在执行”和“进程已经中断”
 * <p>
 * 标记是 Redis 锁，持有期间由 Redisson 自动续期；进程被强制结束后不再续期，约 30 秒后过期
 *
 * @author Pontus
 */
@Slf4j
@RequiredArgsConstructor(access = AccessLevel.PRIVATE)
public final class JobRunMarker implements AutoCloseable {

    private static final String KEY_PREFIX = "quartz:job:running:";

    private final Long jobLogId;

    /**
     * 必须先持有标记再写入“执行中”日志，否则巡检会把刚开始的任务当作已中断
     */
    public static JobRunMarker hold(Long jobLogId) {
        try {
            lock(jobLogId).tryLock();
        } catch (RuntimeException e) {
            // 标记只影响日志状态，Redis 异常不能阻止任务执行；日志即使被误判，任务结束时也会改为真实结果
            log.warn("任务执行标记写入失败, jobLogId={}", jobLogId, e);
        }
        return new JobRunMarker(jobLogId);
    }

    public static boolean isHeld(Long jobLogId) {
        return lock(jobLogId).isLocked();
    }

    @Override
    public void close() {
        try {
            RLock lock = lock(jobLogId);
            if (lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        } catch (RuntimeException e) {
            log.warn("任务执行标记清除失败, 将自动过期, jobLogId={}", jobLogId, e);
        }
    }

    private static RLock lock(Long jobLogId) {
        return RedisUtils.getClient().getLock(KEY_PREFIX + jobLogId);
    }
}
