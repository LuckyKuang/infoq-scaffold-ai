package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.common.exception.ServiceException;
import cc.infoq.system.service.SysMessageService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** 依据 docs/specs/notification/spec.md：公告维护、站内消息投递、个人消息盒与过期清理。 */
class NoticeAndMessageTest extends BlackboxCase {

    @Autowired
    private SysMessageService messages;

    private final Map<String, Object> draft = Map.of("noticeTitle", "停机通知", "noticeType", "1", "noticeContent", "<p>今晚维护</p>", "status", "0");
    private Api alice;
    private Api bob;

    @BeforeEach
    void users() {
        accounts.user(7001L, "alice", 103L);
        accounts.user(7002L, "bob", 103L);
        accounts.user(7003L, "disabled", 103L);
        accounts.user(7004L, "gone", 103L);
        jdbc.update("update sys_user set status = '1' where user_id = 7003");
        jdbc.update("update sys_user set del_flag = '1' where user_id = 7004");
        alice = asUser(7001L);
        bob = asUser(7002L);
    }

    private String publish(String title) {
        ok(admin.post("/system/notice", with(draft, "noticeTitle", title)));
        return String.valueOf(value("select message_id from sys_message where title = ?", Long.class, title));
    }

    @Test
    void publishingDeliversToEveryActiveUserAndKeepsIdsPrecise() {
        String id = publish("停机通知");
        assertThat(row("select * from sys_message where message_id = ?", id)).containsEntry("message_type", "1").containsEntry("source", "system_notice")
            .containsEntry("content", "<p>今晚维护</p>").hasEntrySatisfying("business_key", key -> assertThat((String) key).isEqualTo("notice:" + value("select notice_id from sys_notice where notice_title = '停机通知'", Long.class)));
        assertThat(jdbc.queryForList("select user_id from sys_message_recipient where message_id = ? order by user_id", Long.class, id))
            .containsExactly(1L, 3L, 4L, 7001L, 7002L);
        var item = alice.get("/system/message/list").rows().path(0);
        assertThat(item.path("messageId").isString()).isTrue();
        assertThat(item.path("messageId").asString()).isEqualTo(id);
        assertThat(item.path("title").asString()).isEqualTo("停机通知");
    }

    @Test
    void readingAndDeletingOnlyAffectTheCurrentUser() {
        String first = publish("一");
        String second = publish("二");
        assertThat(alice.get("/system/message/unread-count").data().asLong()).isEqualTo(2);
        ok(alice.send("POST", "/system/message/" + first + "/read", null, null));
        assertThat(alice.get("/system/message/unread-count").data().asLong()).isEqualTo(1);
        assertThat(bob.get("/system/message/unread-count").data().asLong()).isEqualTo(2);
        Object readTime = value("select read_time from sys_message_recipient where message_id = ? and user_id = 7001", Object.class, first);
        jdbc.update("update sys_message_recipient set read_time = '2020-01-01 00:00:00' where message_id = ? and user_id = 7001", first);
        ok(alice.send("POST", "/system/message/" + first + "/read", null, null));
        assertThat(readTime).isNotNull();
        assertThat(count("select count(*) from sys_message_recipient where message_id = ? and read_time = '2020-01-01 00:00:00'", first)).isEqualTo(1);

        ok(alice.delete("/system/message/" + first + "," + second));
        assertThat(alice.get("/system/message/list").total()).isZero();
        assertThat(alice.get("/system/message/unread-count").data().asLong()).isZero();
        assertThat(bob.get("/system/message/list").total()).isEqualTo(2);
    }

    @Test
    void readAllSkipsDeletedMessages() {
        String kept = publish("一");
        String deleted = publish("二");
        ok(alice.delete("/system/message/" + deleted));
        ok(alice.send("POST", "/system/message/read-all", null, null));
        assertThat(alice.get("/system/message/unread-count").data().asLong()).isZero();
        assertThat(count("select count(*) from sys_message_recipient where user_id = 7001 and message_id = ? and read_time is not null", kept)).isEqualTo(1);
        assertThat(count("select count(*) from sys_message_recipient where user_id = 7001 and message_id = ? and read_time is null", deleted)).isEqualTo(1);
        assertThat(bob.get("/system/message/unread-count").data().asLong()).isEqualTo(2);
    }

