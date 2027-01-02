package cc.infoq.system.runner;

import cc.infoq.system.service.SysJobLogService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.boot.DefaultApplicationArguments;

import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@Tag("dev")
class InterruptedJobLogRunnerTest {

    @Mock
    private SysJobLogService sysJobLogService;
    @Mock
    private ScheduledExecutorService scheduledExecutorService;

    @Test
    @DisplayName("run: should check every minute and keep checking after a failed round")
    void checksEveryMinuteEvenAfterAFailure() {
        when(sysJobLogService.recordInterrupted()).thenThrow(new IllegalStateException("redis is down")).thenReturn(1, 0);

        new InterruptedJobLogRunner(sysJobLogService, scheduledExecutorService).run(new DefaultApplicationArguments());

        ArgumentCaptor<Runnable> round = ArgumentCaptor.forClass(Runnable.class);
        verify(scheduledExecutorService).scheduleWithFixedDelay(round.capture(), eq(60L), eq(60L), eq(TimeUnit.SECONDS));
        verifyNoInteractions(sysJobLogService);
        // 周期任务抛出异常后线程池不会再执行它
        for (int i = 0; i < 3; i++) {
            assertDoesNotThrow(() -> round.getValue().run());
        }
        verify(sysJobLogService, times(3)).recordInterrupted();
    }
}
