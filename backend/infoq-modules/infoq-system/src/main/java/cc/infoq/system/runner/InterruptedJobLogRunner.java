package cc.infoq.system.runner;

import cc.infoq.system.service.SysJobLogService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * 定期把执行进程已经中断的任务日志改为失败
 * <p>
 * 每个节点都执行：中断的节点可能不再启动，由其他节点处理；重启很快时标记尚未过期，由下一轮处理
 *
 * @author Pontus
 */
@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "infoq.quartz", name = "enabled", havingValue = "true", matchIfMissing = true)
public class InterruptedJobLogRunner implements ApplicationRunner {

    static final int INTERVAL_SECONDS = 60;

    private final SysJobLogService sysJobLogService;
    private final ScheduledExecutorService scheduledExecutorService;

    @Override
    public void run(ApplicationArguments args) {
        scheduledExecutorService.scheduleWithFixedDelay(this::recordInterrupted, INTERVAL_SECONDS, INTERVAL_SECONDS, TimeUnit.SECONDS);
    }

    /**
     * 周期任务抛出异常后不会再次执行，单轮失败只记录，等待下一轮
     */
    void recordInterrupted() {
        try {
            int count = sysJobLogService.recordInterrupted();
            if (count > 0) {
                log.warn("发现执行中断的定时任务, 已将日志改为失败, count={}", count);
            }
        } catch (RuntimeException e) {
            log.warn("检查执行中断的定时任务失败, 等待下一轮", e);
        }
    }
}
