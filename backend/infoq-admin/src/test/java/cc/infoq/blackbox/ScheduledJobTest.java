package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.common.quartz.core.ManagedQuartzKeyBuilder;
import cc.infoq.common.quartz.core.ManagedQuartzTaskDispatcher;
import cc.infoq.common.quartz.core.ManagedQuartzTaskPayload;
import cc.infoq.system.mapper.SysJobLogMapper;
import cc.infoq.system.mapper.SysJobMapper;
import cc.infoq.system.service.SysJobLogService;
import cc.infoq.system.service.SysJobService;
import cc.infoq.system.service.impl.SysJobLogServiceImpl;
import cc.infoq.system.service.impl.SysJobServiceImpl;
import cc.infoq.system.support.JobRunMarker;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.quartz.CronTrigger;
import org.quartz.JobKey;
import org.quartz.Scheduler;
import org.quartz.Trigger;
import org.quartz.TriggerKey;
import org.quartz.impl.matchers.GroupMatcher;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 定时任务：定义维护、与 Quartz 的同步、立即执行、执行日志和启动恢复。 */
class ScheduledJobTest extends BlackboxCase {

    private static final long DEMO = 20260425001L;
    private static final long CLEANUP = 20260713001L;

    @Autowired
    private Scheduler scheduler;
    @Autowired
    private SysJobService jobs;
    @Autowired
    private SysJobLogService logs;

    private final Map<String, Object> draft = Map.of("jobName", "夜间任务", "jobGroup", "BIZ", "handlerKey", "system.noop", "handlerParams", "{\"a\":1}",
        "cronExpression", "0 0 2 * * ?", "misfirePolicy", "0", "concurrent", "1", "status", "0");

    @BeforeEach
    void cleanScheduler() throws Exception {
        scheduler.clear();
    }

    @AfterEach
    void stopScheduler() throws Exception {
        scheduler.standby();
        scheduler.clear();
    }

    private long create(Map<String, Object> job) {
        ok(admin.post("/monitor/job", job));
        return value("select job_id from sys_job where job_name = ?", Long.class, job.get("jobName"));
    }

    private Trigger trigger(long id, String group) throws Exception {
        return scheduler.getTrigger(TriggerKey.triggerKey("TRIGGER_" + id, "MANAGED_" + group));
    }

    private Trigger.TriggerState state(long id, String group) throws Exception {
        return scheduler.getTriggerState(TriggerKey.triggerKey("TRIGGER_" + id, "MANAGED_" + group));
    }

