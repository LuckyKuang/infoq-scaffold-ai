package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 操作日志、登录日志、在线会话与强制下线、服务器和数据源监控。 */
class AuditAndOnlineTest extends BlackboxCase {

    private static List<Long> ids(String expected) {
        return expected.isEmpty() ? List.of() : Arrays.stream(expected.split(",")).map(Long::valueOf).toList();
    }

    @Test
    void operationsAreRecordedWithActorInputAndResult() {
        ok(admin.post("/system/post", Map.of("deptId", 103, "postCode", "qa", "postName", "测试岗", "postSort", 1, "status", "0")));
        Map<String, Object> log = row("select * from sys_oper_log");
        assertThat(log).containsEntry("title", "岗位管理").containsEntry("business_type", 1).containsEntry("request_method", "POST").containsEntry("oper_name", "admin")
            .containsEntry("oper_url", "/system/post").containsEntry("oper_ip", "127.0.0.1").containsEntry("status", 0);
        assertThat((String) log.get("method")).endsWith("SysPostController.add()");
        assertThat((String) log.get("oper_param")).contains("测试岗");
        assertThat((String) log.get("json_result")).contains("操作成功");
        assertThat((Long) log.get("cost_time")).isNotNegative();
        assertThat(log.get("oper_time")).isNotNull();
    }

    @Test
    void failedOperationsKeepTheReason() {
        Api.Reply reply = admin.delete("/system/role/1");
        assertThat(reply.code()).isNotEqualTo(200);
        Map<String, Object> log = row("select * from sys_oper_log where oper_url = '/system/role/1'");
        assertThat(log).containsEntry("status", 1).containsEntry("business_type", 3).containsEntry("error_msg", reply.msg());
    }

