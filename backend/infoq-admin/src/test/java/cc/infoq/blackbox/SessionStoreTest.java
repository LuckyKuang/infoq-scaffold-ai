package cc.infoq.blackbox;

import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.common.domain.dto.UserOnlineDTO;
import cc.infoq.common.redis.utils.RedisUtils;
import cc.infoq.common.security.auth.SecurityAuthenticationException;
import cc.infoq.common.security.auth.SecurityTokenSession;
import cc.infoq.common.security.auth.SecurityTokenStore;
import cc.infoq.common.security.browser.BrowserSessionException;
import cc.infoq.common.security.browser.BrowserSessionStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import java.util.stream.LongStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** 令牌会话在 Redis 中的保存、查找与撤销：撤销后任何入口都找不到，永久会话不会被提前清掉。 */
class SessionStoreTest extends BlackboxCase {

    private SecurityTokenStore store;
    private Set<String> others;

    @BeforeEach
    void store() {
        store = context.getBean(SecurityTokenStore.class);
        others = Set.copyOf(redis.keys());
    }

    private List<String> keys(String prefix) {
        return redis.keys().stream().filter(key -> key.startsWith(prefix) && !others.contains(key)).toList();
    }

    private static SecurityTokenSession session(String digest, long userId, Long expireTime, Long... roles) {
        SecurityTokenSession session = new SecurityTokenSession();
        session.setTokenDigest(digest);
        session.setAccessToken("token-" + digest);
        session.setLoginId("sys_user:" + userId);
        session.setUserId(userId);
        session.setUserType("sys_user");
        session.setClientId("pc");
        session.setExpireTime(expireTime);
        session.setRoleIds(Set.of(roles));
        return session;
    }

    private SecurityTokenSession saved(String digest, long userId, Long expireTime, Long... roles) {
        SecurityTokenSession session = session(digest, userId, expireTime, roles);
        store.save(session.getAccessToken(), session);
        return session;
    }

    private static long in(Duration duration) {
        return System.currentTimeMillis() + duration.toMillis();
    }

    @Test
    void incompleteSessionsAreNeverStored() {
        Map<String, Consumer<SecurityTokenSession>> gaps = Map.of(
            "token digest is required", session -> session.setTokenDigest(" "),
            "token session clientId is required", session -> session.setClientId(""));
        gaps.forEach((message, gap) -> {
            SecurityTokenSession session = session("a", 20, null);
            gap.accept(session);
            assertThatThrownBy(() -> store.save("token", session)).isInstanceOf(SecurityAuthenticationException.class).hasMessage(message);
        });
        for (Consumer<SecurityTokenSession> gap : List.<Consumer<SecurityTokenSession>>of(session -> session.setLoginId(null), session -> session.setUserId(null), session -> session.setUserType(" "))) {
            SecurityTokenSession session = session("a", 20, null);
            gap.accept(session);
            assertThatThrownBy(() -> store.save("token", session)).hasMessage("token session identity is incomplete");
        }
        assertThatThrownBy(() -> store.save("", session("a", 20, null))).hasMessage("access token is required");
        assertThatThrownBy(() -> store.save("token", null)).hasMessage("token session is required");
        assertThat(keys("security:token:")).isEmpty();
    }

    @Test
    void permanentSessionsStayUntilTheyAreRevoked() {
        saved("short", 20, in(Duration.ofHours(1)), 6L);
        saved("permanent", 20, -1L, 6L);
        saved("unlimited", 20, null, 6L);
        saved("later", 20, in(Duration.ofMinutes(5)), 6L);
        redis.advance(Duration.ofDays(400));
        assertThat(store.findByDigest("short")).isEmpty();
        assertThat(store.findByDigests(List.of("short", "permanent", "unlimited"))).containsOnlyKeys("permanent", "unlimited");
        assertThat(store.revokeByRoleId(6L)).isEqualTo(2);
        assertThat(store.findByDigest("permanent")).isEmpty();
        assertThat(store.isRevoked("permanent")).isTrue();
        assertThat(redis.keys()).contains("security:token:revoked:permanent");
        assertThat(keys("online_tokens:")).isEmpty();
    }

    @Test
    void indexesOutliveTheLongestSession() {
        saved("week", 20, in(Duration.ofDays(7)), 6L);
        saved("hour", 20, in(Duration.ofHours(1)), 6L);
        saved("day", 20, in(Duration.ofDays(1)), 6L);
        redis.advance(Duration.ofDays(6));
        assertThat(store.findTokenDigestsByUserId(20L)).contains("week");
        assertThat(store.findTokenDigestsByLoginId("sys_user:20")).contains("week");
        assertThat(store.findTokenDigestsByRoleId(6L)).contains("week");
        redis.advance(Duration.ofDays(2));
        assertThat(keys("security:token:")).isEmpty();
    }