    @Test
    void firstReadAndDeletionTimesAreKept() {
        String read = publish("一");
        String deleted = publish("二");
        jdbc.update("update sys_message_recipient set read_time = '2020-01-01 00:00:00' where message_id = ?", read);
        jdbc.update("update sys_message_recipient set delete_time = '2020-01-02 00:00:00' where message_id = ?", deleted);
        ok(alice.send("POST", "/system/message/" + deleted + "/read", null, null));
        ok(alice.send("POST", "/system/message/read-all", null, null));
        ok(alice.delete("/system/message/" + deleted));
        assertThat(String.valueOf(row("select read_time from sys_message_recipient where message_id = ? and user_id = 7001", read).get("read_time"))).startsWith("2020-01-01");
        assertThat(row("select read_time, delete_time from sys_message_recipient where message_id = ? and user_id = 7001", deleted)).containsEntry("read_time", null)
            .hasEntrySatisfying("delete_time", time -> assertThat(String.valueOf(time)).startsWith("2020-01-02"));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                            | 3,2,1",
        "?messageType=1              | 3,1",
        "?readStatus=read            | 2",
        "?readStatus=unread          | 3,1",
        "?messageType=2&readStatus=unread | ''",
        "?pageNum=2&pageSize=2       | 1"
    })
    void messageListFiltersNewestFirstAndHidesExpiredOnes(String query, String expected) {
        for (int i = 1; i <= 5; i++) {
            jdbc.update("insert into sys_message(message_id, message_type, message_level, title, source, create_time, expire_time) values (?, ?, 'info', ?, 't', ?, ?)",
                i, i == 2 ? "2" : "1", "m" + i, "2026-01-0" + i + " 00:00:00", i == 4 ? "2026-01-05 00:00:00" : i == 3 ? "2099-01-01 00:00:00" : null);
            jdbc.update("insert into sys_message_recipient(recipient_id, message_id, user_id, read_time, delete_time) values (?, ?, 7001, ?, ?)",
                i, i, i == 2 ? LocalDateTime.now() : null, i == 5 ? LocalDateTime.now() : null);
        }
        assertThat(longs(alice.get("/system/message/list" + (query == null ? "" : query)).rows(), "messageId"))
            .containsExactlyElementsOf(expected.isEmpty() ? List.of() : java.util.Arrays.stream(expected.split(",")).map(Long::valueOf).toList());
        assertThat(bob.get("/system/message/list").total()).isZero();
    }

    @Test
    void closedNoticesAreStoredWithoutNotifyingAnyone() {
        ok(admin.post("/system/notice", with(draft, "noticeTitle", "草稿", "status", "1")));
        assertThat(row("select status from sys_notice where notice_title = '草稿'")).containsEntry("status", "1");
        assertThat(count("select count(*) from sys_message")).isZero();
        assertThat(count("select count(*) from sys_message_recipient")).isZero();
        assertThat(alice.get("/system/message/unread-count").data().asLong()).isZero();
    }

    @Test
    void expiredMessagesAreNotCountedAsUnread() {
        for (int i = 1; i <= 4; i++) {
            jdbc.update("insert into sys_message(message_id, message_type, message_level, title, source, create_time, expire_time) values (?, '1', 'info', ?, 't', now(), ?)",
                i, "m" + i, i == 1 ? null : LocalDateTime.now().plusDays(i == 2 ? 1 : -1));
            jdbc.update("insert into sys_message_recipient(recipient_id, message_id, user_id, read_time) values (?, ?, 7001, null)", i, i);
        }
        assertThat(alice.get("/system/message/unread-count").data().asLong()).isEqualTo(2).isEqualTo(alice.get("/system/message/list?readStatus=unread").total());
    }

    @Test
    void noticeMaintenance() {
        publish("停机通知");
        Long id = value("select notice_id from sys_notice where notice_title = '停机通知'", Long.class);
        ok(admin.put("/system/notice", with(draft, "noticeId", id, "noticeTitle", "延期通知", "status", "1")));
        assertThat(admin.get("/system/notice/" + id).data().path("noticeTitle").asString()).isEqualTo("延期通知");
        assertThat(admin.get("/system/notice/" + id).data().path("noticeContent").asString()).isEqualTo("<p>今晚维护</p>");
        assertThat(count("select count(*) from sys_message")).isEqualTo(1);
        ok(admin.delete("/system/notice/" + id));
        assertThat(count("select count(*) from sys_notice where notice_id = ?", id)).isZero();
        assertThat(admin.delete("/system/notice/" + id).code()).isEqualTo(500);
        assertThat(admin.put("/system/notice", with(draft, "noticeId", 999)).code()).isEqualTo(500);
    }

    @Test
    void noticeValidation() {
        rejected(admin.post("/system/notice", with(draft, "noticeTitle", "")), "公告标题不能为空");
        rejected(admin.post("/system/notice", with(draft, "noticeTitle", "题".repeat(51))), "公告标题不能超过50个字符");
        rejected(admin.post("/system/notice", with(draft, "noticeTitle", "<b>x</b>")), "公告标题不能包含脚本字符");
        rejected(admin.post("/system/notice", with(draft, "status", "5")), "公告状态不合法");
        rejected(admin.post("/system/notice", Map.of("noticeTitle", "缺类型")), "公告类型不能为空");
        assertThat(count("select count(*) from sys_notice")).isEqualTo(2);
        assertThat(count("select count(*) from sys_message")).isZero();
        ok(admin.post("/system/notice", with(draft, "noticeTitle", "题".repeat(50))));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                                   | 1,2",
        "?noticeTitle=%E7%BB%B4%E6%8A%A4    | 2",
        "?noticeType=2                      | 1",
        "?createByName=alice                | 2",
        "?createByName=nobody               | ''"
    })
    void noticeListFilters(String query, String expected) {
        jdbc.update("update sys_notice set create_by = 7001 where notice_id = 2");
        assertThat(longs(admin.get("/system/notice/list" + (query == null ? "" : query)).rows(), "noticeId"))
            .containsExactlyElementsOf(expected.isEmpty() ? List.of() : java.util.Arrays.stream(expected.split(",")).map(Long::valueOf).toList());
    }

    @Test
    void publishingWithoutActiveUsersStoresNoMessage() {
        jdbc.update("update sys_user set status = '1' where user_id > 0");
        messages.publishSystemNotice("空", "内容", "1", "k");
        assertThat(count("select count(*) from sys_message")).isZero();
    }

    @Test
    void cleanupOnlyRemovesLongDeletedRecipientsAndOrphanedExpiredMessages() {
        jdbc.update("insert into sys_message(message_id, message_type, message_level, title, source, create_time, expire_time) values"
            + " (1, '1', 'info', 'expired', 't', now(), '2020-01-01 00:00:00'), (2, '1', 'info', 'expired-kept', 't', now(), '2020-01-01 00:00:00'),"
            + " (3, '1', 'info', 'permanent', 't', now(), null), (4, '1', 'info', 'future', 't', now(), '2099-01-01 00:00:00')");
        LocalDateTime now = LocalDateTime.now();
        recipient(1, 7001, now.minusDays(31));
        recipient(2, 7001, now.minusDays(29));
        recipient(2, 7002, null);
        recipient(3, 7001, now.minusDays(31));
        var result = messages.cleanupDeletedRecipients(30);
        assertThat(result.deletedRecipients()).isEqualTo(2);
        assertThat(result.deletedMessages()).isEqualTo(1);
        assertThat(jdbc.queryForList("select message_id from sys_message order by message_id", Long.class)).containsExactly(2L, 3L, 4L);
        assertThat(count("select count(*) from sys_message_recipient")).isEqualTo(2);
        assertThatThrownBy(() -> messages.cleanupDeletedRecipients(0)).isInstanceOf(ServiceException.class).hasMessageContaining("至少为 1");
        assertThat(messages.cleanupDeletedRecipients(1).deletedRecipients()).isEqualTo(1);
    }

    private void recipient(long message, long user, LocalDateTime deleted) {
        jdbc.update("insert into sys_message_recipient(recipient_id, message_id, user_id, delete_time) values (?, ?, ?, ?)", message * 10_000 + user, message, user, deleted);
    }
}
