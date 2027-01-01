package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.common.exception.ServiceException;
import cc.infoq.system.service.SysInviteCodeService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** 邀请码：生成、到期、作废、删除以及“一码只能用一次”。 */
class InviteCodeTest extends BlackboxCase {

    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    @Autowired
    private SysInviteCodeService invites;

    @BeforeEach
    void codes() {
        accounts.user(5001L, "inviter", 103L);
        accounts.user(5002L, "invitee", 103L);
        code(1, "unused", "0", "2099-01-01 00:00:00", 1L, null);
        code(2, "used", "1", "2099-01-01 00:00:00", 5001L, 5002L);
        code(3, "canceled", "2", "2099-01-01 00:00:00", 1L, null);
        code(4, "outdated", "0", "2020-01-01 00:00:00", 5001L, null);
        code(5, "forever", "0", null, 1L, null);
    }

    private void code(long id, String code, String status, String expire, Long creator, Long usedBy) {
        jdbc.update("insert into sys_invite_code(invite_id, invite_code, status, expire_time, create_by, used_user_id, create_time) values (?, ?, ?, ?, ?, ?, ?)",
            id, code, status, expire, creator, usedBy, "2026-0" + id + "-01 00:00:00");
    }

    private String status(long id) {
        return value("select status from sys_invite_code where invite_id = ?", String.class, id);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                       | forever,outdated,canceled,used,unused",
        "?inviteCode=USE        | used,unused",
        "?status=0              | forever,unused",
        "?status=1              | used",
        "?status=3              | outdated",
        "?usedUserEmail=invitee | used",
        "?creatorName=inviter   | outdated,used",
        "?params%5BbeginTime%5D=2026-02-01 00:00:00&params%5BendTime%5D=2026-03-01 00:00:00 | canceled,used"
    })
    void listFiltersNewestFirstAndExpiresOutdatedCodes(String query, String expected) {
        Api.Reply reply = admin.get("/system/invite/list" + (query == null ? "" : query));
        ok(reply);
        assertThat(texts(reply.rows(), "inviteCode")).containsExactly(expected.split(","));
        assertThat(status(4)).isEqualTo("3");
        assertThat(status(5)).isEqualTo("0");
    }

    @Test
    void listShowsCreatorAndConsumer() {
        var used = admin.get("/system/invite/list?inviteCode=used&status=1").rows().path(0);
        assertThat(used.path("creatorName").asString()).isEqualTo("昵称inviter");
        assertThat(used.path("usedUserEmail").asString()).isEqualTo("invitee@example.com");
    }

    @Test
    void generateCreatesDistinctUnusedCodesWithTheRequestedExpiry() {
        String expire = LocalDateTime.now().plusDays(3).truncatedTo(ChronoUnit.SECONDS).format(TIME);
        ok(admin.post("/system/invite/generate", Map.of("generateCount", 100, "expireTime", expire, "remark", "活动")));
        List<Map<String, Object>> rows = jdbc.queryForList("select * from sys_invite_code where remark = '活动'");
        assertThat(rows).hasSize(100).allSatisfy(row -> {
            assertThat(row).containsEntry("status", "0").containsEntry("create_by", 1L);
            assertThat(row.get("expire_time").toString()).startsWith(expire.replace(' ', 'T').substring(0, 10));
            assertThat((String) row.get("invite_code")).hasSize(32);
        });
        assertThat(rows.stream().map(row -> row.get("invite_code")).distinct()).hasSize(100);
    }

    @Test
    void generateWithoutExpiryStaysValidForALongTime() {
        ok(admin.post("/system/invite/generate", Map.of("generateCount", 1, "remark", "长期")));
        assertThat(count("select count(*) from sys_invite_code where remark = '长期' and expire_time > ?", LocalDateTime.now().plusYears(99))).isEqualTo(1);
    }

    @Test
    void generateRejectsOutOfRangeCountsPastExpiryAndLongRemarks() {
        rejected(admin.post("/system/invite/generate", Map.of("generateCount", 0)), "生成数量最少为1");
        rejected(admin.post("/system/invite/generate", Map.of("generateCount", 101)), "生成数量最多为100");
        rejected(admin.post("/system/invite/generate", Map.of("remark", "x")), "生成数量不能为空");
        rejected(admin.post("/system/invite/generate", Map.of("generateCount", 1, "expireTime", LocalDateTime.now().minusSeconds(1).format(TIME))), "过期时间必须晚于当前时间");
        rejected(admin.post("/system/invite/generate", Map.of("generateCount", 1, "remark", "r".repeat(256))), "备注长度不能超过255个字符");
        assertThat(count("select count(*) from sys_invite_code")).isEqualTo(5);
    }

    @Test
    void cancelRecordsReasonAndOnlyWorksForUnusedCodes() {
        ok(admin.put("/system/invite/cancel", Map.of("inviteId", 1, "canceledReason", "误发")));
        assertThat(row("select status, canceled_reason, canceled_time from sys_invite_code where invite_id = 1"))
            .containsEntry("status", "2").containsEntry("canceled_reason", "误发").hasEntrySatisfying("canceled_time", time -> assertThat(time).isNotNull());
        for (long id : new long[]{2, 3, 4}) {
            rejected(admin.put("/system/invite/cancel", Map.of("inviteId", id, "canceledReason", "误发")), "当前不可作废");
        }
        rejected(admin.put("/system/invite/cancel", Map.of("inviteId", 999, "canceledReason", "误发")), "邀请码不存在");
        rejected(admin.put("/system/invite/cancel", Map.of("inviteId", 5, "canceledReason", " ")), "作废原因不能为空");
        rejected(admin.put("/system/invite/cancel", Map.of("inviteId", 5, "canceledReason", "r".repeat(256))), "作废原因长度不能超过255个字符");
        rejected(admin.put("/system/invite/cancel", Map.of("canceledReason", "误发")), "邀请码ID不能为空");
        assertThat(status(5)).isEqualTo("0");
    }

    @Test
    void codesUsedAtTheSameMomentCannotBeCanceled() {
        database.overtake("SysInviteCodeMapper.update", () -> jdbc.update("update sys_invite_code set status = '1' where invite_id = 1"));
        rejected(admin.put("/system/invite/cancel", Map.of("inviteId", 1, "canceledReason", "停用")), "邀请码作废失败");
        assertThat(status(1)).isNotEqualTo("2");
    }

    @Test
    void usedCodesCannotBeDeleted() {
        rejected(admin.delete("/system/invite/1,2"), "已使用的邀请码不允许删除");
        assertThat(count("select count(*) from sys_invite_code")).isEqualTo(5);
        ok(admin.delete("/system/invite/1,3,4"));
        assertThat(jdbc.queryForList("select invite_id from sys_invite_code order by invite_id", Long.class)).containsExactly(2L, 5L);
        assertThat(admin.delete("/system/invite/999").code()).isEqualTo(500);
    }

    @Test
    void exportTranslatesStatusAndFollowsFilters() {
        assertThat(excel(admin.send("POST", "/system/invite/export?status=3", null, null))).singleElement()
            .satisfies(row -> assertThat(row).containsEntry("邀请码", "outdated").containsEntry("总状态", "已过期").containsEntry("生成人", "昵称inviter"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"used", "canceled", "outdated", "missing", "", " "})
    void unavailableCodesAreRejectedWithoutRevealingWhy(String code) {
        assertThatThrownBy(() -> invites.validateInviteCodeAvailable(code)).isInstanceOf(ServiceException.class).hasMessage("邀请码不可用");
        assertThatThrownBy(() -> invites.consumeInviteCode(code, 5002L)).isInstanceOf(ServiceException.class).hasMessage("邀请码不可用");
    }

    @Test
    void nullCodeIsRejected() {
        assertThatThrownBy(() -> invites.validateInviteCodeAvailable(null)).isInstanceOf(ServiceException.class).hasMessage("邀请码不可用");
    }

    @ParameterizedTest
    @CsvSource({"1,unused", "5,forever"})
    void consumingMarksTheCodeUsedExactlyOnce(long id, String code) {
        invites.validateInviteCodeAvailable(code);
        invites.consumeInviteCode(code, 5002L);
        assertThat(row("select status, used_user_id, used_time from sys_invite_code where invite_id = ?", id))
            .containsEntry("status", "1").containsEntry("used_user_id", 5002L).hasEntrySatisfying("used_time", time -> assertThat(time).isNotNull());
        assertThatThrownBy(() -> invites.consumeInviteCode(code, 5001L)).hasMessage("邀请码不可用");
        assertThat(value("select used_user_id from sys_invite_code where invite_id = ?", Long.class, id)).isEqualTo(5002L);
    }

    @Test
    void concurrentConsumersCannotShareOneCode() throws Exception {
        try (var pool = Executors.newFixedThreadPool(8)) {
            List<Callable<Boolean>> attempts = java.util.stream.LongStream.range(0, 8).<Callable<Boolean>>mapToObj(user -> () -> {
                try {
                    invites.consumeInviteCode("unused", 6000 + user);
                    return true;
                } catch (ServiceException e) {
                    return false;
                }
            }).toList();
            long winners = pool.invokeAll(attempts).stream().filter(future -> {
                try {
                    return future.get();
                } catch (Exception e) {
                    throw new AssertionError(e);
                }
            }).count();
            assertThat(winners).isEqualTo(1);
        }
    }
}
