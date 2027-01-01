package cc.infoq.common.quartz.core;

import cc.infoq.common.utils.SpringUtils;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.quartz.DisallowConcurrentExecution;
import org.quartz.JobDataMap;
import org.quartz.JobExecutionContext;
import org.quartz.JobExecutionException;
import org.springframework.context.support.GenericApplicationContext;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 调度器触发任务时的交接：负载必须完整，失败必须上报给 Quartz。 */
@Tag("dev")
class ManagedQuartzJobTest {

    private final ManagedQuartzJobExecutor executor = Mockito.mock(ManagedQuartzJobExecutor.class);

    @BeforeEach
    void start() {
        GenericApplicationContext context = new GenericApplicationContext();
        context.registerBean(ManagedQuartzJobExecutor.class, () -> executor);
        context.refresh();
        new SpringUtils().setApplicationContext(context);
    }

    private static JobExecutionContext fired(ManagedQuartzTaskPayload payload) {
        JobExecutionContext context = Mockito.mock(JobExecutionContext.class);
        JobDataMap data = new JobDataMap();
        data.put(ManagedQuartzJob.PAYLOAD_KEY, payload);
        Mockito.when(context.getMergedJobDataMap()).thenReturn(data);
        return context;
    }

    @Test
    @DisplayName("fire: should run exactly the scheduled task and report failures")
    void firing() throws Exception {
        ManagedQuartzTaskPayload payload = new ManagedQuartzTaskPayload();
        payload.setJobId(5L);
        new ManagedQuartzJob().execute(fired(payload));
        new ManagedQuartzConcurrentJob().execute(fired(payload));
        Mockito.verify(executor, Mockito.times(2)).execute(payload);

        IllegalStateException failure = new IllegalStateException("broken");
        Mockito.doThrow(failure).when(executor).execute(payload);
        assertSame(failure, assertThrows(JobExecutionException.class, () -> new ManagedQuartzJob().execute(fired(payload))).getCause());
    }

    @Test
    @DisplayName("fire: a trigger without a task should fail instead of doing nothing")
    void missingPayload() throws Exception {
        for (ManagedQuartzTaskPayload payload : new ManagedQuartzTaskPayload[]{null, new ManagedQuartzTaskPayload()}) {
            String message = assertThrows(JobExecutionException.class, () -> new ManagedQuartzJob().execute(fired(payload))).getCause().getMessage();
            assertEquals("Quartz 任务缺少运行负载", message);
        }
        Mockito.verifyNoInteractions(executor);
    }

    @Test
    @DisplayName("concurrency: only the concurrent job type may overlap")
    void concurrency() {
        assertTrue(ManagedQuartzDisallowConcurrentJob.class.isAnnotationPresent(DisallowConcurrentExecution.class));
        assertFalse(ManagedQuartzConcurrentJob.class.isAnnotationPresent(DisallowConcurrentExecution.class));
    }
}