    @Test
    void lookupsIgnoreBlankMissingAndRevokedTokens() {
        saved("a", 20, null);
        saved("b", 20, null);
        assertThat(store.findByDigests(null)).isEmpty();
        assertThat(store.findByDigests(List.of())).isEmpty();
        assertThat(store.findByDigests(Arrays.asList(null, " "))).isEmpty();
        assertThat(store.findByDigest(" ")).isEmpty();
        assertThat(store.isRevoked("")).isFalse();
        RedisUtils.setCacheObject("security:token:revoked:b", Boolean.TRUE);
        assertThat(store.findByDigests(List.of("a", "a", "b", "missing", ""))).containsOnlyKeys("a");
        assertThat(store.findByDigest("b")).isEmpty();
    }

    @Test
    void onlyAPositiveIdleTimeoutRenewsASession() {
        SecurityTokenSession session = saved("a", 20, null);
        session.setLastAccessTime(1L);
        store.touch(null, Duration.ofMinutes(1));
        for (Duration timeout : new Duration[]{null, Duration.ZERO, Duration.ofSeconds(-1)}) {
            store.touch(session, timeout);
        }
        assertThat(store.findByDigest("a").orElseThrow().getLastAccessTime()).isNull();
        store.touch(session, Duration.ofMinutes(1));
        SecurityTokenSession renewed = store.findByDigest("a").orElseThrow();
        assertThat(renewed.getActiveExpireTime() - renewed.getLastAccessTime()).isEqualTo(60_000);
        saved("gone", 20, System.currentTimeMillis() - 1);
        redis.advance(Duration.ofMillis(2));
        assertThat(store.findByDigest("gone")).as("已过期的会话不会再写回").isEmpty();
    }

    @Test
    void onlineDetailsAreKeptInStepWithTheSession() {
        UserOnlineDTO online = new UserOnlineDTO();
        online.setClientKey("custom");
        online.setDeviceType("tablet");
        SecurityTokenSession session = session("a", 20, null);
        session.setOnlineUser(online);
        store.save("token-a", session);
        UserOnlineDTO stored = RedisUtils.getCacheObject("online_tokens:token-a");
        assertThat(stored).extracting(UserOnlineDTO::getTokenId, UserOnlineDTO::getClientKey, UserOnlineDTO::getDeviceType).containsExactly("token-a", "custom", "tablet");
        assertThat(store.revoke(null, "a")).isTrue();
        assertThat(redis.keys()).doesNotContain("online_tokens:token-a");
        assertThat(store.revoke(null, "a")).isFalse();
        assertThat(store.revoke("token-a", "a")).isFalse();
        SecurityTokenSession anonymousToken = session("b", 20, null, 6L);
        anonymousToken.setAccessToken(null);
        store.save("token-b", anonymousToken);
        assertThat(store.revoke(null, "b")).isTrue();
        assertThat(store.findTokenDigestsByRoleId(6L)).isEmpty();
        store.save("token-b", anonymousToken);
        assertThat(store.revokeByUserId(20L)).isEqualTo(1);
        assertThat(store.revokeByUserId(20L)).isZero();
    }

    /** 批量停用会按 500 个一组处理：刚好跨组的用户和会话都不能漏。 */
    @Test
    void largeRevocationsCoverEveryGroup() {
        LongStream.rangeClosed(1, 501).forEach(id -> saved("u" + id, 10_000 + id, null));
        List<Long> users = new java.util.ArrayList<>(LongStream.rangeClosed(1, 501).mapToObj(id -> 10_000 + id).toList());
        users.add(null);
        users.add(10_001L);
        assertThat(store.revokeByUserIds(users)).isEqualTo(501);
        assertThat(store.revokeByUserIds(users)).isZero();
        assertThat(store.revokeByUserIds(List.of())).isZero();
        LongStream.rangeClosed(1, 501).forEach(id -> saved("s" + id, 20, in(Duration.ofHours(1))));
        assertThat(store.revokeByLoginId("sys_user:20")).isEqualTo(501);
        assertThat(keys("security:token:session:")).isEmpty();
    }

    @Test
    void browserHandlesAreNeverShared() {
        BrowserSessionStore handles = context.getBean(BrowserSessionStore.class);
        var binding = new BrowserSessionStore.Binding("digest", "pc", "react", 1L);
        handles.save("handle", binding, Duration.ofMinutes(1));
        assertThatThrownBy(() -> handles.save("handle", new BrowserSessionStore.Binding("other", "pc", "react", 1L), Duration.ofMinutes(1)))
            .isInstanceOfSatisfying(BrowserSessionException.class, failure -> assertThat(failure.status()).isEqualTo(503));
        assertThat(handles.find("handle")).isEqualTo(binding);
        redis.advance(Duration.ofMinutes(1));
        assertThat(handles.find("handle")).isNull();
    }
}