    private Map<String, Object> awaitLog(long jobId, int expected) throws Exception {
        long deadline = System.nanoTime() + Duration.ofSeconds(8).toNanos();
        while (count("select count(*) from sys_job_log where job_id = ? and end_time is not null", jobId) < expected) {
            assertThat(System.nanoTime()).as("job %s did not finish", jobId).isLessThan(deadline);
            Thread.sleep(20);
        }
        return jdbc.queryForList("select * from sys_job_log where job_id = ? order by job_log_id desc", jobId).getFirst();
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                                   | 20260713001,20260425001",
        "?jobName=%E6%BC%94%E7%A4%BA        | 20260425001",
        "?jobGroup=SYSTEM                   | 20260713001,20260425001",
        "?jobGroup=SYS                      | ''",
        "?status=0                          | ''",
        "?status=1&handlerKey=system.noop   | 20260425001",
        "?orderByColumn=jobId&isAsc=asc     | 20260425001,20260713001"
    })
    void listFilters(String query, String expected) {
        Api.Reply reply = admin.get("/monitor/job/list" + (query == null ? "" : query));
        ok(reply);
        assertThat(longs(reply.rows(), "jobId")).containsExactlyElementsOf(
            expected.isEmpty() ? List.of() : java.util.Arrays.stream(expected.split(",")).map(Long::valueOf).toList());
    }

    @Test
    void detailHandlerKeysAndExport() {
        assertThat(admin.get("/monitor/job/" + DEMO).data().path("handlerKey").asString()).isEqualTo("system.noop");
        assertThat(admin.get("/monitor/job/handlerKeys").data().valueStream().map(node -> node.asString()).toList())
            .contains("system.noop", "system.message.cleanup").isSorted();
        assertThat(excel(admin.send("POST", "/monitor/job/export?handlerKey=system.message.cleanup", null, null))).singleElement()
            .satisfies(row -> assertThat(row).containsEntry("任务名称", "消息盒子清理任务").containsEntry("状态", "暂停")
                .containsEntry("错过策略", "跳过本次").containsEntry("并发策略", "禁止并发"));
        assertThat(excel(admin.send("POST", "/monitor/job/export", null, null)).getFirst()).containsEntry("任务名称", "消息盒子清理任务");
    }

    @Test
    void creatingAnEnabledJobSchedulesItImmediately() throws Exception {
        long id = create(draft);
        assertThat(row("select * from sys_job where job_id = ?", id)).containsEntry("handler_params", "{\"a\":1}").containsEntry("status", "0");
        CronTrigger trigger = (CronTrigger) trigger(id, "BIZ");
        assertThat(trigger.getCronExpression()).isEqualTo("0 0 2 * * ?");
        assertThat(trigger.getMisfireInstruction()).isEqualTo(Trigger.MISFIRE_INSTRUCTION_SMART_POLICY);
        assertThat(state(id, "BIZ")).isEqualTo(Trigger.TriggerState.NORMAL);
        assertThat(scheduler.getJobDetail(JobKey.jobKey("TASK_" + id, "MANAGED_BIZ")).isConcurrentExecutionDisallowed()).isTrue();
    }

    @Test
    void creatingAPausedConcurrentJobKeepsItPaused() throws Exception {
        long id = create(with(draft, "status", "1", "concurrent", "0", "handlerParams", ""));
        assertThat(value("select handler_params from sys_job where job_id = ?", String.class, id)).isEqualTo("{}");
        assertThat(state(id, "BIZ")).isEqualTo(Trigger.TriggerState.PAUSED);
        assertThat(scheduler.getJobDetail(JobKey.jobKey("TASK_" + id, "MANAGED_BIZ")).isConcurrentExecutionDisallowed()).isFalse();
    }

    @ParameterizedTest
    @CsvSource({"1," + Trigger.MISFIRE_INSTRUCTION_IGNORE_MISFIRE_POLICY, "2," + CronTrigger.MISFIRE_INSTRUCTION_FIRE_ONCE_NOW, "3," + CronTrigger.MISFIRE_INSTRUCTION_DO_NOTHING})
    void misfirePolicyIsAppliedToTheTrigger(String policy, int instruction) throws Exception {
        assertThat(trigger(create(with(draft, "misfirePolicy", policy)), "BIZ").getMisfireInstruction()).isEqualTo(instruction);
    }

    @Test
    void invalidDefinitionsAreRejectedAndNothingIsSaved() throws Exception {
        rejected(admin.post("/monitor/job", with(draft, "cronExpression", "61 * * * * ?")), "Cron表达式不合法");
        rejected(admin.post("/monitor/job", with(draft, "cronExpression", "* * * *")), "Cron表达式不合法");
        rejected(admin.post("/monitor/job", with(draft, "handlerKey", "system.unknown")), "未注册的处理器标识: system.unknown");
        rejected(admin.post("/monitor/job", with(draft, "misfirePolicy", "9")), "不支持的错过策略: 9");
        rejected(admin.post("/monitor/job", with(draft, "concurrent", "9")), "不支持的并发策略: 9");
        rejected(admin.post("/monitor/job", with(draft, "status", "9")), "不支持的任务状态: 9");
        for (String params : List.of("[1]", "{bad", "null", "1", "\"text\"")) {
            rejected(admin.post("/monitor/job", with(draft, "handlerParams", params)), "JSON对象");
        }
        for (String field : List.of("jobName", "jobGroup", "handlerKey", "cronExpression", "misfirePolicy", "concurrent", "status")) {
            rejected(admin.post("/monitor/job", with(draft, field, "")), "不能为空");
        }
        assertThat(count("select count(*) from sys_job")).isEqualTo(2);
        assertThat(scheduler.getJobKeys(GroupMatcher.anyJobGroup())).isEmpty();
    }

    @Test
    void aTimeThatNeverComesIsRejectedClearly() {
        rejected(admin.post("/monitor/job", with(draft, "cronExpression", "0 0 0 1 1 ? 2020")), "Cron表达式没有后续执行时间");
        assertThat(count("select count(*) from sys_job")).isEqualTo(2);
    }

    @Test
    void editingMovesTheScheduleToTheNewGroupAndTime() throws Exception {
        long id = create(draft);
        ok(admin.put("/monitor/job", with(draft, "jobId", id, "jobGroup", "OTHER", "cronExpression", "0 0 3 * * ?", "jobName", "改名")));
        assertThat(trigger(id, "BIZ")).isNull();
        assertThat(((CronTrigger) trigger(id, "OTHER")).getCronExpression()).isEqualTo("0 0 3 * * ?");
        assertThat(value("select job_name from sys_job where job_id = ?", String.class, id)).isEqualTo("改名");
        rejected(admin.put("/monitor/job", with(draft, "jobId", 999)), "任务不存在: 999");
        rejected(admin.put("/monitor/job", draft), "任务ID不能为空");
        rejected(admin.put("/monitor/job", with(draft, "jobId", id, "cronExpression", "bad")), "Cron表达式不合法");
        assertThat(((CronTrigger) trigger(id, "OTHER")).getCronExpression()).isEqualTo("0 0 3 * * ?");
    }

    @Test
    void pauseAndResumeAreAppliedToQuartz() throws Exception {
        long id = create(draft);
        ok(admin.put("/monitor/job/changeStatus", Map.of("jobId", id, "status", "1")));
        assertThat(state(id, "BIZ")).isEqualTo(Trigger.TriggerState.PAUSED);
        assertThat(value("select status from sys_job where job_id = ?", String.class, id)).isEqualTo("1");
        rejected(admin.put("/monitor/job/changeStatus", Map.of("jobId", id, "status", "1")), "任务状态未变化");
        ok(admin.put("/monitor/job/changeStatus", Map.of("jobId", id, "status", "0")));
        assertThat(state(id, "BIZ")).isEqualTo(Trigger.TriggerState.NORMAL);
        rejected(admin.put("/monitor/job/changeStatus", Map.of("jobId", id, "status", "2")), "不支持的任务状态: 2");
        rejected(admin.put("/monitor/job/changeStatus", Map.of("jobId", 999, "status", "1")), "任务不存在: 999");
        rejected(admin.put("/monitor/job/changeStatus", Map.of("jobId", id)), "状态不能为空");
    }

    @Test
    void enablingAJobThatIsMissingInQuartzSchedulesIt() throws Exception {
        assertThat(trigger(DEMO, "SYSTEM")).isNull();
        ok(admin.put("/monitor/job/changeStatus", Map.of("jobId", DEMO, "status", "0")));
        assertThat(trigger(DEMO, "SYSTEM")).isNotNull();
        assertThat(state(DEMO, "SYSTEM")).isEqualTo(Trigger.TriggerState.NORMAL);
    }

    @Test
    void deletingRemovesDefinitionsAndTriggersTogether() throws Exception {
        long first = create(draft);
        long second = create(with(draft, "jobName", "第二"));
        rejected(admin.delete("/monitor/job/" + first + ",999"), "任务不存在: 999");
        assertThat(count("select count(*) from sys_job where job_id = ? and del_flag = '0'", first)).isEqualTo(1);
        ok(admin.delete("/monitor/job/" + first + "," + second));
        assertThat(count("select count(*) from sys_job where job_id in (?, ?) and del_flag = '0'", first, second)).isZero();
        assertThat(trigger(first, "BIZ")).isNull();
        assertThat(trigger(second, "BIZ")).isNull();
    }

    @Test
    void runNowExecutesOnceAndWritesASuccessfulLog() throws Exception {
        long id = create(with(draft, "remark", "每晚执行"));
        assertThat(admin.get("/monitor/job/" + id).data().path("remark").asString()).isEqualTo("每晚执行");
        scheduler.start();
        ok(admin.send("PUT", "/monitor/job/run/" + id, null, null));
        Map<String, Object> log = awaitLog(id, 1);
        assertThat(log).containsEntry("status", "0").containsEntry("trigger_source", "manual").containsEntry("job_name", "夜间任务")
            .containsEntry("job_group", "BIZ").containsEntry("handler_key", "system.noop").containsEntry("handler_params", "{\"a\":1}")
            .containsEntry("job_message", "任务执行成功").containsEntry("exception_info", null);
        assertThat((Long) log.get("duration_ms")).as("milliseconds, not nanoseconds").isBetween(0L, 60_000L);
        assertThat(log.get("start_time")).isNotNull();
        assertThat(count("select count(*) from sys_job_log where job_id = ?", id)).isEqualTo(1);
        rejected(admin.send("PUT", "/monitor/job/run/999", null, null), "任务不存在: 999");
        scheduler.clear();
        rejected(admin.send("PUT", "/monitor/job/run/" + id, null, null), "尚未同步到Quartz");
    }

    @Test
    void pausedJobsCannotBeRunUntilTheyAreEnabled() throws Exception {
        long id = create(with(draft, "status", "1"));
        scheduler.start();
        rejected(admin.send("PUT", "/monitor/job/run/" + id, null, null), "任务已暂停，请启用后再执行");
        ok(admin.put("/monitor/job/changeStatus", Map.of("jobId", id, "status", "0")));
        ok(admin.send("PUT", "/monitor/job/run/" + id, null, null));
        awaitLog(id, 1);
        assertThat(count("select count(*) from sys_job_log where job_id = ?", id)).as("the rejected request never ran").isEqualTo(1);
    }

    @Test
    void aRunningJobIsNotReportedAsSuccessful() {
        JobRunMarker marker = JobRunMarker.hold(9L);
        logs.recordStart(9L, 7L, "alpha", "BIZ", "system.noop", "{}", "manual");
        var running = admin.get("/monitor/jobLog/9").data();
        assertThat(running.path("status").asString()).isEqualTo("2");
        assertThat(running.path("jobMessage").asString()).isEqualTo("任务开始执行");
        assertThat(running.path("startTime").asString()).isNotBlank();
        assertThat(admin.get("/monitor/jobLog/list?status=0").rows().size()).isZero();
        assertThat(longs(admin.get("/monitor/jobLog/list?status=2").rows(), "jobLogId")).containsExactly(9L);
        assertThat(excel(admin.send("POST", "/monitor/jobLog/export", null, null))).singleElement()
            .satisfies(row -> assertThat(row).containsEntry("执行状态", "执行中"));
        logs.recordSuccess(9L, "任务执行成功", 5);
        marker.close();
        assertThat(value("select duration_ms from sys_job_log where job_log_id = 9", Long.class)).isEqualTo(5);
        assertThat(longs(admin.get("/monitor/jobLog/list?status=0").rows(), "jobLogId")).containsExactly(9L);
    }

    @Test
    void scheduledExecutionIsRecordedAsSuch() throws Exception {
        scheduler.start();
        long id = create(with(draft, "cronExpression", "* * * * * ?"));
        assertThat(awaitLog(id, 1)).containsEntry("trigger_source", "schedule").containsEntry("status", "0");
    }

    @Test
    void failingHandlersLeaveAFailedLogWithTheReason() throws Exception {
        long id = create(with(draft, "handlerKey", "system.message.cleanup"));
        jdbc.update("update sys_job set handler_key = 'removed.handler' where job_id = ?", id);
        scheduler.start();
        ok(admin.send("PUT", "/monitor/job/run/" + id, null, null));
        Map<String, Object> log = awaitLog(id, 1);
        assertThat(log).containsEntry("status", "1").containsEntry("job_message", "任务执行失败");
        assertThat((String) log.get("exception_info")).contains("removed.handler").hasSizeLessThanOrEqualTo(4000);
    }

    /** 用真实的日志、数据库和 Redis 执行一次任务，任务内容由 work 决定。 */
    private void execute(long jobId, Runnable work) {
        ManagedQuartzTaskDispatcher dispatcher = new ManagedQuartzTaskDispatcher() {
            @Override
            public void dispatch(String handlerKey, Map<String, Object> params) {
                work.run();
            }

            @Override
            public boolean supports(String handlerKey) {
                return true;
            }

            @Override
            public java.util.Set<String> supportedHandlerKeys() {
                return java.util.Set.of();
            }
        };
        ManagedQuartzTaskPayload payload = new ManagedQuartzTaskPayload();
        payload.setJobId(jobId);
        payload.setTriggerSource("manual");
        new SysJobServiceImpl(context.getBean(SysJobMapper.class), logs, dispatcher, context.getBean(ManagedQuartzKeyBuilder.class), scheduler)
            .execute(payload);
    }

    private Map<String, Object> onlyLog() {
        return row("select * from sys_job_log");
    }

    @Test
    void aJobThatIsStillRunningIsNotReportedAsInterrupted() {
        execute(DEMO, () -> {
            assertThat(onlyLog()).containsEntry("status", "2");
            assertThat(logs.recordInterrupted()).isZero();
            assertThat(onlyLog()).containsEntry("status", "2").containsEntry("end_time", null);
        });
        assertThat(onlyLog()).containsEntry("status", "0").containsEntry("job_message", "任务执行成功");
        assertThat(redis.heldLocks()).isEmpty();
        assertThat(logs.recordInterrupted()).isZero();
    }

    @Test
    void failedJobsReleaseTheirMarkerToo() {
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> execute(DEMO, () -> {
            throw new IllegalStateException("boom");
        })).isInstanceOf(IllegalStateException.class).hasMessage("boom");
        assertThat(onlyLog()).containsEntry("status", "1").containsEntry("job_message", "任务执行失败");
        assertThat(redis.heldLocks()).isEmpty();
    }

    @Test
    void logsOfAKilledProcessAreReportedAsFailed() {
        logs.recordStart(8L, 7L, "killed", "BIZ", "system.noop", "{}", "schedule");
        log(7, 7, "done", "0", "schedule", "2026-01-01 00:00:00");
        JobRunMarker other = JobRunMarker.hold(9L);
        logs.recordStart(9L, 7L, "on another node", "BIZ", "system.noop", "{}", "schedule");

        assertThat(logs.recordInterrupted()).isEqualTo(1);

        assertThat(row("select * from sys_job_log where job_log_id = 8")).containsEntry("status", "1").containsEntry("duration_ms", null)
            .containsEntry("job_message", "任务执行中断：执行进程已退出").extractingByKey("end_time").isNotNull();
        assertThat(longs(admin.get("/monitor/jobLog/list?status=1").rows(), "jobLogId")).containsExactly(8L);
        assertThat(longs(admin.get("/monitor/jobLog/list?status=2").rows(), "jobLogId")).containsExactly(9L);
        assertThat(longs(admin.get("/monitor/jobLog/list?status=0").rows(), "jobLogId")).containsExactly(7L);
        other.close();
        assertThat(logs.recordInterrupted()).isEqualTo(1);
        assertThat(logs.recordInterrupted()).isZero();
    }

    @Test
    void aJobFinishingDuringTheCheckKeepsItsRealResult() {
        logs.recordStart(9L, 7L, "alpha", "BIZ", "system.noop", "{}", "manual");
        SysJobLogMapper mapper = context.getBean(SysJobLogMapper.class);
        SysJobLogMapper finishing = (SysJobLogMapper) java.lang.reflect.Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[]{SysJobLogMapper.class},
            (proxy, method, args) -> {
                Object result = method.invoke(mapper, args);
                if (method.getName().equals("selectList")) {
                    logs.recordSuccess(9L, "任务执行成功", 5);
                }
                return result;
            });

        assertThat(new SysJobLogServiceImpl(finishing).recordInterrupted()).isZero();

        assertThat(onlyLog()).containsEntry("status", "0").containsEntry("job_message", "任务执行成功");
    }

    @Test
    void jobsStillRunWhileRedisIsUnavailable() {
        redis.failAllCommands();
        execute(DEMO, () -> assertThat(onlyLog()).containsEntry("status", "2"));
        assertThat(onlyLog()).containsEntry("status", "0");
        logs.recordStart(9L, 7L, "alpha", "BIZ", "system.noop", "{}", "manual");
        org.assertj.core.api.Assertions.assertThatThrownBy(logs::recordInterrupted).isInstanceOf(org.redisson.client.RedisException.class);
        assertThat(row("select * from sys_job_log where job_log_id = 9")).as("unknown is not interrupted").containsEntry("status", "2");
    }

    /** 开始时 Redis 不可用，任务没有标记；恢复后会被误判为中断，任务结束时必须改回真实结果。 */
    @Test
    void aJobMistakenForInterruptedIsCorrectedWhenItFinishes() {
        redis.failAllCommands();
        execute(DEMO, () -> {
            redis.recover();
            assertThat(logs.recordInterrupted()).isEqualTo(1);
            assertThat(onlyLog()).containsEntry("status", "1");
        });
        assertThat(onlyLog()).containsEntry("status", "0").containsEntry("job_message", "任务执行成功").extractingByKey("duration_ms").isNotNull();
        assertThat(redis.heldLocks()).isEmpty();
        assertThat(logs.recordInterrupted()).isZero();
    }

    @Test
    void startupRestoresEveryUsableJobEvenWhenOneDefinitionIsBroken() throws Exception {
        long good = create(draft);
        jobs.init();
        jdbc.update("update sys_job set handler_key = 'removed.handler' where job_id = ?", DEMO);
        scheduler.deleteJob(trigger(good, "BIZ").getJobKey());
        assertThat(trigger(DEMO, "SYSTEM")).as("the broken definition was scheduled before").isNotNull();
        jobs.init();
        assertThat(trigger(good, "BIZ")).isNotNull();
        assertThat(state(CLEANUP, "SYSTEM")).isEqualTo(Trigger.TriggerState.PAUSED);
        assertThat(trigger(DEMO, "SYSTEM")).isNull();
    }

    private void log(long id, long jobId, String name, String status, String source, String start) {
        jdbc.update("insert into sys_job_log(job_log_id, job_id, job_name, job_group, handler_key, trigger_source, status, start_time) values (?, ?, ?, 'G" + jobId + "', 'h" + jobId + "', ?, ?, ?)",
            id, jobId, name, source, status, start);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                     | 3,2,1",
        "?jobId=7             | 2,1",
        "?jobName=beta        | 3",
        "?jobGroup=G8         | 3",
        "?handlerKey=h7       | 2,1",
        "?triggerSource=manual| 2",
        "?status=1            | 2",
        "?orderByColumn=jobLogId&isAsc=asc | 1,2,3",
        "?params%5BbeginTime%5D=2026-02-01 00:00:00&params%5BendTime%5D=2026-02-28 00:00:00 | 2"
    })
    void logListFilters(String query, String expected) {
        log(1, 7, "alpha", "0", "schedule", "2026-01-01 00:00:00");
        log(2, 7, "alpha", "1", "manual", "2026-02-01 00:00:00");
        log(3, 8, "beta", "0", "schedule", "2026-03-01 00:00:00");
        assertThat(longs(admin.get("/monitor/jobLog/list" + (query == null ? "" : query)).rows(), "jobLogId"))
            .containsExactlyElementsOf(java.util.Arrays.stream(expected.split(",")).map(Long::valueOf).toList());
    }

    @Test
    void logsCanBeReadExportedDeletedAndCleared() {
        log(1, 7, "alpha", "0", "schedule", "2026-01-01 00:00:00");
        log(2, 7, "alpha", "1", "manual", "2026-02-01 00:00:00");
        log(3, 8, "beta", "0", "schedule", "2026-03-01 00:00:00");
        assertThat(admin.get("/monitor/jobLog/2").data().path("triggerSource").asString()).isEqualTo("manual");
        assertThat(excel(admin.send("POST", "/monitor/jobLog/export?status=1", null, null))).singleElement()
            .satisfies(row -> assertThat(row).containsEntry("任务名称", "alpha").containsEntry("执行状态", "失败"));
        assertThat(excel(admin.send("POST", "/monitor/jobLog/export", null, null)).stream().map(row -> row.get("任务名称"))).containsExactly("beta", "alpha", "alpha");
        ok(admin.delete("/monitor/jobLog/1,2"));
        assertThat(jdbc.queryForList("select job_log_id from sys_job_log", Long.class)).containsExactly(3L);
        assertThat(admin.delete("/monitor/jobLog/999").code()).isEqualTo(500);
        ok(admin.delete("/monitor/jobLog/clean"));
        assertThat(count("select count(*) from sys_job_log")).isZero();
    }
}
