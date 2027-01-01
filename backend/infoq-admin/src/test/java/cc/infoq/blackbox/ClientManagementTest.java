package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.system.service.SysClientService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 登录客户端维护：标识生成、唯一性，以及修改后立即影响登录校验（缓存 30 天，必须主动失效）。 */
class ClientManagementTest extends BlackboxCase {

    @Autowired
    private SysClientService clients;

    private final Map<String, Object> draft = Map.of("clientKey", "tv", "clientSecret", "tv123", "grantTypeList", List.of("password", "email"),
        "deviceType", "tv", "activeTimeout", 60, "timeout", 120, "status", "0");

    @Test
    void createDerivesTheClientIdFromKeyAndSecret() {
        ok(admin.post("/system/client", draft));
        assertThat(row("select * from sys_client where client_key = 'tv'")).containsEntry("client_id", cn.hutool.crypto.SecureUtil.md5("tvtv123"))
            .containsEntry("grant_type", "password,email").containsEntry("device_type", "tv").containsEntry("status", "0");
        rejected(admin.post("/system/client", with(draft, "clientSecret", "other")), "客户端key已存在");
    }

    @Test
    void editAndStatusChangesReachTheCachedClientImmediately() {
        assertThat(clients.queryByClientId(Api.PC_CLIENT).getDeviceType()).isEqualTo("pc");
        ok(admin.put("/system/client", with(draft, "id", 1, "clientKey", "pc", "clientSecret", "pc123", "deviceType", "desktop", "grantTypeList", List.of("password"))));
        assertThat(clients.queryByClientId(Api.PC_CLIENT).getDeviceType()).isEqualTo("desktop");
        assertThat(clients.queryByClientId(Api.PC_CLIENT).getGrantType()).isEqualTo("password");
        ok(admin.put("/system/client/changeStatus", Map.of("clientId", Api.PC_CLIENT, "status", "1")));
        assertThat(clients.queryByClientId(Api.PC_CLIENT).getStatus()).isEqualTo("1");
        ok(admin.delete("/system/client/1"));
        assertThat(clients.queryByClientId(Api.PC_CLIENT)).isNull();
    }

    @Test
    void editRules() {
        rejected(admin.put("/system/client", with(draft, "id", 1, "clientKey", "app")), "客户端key已存在");
        rejected(admin.put("/system/client", draft), "id不能为空");
        assertThat(admin.put("/system/client", with(draft, "id", 999)).code()).isEqualTo(500);
        assertThat(admin.put("/system/client/changeStatus", Map.of("clientId", "missing", "status", "1")).code()).isEqualTo(500);
        rejected(admin.put("/system/client/changeStatus", Map.of("status", "1")), "客户端id不能为空");
        rejected(admin.put("/system/client/changeStatus", Map.of("clientId", Api.PC_CLIENT)), "状态不能为空");
        rejected(admin.put("/system/client/changeStatus", Map.of("clientId", Api.PC_CLIENT, "status", "2")), "状态不合法");
        rejected(admin.post("/system/client", with(draft, "clientKey", "k".repeat(33))), "客户端key长度不能超过32个字符");
        rejected(admin.post("/system/client", with(draft, "grantTypeList", null)), "授权类型不能为空");
        assertThat(value("select status from sys_client where id = 1", String.class)).isEqualTo("0");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                          | pc,app,miniapp",
        "?clientKey=app            | app",
        "?clientSecret=app123      | app",
        "?status=1                 | app",
        "?clientId=e5cd7e4891bf95d1d19206ce24a7b32e | pc",
        "?clientKey=pp             | ''"
    })
    void listFilters(String query, String expected) {
        jdbc.update("update sys_client set status = '1' where id = 2");
        Api.Reply reply = admin.get("/system/client/list" + (query == null ? "" : query));
        assertThat(texts(reply.rows(), "clientKey")).containsExactly(expected.isEmpty() ? new String[0] : expected.split(","));
    }

    @Test
    void detailSplitsGrantTypesAndExportFollowsFilters() {
        jdbc.update("update sys_client set grant_type = 'password,email' where id = 2");
        assertThat(admin.get("/system/client/2").data().path("grantTypeList").valueStream().map(node -> node.asString()).toList()).containsExactly("password", "email");
        assertThat(admin.get("/system/client/list?clientKey=app").rows().path(0).path("grantTypeList").size()).isEqualTo(2);
        assertThat(admin.get("/system/client/999").data().isNull()).isTrue();
        assertThat(excel(admin.send("POST", "/system/client/export?clientKey=app", null, null))).singleElement()
            .satisfies(row -> assertThat(row).containsEntry("客户端key", "app").containsEntry("状态", "正常"));
        assertThat(admin.delete("/system/client/999").code()).isEqualTo(500);
    }

    @Test
    void clientsLookedUpBeforeTheyExistAreFoundOnceCreated() {
        String id = cn.hutool.crypto.SecureUtil.md5("tvtv123");
        assertThat(clients.queryByClientId(id)).isNull();
        ok(admin.post("/system/client", draft));
        assertThat(clients.queryByClientId(id).getClientKey()).isEqualTo("tv");
    }
}