    private void operations() {
        jdbc.update("insert into sys_oper_log(oper_id, title, business_type, oper_name, oper_ip, status, oper_time, oper_url) values"
            + " (1, '用户管理', 1, 'admin', '10.0.0.1', 0, '2026-01-01 00:00:00', '/a'), (2, '角色管理', 2, 'alice', '10.0.0.2', 1, '2026-01-02 00:00:00', '/b'),"
            + " (3, '用户导入', 6, 'alice', '10.9.0.3', 0, '2026-01-03 00:00:00', '/c')");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                        | 3,2,1",
        "?operIp=10.0.           | 2,1",
        "?title=%E7%94%A8%E6%88%B7 | 3,1",
        "?businessType=2         | 2",
        "?businessType=0         | 3,2,1",
        "?businessTypes=1,6      | 3,1",
        "?status=1               | 2",
        "?operName=ali           | 3,2",
        "?params%5BbeginTime%5D=2026-01-02 00:00:00&params%5BendTime%5D=2026-01-02 23:59:59 | 2",
        "?orderByColumn=operTime&isAsc=ascending | 1,2,3",
        "?pageNum=2&pageSize=2   | 1"
    })
    void operationLogFilters(String query, String expected) {
        operations();
        assertThat(longs(admin.get("/monitor/operLog/list" + (query == null ? "" : query)).rows(), "operId")).containsExactlyElementsOf(ids(expected));
    }

    @Test
    void operationLogExportDeleteAndClean() {
        operations();
        assertThat(excel(admin.send("POST", "/monitor/operLog/export?operName=alice", null, null))).hasSize(2)
            .first().satisfies(row -> assertThat(row).containsEntry("操作模块", "用户导入").containsEntry("操作人员", "alice"));
        ok(admin.delete("/monitor/operLog/1,2"));
        assertThat(jdbc.queryForList("select oper_id from sys_oper_log where oper_id < 10", Long.class)).containsExactly(3L);
        assertThat(admin.delete("/monitor/operLog/999").code()).isEqualTo(500);
        ok(admin.delete("/monitor/operLog/clean"));
        assertThat(jdbc.queryForList("select title from sys_oper_log where oper_id < 10", String.class)).isEmpty();
    }

    private void logins() {
        jdbc.update("insert into sys_login_info(info_id, user_name, ipaddr, status, msg, login_time) values (1, 'admin', '10.0.0.1', '0', '登录成功', '2026-01-01 00:00:00'),"
            + " (2, 'alice', '10.0.0.2', '1', '密码错误', '2026-01-02 00:00:00'), (3, 'malice', '10.9.0.3', '0', '登录成功', '2026-01-03 00:00:00')");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                        | 3,2,1",
        "?ipaddr=10.0.           | 2,1",
        "?status=1               | 2",
        "?userName=alice         | 3,2",
        "?params%5BbeginTime%5D=2026-01-02 00:00:00&params%5BendTime%5D=2026-01-02 23:59:59 | 2",
        "?orderByColumn=loginTime&isAsc=ascending | 1,2,3"
    })
    void loginLogFilters(String query, String expected) {
        logins();
        assertThat(longs(admin.get("/monitor/loginInfo/list" + (query == null ? "" : query)).rows(), "infoId")).containsExactlyElementsOf(ids(expected));
        if (query != null && !query.contains("orderBy")) {
            assertThat(excel(admin.send("POST", "/monitor/loginInfo/export" + query, null, null))).hasSize(ids(expected).size());
        }
    }

    @Test
    void loginLogDeleteCleanAndUnlock() {
        logins();
        assertThat(excel(admin.send("POST", "/monitor/loginInfo/export", null, null))).hasSize(3).first().satisfies(row -> assertThat(row).containsEntry("用户账号", "malice"));
        ok(admin.delete("/monitor/loginInfo/1,2"));
        assertThat(jdbc.queryForList("select info_id from sys_login_info", Long.class)).containsExactly(3L);
        assertThat(admin.delete("/monitor/loginInfo/999").code()).isEqualTo(500);
        ok(admin.delete("/monitor/loginInfo/clean"));
        assertThat(count("select count(*) from sys_login_info")).isZero();
        ok(admin.get("/monitor/loginInfo/unlock/nobody"));
    }

    @Test
    void onlineSessionsAreListedFilteredAndCanBeEnded() {
        accounts.user(8701L, "alice", 103L);
        Api alice = loggedIn(login(password("alice", "admin123")));
        Api second = loggedIn(login(password("alice", "admin123")));
        assertThat(texts(admin.get("/monitor/online/list").rows(), "userName")).containsExactlyInAnyOrder("admin", "alice", "alice");
        assertThat(admin.get("/monitor/online/list?userName=alice").total()).isEqualTo(2);
        assertThat(admin.get("/monitor/online/list?userName=ali").total()).isZero();
        assertThat(admin.get("/monitor/online/list?ipaddr=127.0.0.1").total()).isEqualTo(2);
        assertThat(admin.get("/monitor/online/list?ipaddr=10.0.0.1").total()).isZero();
        var session = admin.get("/monitor/online/list?userName=alice").rows().path(0);
        assertThat(session.path("deptName").asString()).isEqualTo(value("select dept_name from sys_dept where dept_id = 103", String.class));
        assertThat(session.path("deviceType").asString()).isEqualTo("pc");
        assertThat(session.path("tokenId").asString()).matches("[0-9a-f]{64}");
        for (var row : admin.get("/monitor/online/list?userName=alice").rows()) {
            ok(admin.delete("/monitor/online/" + row.path("tokenId").asString()));
        }
        assertThat(alice.get("/system/user/getInfo").status()).isEqualTo(401);
        assertThat(second.get("/system/user/getInfo").status()).isEqualTo(401);
        assertThat(texts(admin.get("/monitor/online/list").rows(), "userName")).containsExactly("admin");
    }

    @Test
    void endedSessionsThatAreStillStoredAreNotListed() {
        accounts.user(8701L, "alice", 103L);
        loggedIn(login(password("alice", "admin123")));
        String digest = admin.get("/monitor/online/list?userName=alice").rows().path(0).path("tokenId").asString();
        String key = redis.keys().stream().filter(name -> name.endsWith(digest) && cc.infoq.common.redis.utils.RedisUtils.getCacheObject(name) instanceof cc.infoq.common.security.auth.SecurityTokenSession).findFirst().orElseThrow();
        long past = System.currentTimeMillis() - 1000;
        for (boolean idle : new boolean[]{false, true}) {
            cc.infoq.common.security.auth.SecurityTokenSession session = cc.infoq.common.redis.utils.RedisUtils.getCacheObject(key);
            session.setExpireTime(idle ? System.currentTimeMillis() + 60_000 : past);
            session.setActiveExpireTime(idle ? past : null);
            cc.infoq.common.redis.utils.RedisUtils.setCacheObject(key, session);
            assertThat(admin.get("/monitor/online/list?userName=alice").total()).isZero();
        }
    }

    @Test
    void usersManageOnlyTheirOwnDevices() {
        accounts.user(8701L, "alice", 103L);
        accounts.user(8702L, "bob", 103L);
        Api alice = loggedIn(login(password("alice", "admin123")));
        Api phone = loggedIn(login(password("alice", "admin123")));
        Api bob = loggedIn(login(password("bob", "admin123")));
        String bobSession = bob.get("/monitor/online").rows().path(0).path("tokenId").asString();
        assertThat(texts(alice.get("/monitor/online").rows(), "userName")).containsExactly("alice", "alice");
        ok(alice.delete("/monitor/online/myself/" + bobSession));
        ok(alice.delete("/monitor/online/myself/missing"));
        ok(bob.get("/system/user/getInfo"));
        assertThat(alice.delete("/monitor/online/" + bobSession).status()).isEqualTo(403);
        ok(phone.send("POST", "/auth/logout", null, null));
        String own = alice.get("/monitor/online").rows().path(0).path("tokenId").asString();
        ok(alice.delete("/monitor/online/myself/" + own));
        assertThat(alice.get("/monitor/online").status()).isEqualTo(401);
    }

    @Test
    void serverFiguresAreConsistent() {
        var data = admin.get("/monitor/server").data();
        assertThat(data.path("cpu").path("cpuNum").asInt()).isPositive();
        assertThat(data.path("cpu").path("used").asDouble() + data.path("cpu").path("sys").asDouble() + data.path("cpu").path("free").asDouble() + data.path("cpu").path("wait").asDouble()).isBetween(99.0, 101.0);
        assertThat(data.path("mem").path("used").asDouble() + data.path("mem").path("free").asDouble()).isCloseTo(data.path("mem").path("total").asDouble(), org.assertj.core.data.Offset.offset(0.05));
        assertThat(data.path("jvm").path("used").asDouble()).isPositive().isLessThanOrEqualTo(data.path("jvm").path("max").asDouble());
        var jvm = data.path("jvm");
        assertThat(jvm.path("used").asDouble() + jvm.path("free").asDouble()).isCloseTo(jvm.path("total").asDouble(), org.assertj.core.data.Offset.offset(0.05));
        assertThat(jvm.path("usage").asDouble()).isCloseTo(jvm.path("used").asDouble() * 100 / jvm.path("total").asDouble(), org.assertj.core.data.Offset.offset(0.1));
        assertThat(jvm.path("name").asString()).isEqualTo(System.getProperty("java.vm.name"));
        assertThat(jvm.path("startTime").asString()).matches("\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}");
        assertThat(jvm.path("runTime").asString()).isNotBlank();
        assertThat(data.path("sys").path("osArch").asString()).isEqualTo(System.getProperty("os.arch"));
        assertThat(data.path("jvm").path("version").asString()).isEqualTo(System.getProperty("java.version"));
        assertThat(data.path("sys").path("osName").asString()).isEqualTo(System.getProperty("os.name"));
        assertThat(data.path("sysFiles").size()).isPositive();
    }

    @Test
    void dataSourceFiguresDescribeTheRealPool() {
        var data = admin.get("/monitor/dataSource").data();
        assertThat(data.path("summary").path("dataSourceCount").asInt()).isEqualTo(1);
        var pool = data.path("items").path(0);
        assertThat(pool.path("name").asString()).isEqualTo("master");
        assertThat(pool.path("dbType").asString()).isEqualTo(jdbc.execute((org.springframework.jdbc.core.ConnectionCallback<String>) connection -> connection.getMetaData().getDatabaseProductName()));
        assertThat(pool.path("running").asBoolean()).isTrue();
        assertThat(pool.path("state").asString()).isEqualTo("RUNNING");
        assertThat(pool.path("activeConnections").asInt() + pool.path("idleConnections").asInt()).isEqualTo(pool.path("totalConnections").asInt());
        assertThat(data.path("summary").path("maximumPoolSize").asInt()).isEqualTo(pool.path("maximumPoolSize").asInt()).isPositive();
    }

    @Test
    void livenessIsPublicAndRootDescribesTheService() {
        assertThat(anonymous.get("/monitor/health").text()).isEqualTo("ok");
        assertThat(anonymous.get("/monitor/health/liveness").text()).isEqualTo("ok");
        assertThat(anonymous.get("/").text()).contains("infoq-scaffold-backend").contains("请通过前端地址访问");
    }

    /** 在线列表只展示仍然有效的会话：缺失、过期、空闲超时或没有在线信息的都不展示。 */
    @Test
    void endedSessionsDisappearFromTheOnlineList() {
        for (long id = 8701; id <= 8704; id++) {
            accounts.user(id, "user" + id, 103L);
        }
        String[] tokens = new String[4];
        for (int i = 0; i < 4; i++) {
            tokens[i] = login(password("user" + (8701 + i), "admin123")).data().path("access_token").asString();
        }
        assertThat(admin.get("/monitor/online/list").total()).isEqualTo(5);
        var store = context.getBean(cc.infoq.common.security.auth.SecurityTokenStore.class);
        var service = context.getBean(cc.infoq.common.security.auth.SecurityTokenService.class);
        java.util.function.BiConsumer<String, java.util.function.Consumer<cc.infoq.common.security.auth.SecurityTokenSession>> change = (token, edit) -> {
            var session = store.findByDigest(service.digest(token)).orElseThrow();
            edit.accept(session);
            store.save(token, session);
        };
        change.accept(tokens[0], session -> session.setExpireTime(System.currentTimeMillis() + 1));
        change.accept(tokens[1], session -> session.setActiveExpireTime(System.currentTimeMillis() - 1));
        change.accept(tokens[2], session -> session.setOnlineUser(null));
        accounts.user(8705L, "user8705", 103L);
        String detached = login(password("user8705", "admin123")).data().path("access_token").asString();
        change.accept(detached, session -> {
            session.setOnlineUser(null);
            session.setAccessToken(null);
        });
        cc.infoq.common.redis.utils.RedisUtils.setCacheObject("online_tokens:unknown", new cc.infoq.common.domain.dto.UserOnlineDTO());
        cc.infoq.common.redis.utils.RedisUtils.setCacheObject("online_tokens:", new cc.infoq.common.domain.dto.UserOnlineDTO());
        assertThat(texts(admin.get("/monitor/online/list").rows(), "userName")).contains("admin", "user8704").doesNotContain("user8701", "user8702", "user8705");
    }

    /** 登录日志在请求结束之后才异步写入，此时容器已回收请求对象，来源信息仍必须完整。 */
    @Test
    void loginsAreAuditedCompletelyAfterTheRequestHasEnded() {
        accounts.user(8701L, "alice", 103L);
        Api browser = anonymous.header("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36").encrypted();
        async.hold();
        Api.Reply success = browser.post("/auth/login", password("alice", "admin123"));
        ok(success);
        rejected(browser.header("x-client-key", "kiosk").header("x-device-type", "tv").post("/auth/login", password("alice", "wrong-password")), "密码");
        assertThat(anonymous.get("/monitor/health").text()).isEqualTo("ok");
        assertThat(count("select count(*) from sys_login_info where user_name = 'alice'")).isZero();
        async.release();
        List<Map<String, Object>> logs = jdbc.queryForList("select * from sys_login_info where user_name = 'alice' order by status");
        assertThat(logs).hasSize(2).allSatisfy(log -> assertThat(log).containsEntry("browser", "Chrome").containsEntry("os", "Linux")
            .containsEntry("ipaddr", "127.0.0.1").containsEntry("login_location", "内网IP"));
        assertThat(logs.getFirst()).containsEntry("status", "0").containsEntry("client_key", "pc").containsEntry("device_type", "pc").containsEntry("msg", "登录成功");
        assertThat(logs.getLast()).containsEntry("status", "1").containsEntry("client_key", "kiosk").containsEntry("device_type", "tv");
        var session = admin.get("/monitor/online/list?userName=alice").rows().path(0);
        assertThat(session.path("browser").asString()).isEqualTo("Chrome");
        assertThat(session.path("os").asString()).isEqualTo("Linux");
    }

    @Test
    void loginsWithoutABrowserHeaderAreRecorded() {
        accounts.user(8701L, "alice", 103L);
        Map<String, Object> body = password("alice", "admin123");
        ok(anonymous.header("User-Agent", "").header("clientid", Api.PC_CLIENT).encrypted().post("/auth/login", body));
        assertThat(row("select browser, os from sys_login_info where user_name = 'alice'")).containsEntry("browser", "").containsEntry("os", "");
    }

    /** 会话详情即使丢失了在线信息，也能从登录人资料完整补回。 */
    @Test
    void onlineDetailsAreRebuiltFromTheSignedInUser() {
        accounts.user(8701L, "alice", 103L);
        String token = login(password("alice", "admin123")).data().path("access_token").asString();
        var before = admin.get("/monitor/online/list?userName=alice").rows().path(0);
        var store = context.getBean(cc.infoq.common.security.auth.SecurityTokenStore.class);
        var session = store.findByDigest(context.getBean(cc.infoq.common.security.auth.SecurityTokenService.class).digest(token)).orElseThrow();
        session.setOnlineUser(null);
        var user = session.getLoginUser();
        user.setBrowser("Firefox");
        user.setOs("Linux");
        user.setIpaddr("10.1.2.3");
        user.setLoginLocation("内网IP");
        store.save(token, session);
        var after = admin.get("/monitor/online/list?userName=alice").rows().path(0);
        assertThat(after.path("browser").asString()).isEqualTo("Firefox");
        assertThat(after.path("os").asString()).isEqualTo("Linux");
        assertThat(after.path("ipaddr").asString()).isEqualTo("10.1.2.3");
        assertThat(after.path("loginLocation").asString()).isEqualTo("内网IP");
        for (String unchanged : new String[]{"userName", "deptName", "clientKey", "deviceType", "loginTime"}) {
            assertThat(before.path(unchanged).asString("")).as(unchanged).isNotBlank();
            assertThat(after.path(unchanged)).as(unchanged).isEqualTo(before.path(unchanged));
        }
    }

    /** 退出后令牌进入撤销名单直到原本的到期时间，会话索引不再引用它；不会过期的令牌则永久保留在名单里。 */
    @Test
    void loggingOutRevokesTheTokenForItsRemainingLifetime() {
        accounts.user(8701L, "alice", 103L);
        var tokens = context.getBean(cc.infoq.common.security.auth.SecurityTokenService.class);
        var store = context.getBean(cc.infoq.common.security.auth.SecurityTokenStore.class);
        for (boolean endless : new boolean[]{false, true}) {
            String token = login(password("alice", "admin123")).data().path("access_token").asString();
            String digest = tokens.digest(token);
            if (endless) {
                var session = store.findByDigest(digest).orElseThrow();
                session.setExpireTime(-1L);
                store.save(token, session);
            }
            ok(anonymous.bearer(token).send("POST", "/auth/logout", null, null));
            String revoked = redis.keys().stream().filter(key -> key.endsWith(digest)).reduce((first, second) -> {
                throw new AssertionError("only the revocation mark may remain");
            }).orElseThrow();
            if (endless) {
                assertThat(redis.ttlMillis(revoked)).isEqualTo(-1);
            } else {
                assertThat(redis.ttlMillis(revoked)).isPositive();
            }
            assertThat(store.findTokenDigestsByUserId(8701L)).doesNotContain(digest);
            assertThat(store.findTokenDigestsByLoginId("sys_user:8701")).doesNotContain(digest);
        }
    }

    /** 踢下线的调用方需要知道真正结束了多少个会话。 */
    @Test
    void endingSessionsReportsHowManyWereEnded() {
        accounts.role(8701L, "ended", "1", "system:user:list");
        accounts.user(8701L, "alice", 103L, 8701L);
        accounts.user(8702L, "bob", 103L);
        var tokens = context.getBean(cc.infoq.common.security.auth.SecurityTokenService.class);
        java.util.List<java.util.function.IntSupplier> ways = java.util.List.of(() -> tokens.revokeByUserId(8701L), () -> tokens.revokeByLoginId("sys_user:8701"),
            () -> tokens.revokeByUserIds(java.util.List.of(8701L, 8702L)), () -> tokens.revokeByRoleId(8701L));
        int[] expected = {2, 2, 3, 2};
        for (int i = 0; i < expected.length; i++) {
            redis.advance(java.time.Duration.ofMinutes(1));
            Api first = loggedIn(login(password("alice", "admin123")));
            Api second = loggedIn(login(password("alice", "admin123")));
            Api bob = loggedIn(login(password("bob", "admin123")));
            assertThat(ways.get(i).getAsInt()).as("way %s", i).isEqualTo(expected[i]);
            assertThat(java.util.List.of(first.get("/system/user/getInfo").status(), second.get("/system/user/getInfo").status())).containsOnly(401);
            assertThat(bob.get("/system/user/getInfo").status()).isEqualTo(i == 2 ? 401 : 200);
            tokens.revokeByUserId(8702L);
        }
    }

    @Test
    void ownSessionsWithoutOnlineDetailsAreSkipped() {
        accounts.user(8701L, "alice", 103L);
        String token = login(password("alice", "admin123")).data().path("access_token").asString();
        Api alice = anonymous.bearer(token);
        var store = context.getBean(cc.infoq.common.security.auth.SecurityTokenStore.class);
        var session = store.findByDigest(context.getBean(cc.infoq.common.security.auth.SecurityTokenService.class).digest(token)).orElseThrow();
        session.setOnlineUser(null);
        store.save(token, session);
        cc.infoq.common.redis.utils.RedisUtils.deleteObject("online_tokens:" + token);
        assertThat(alice.get("/monitor/online").total()).isZero();
    }

    /** 短时效客户端的登录不能让长时效会话脱离管理：之后停用用户仍必须让所有会话失效。 */
    @Test
    void disablingAUserEndsLongSessionsEvenAfterAShorterLogin() {
        accounts.user(8701L, "alice", 103L);
        jdbc.update("update sys_client set timeout = 604800 where client_id = ?", Api.PC_CLIENT);
        String week = login(password("alice", "admin123")).data().path("access_token").asString();
        jdbc.update("update sys_client set timeout = 3600 where client_id = ?", Api.PC_CLIENT);
        redis.client().getKeys().deleteByPattern("*sys_client*");
        login(password("alice", "admin123"));
        redis.advance(java.time.Duration.ofHours(2));
        ok(anonymous.bearer(week).get("/system/user/profile"));
        ok(anonymous.bearer(accounts.token(1L)).put("/system/user/changeStatus", Map.of("userId", 8701, "status", "1")));
        assertThat(anonymous.bearer(week).get("/system/user/profile").code()).isEqualTo(401);
    }
}
