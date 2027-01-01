package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.common.service.ConfigService;
import cn.hutool.core.lang.Dict;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 系统参数与配置中心：读取权限、取值校验、缓存一致、账号敏感开关、恢复默认与排序。 */
class ConfigTest extends BlackboxCase {

    private static final String REGISTER = "sys.account.registerUser";
    private static final String INVITE = "sys.account.inviteRegister";

    @Autowired
    private ConfigService configs;

    private final Map<String, Object> draft = Map.of("configName", "标题", "configKey", "biz.title", "configValue", "v1", "configType", "N");

    private String read(String key) {
        Api.Reply reply = admin.get("/system/config/configKey/" + key);
        ok(reply);
        return reply.data().asString();
    }

    private Long id(String key) {
        return value("select config_id from sys_config where config_key = ?", Long.class, key);
    }

    private JsonNode item(Api user, String key) {
        for (JsonNode group : user.get("/system/config/panel").data().path("groups")) {
            for (JsonNode item : group.path("items")) {
                if (key.equals(item.path("configKey").asString())) {
                    return item;
                }
            }
        }
        throw new AssertionError("config is not on the panel: " + key);
    }

    @Test
    void changesAreImmediatelyVisibleThroughTheCachedLookup() {
        assertThat(read("biz.title")).isEmpty();
        ok(admin.post("/system/config", draft));
        assertThat(read("biz.title")).isEqualTo("v1");
        ok(admin.put("/system/config", with(draft, "configId", id("biz.title"), "configValue", "v2")));
        assertThat(read("biz.title")).isEqualTo("v2");
        ok(admin.put("/system/config/updateByKey", Map.of("configKey", "biz.title", "configValue", "v3")));
        assertThat(read("biz.title")).isEqualTo("v3");
        assertThat(row("select config_name, config_type from sys_config where config_key = 'biz.title'")).containsEntry("config_name", "标题").containsEntry("config_type", "N");
        ok(admin.put("/system/config", with(draft, "configId", id("biz.title"), "configKey", "biz.renamed", "configValue", "v4")));
        assertThat(read("biz.title")).isEmpty();
        assertThat(read("biz.renamed")).isEqualTo("v4");
        ok(admin.delete("/system/config/" + id("biz.renamed")));
        assertThat(read("biz.renamed")).isEmpty();
        jdbc.update("update sys_config set config_value = 'direct' where config_key = 'sys.index.skinName'");
        read("sys.index.skinName");
        jdbc.update("update sys_config set config_value = 'again' where config_key = 'sys.index.skinName'");
        assertThat(read("sys.index.skinName")).isEqualTo("direct");
        ok(admin.delete("/system/config/refreshCache"));
        assertThat(read("sys.index.skinName")).isEqualTo("again");
    }

    @Test
    void readingByKeyIsLimitedToWhatEachRoleNeeds() {
        Api nobody = as();
        ok(nobody.get("/system/config/configKey/sys.oss.previewListResource"));
        assertThat(nobody.get("/system/config/configKey/sys.user.initPassword").status()).isEqualTo(403);
        assertThat(nobody.get("/system/config/configKey/" + REGISTER).status()).isEqualTo(403);
        Api creator = as("system:user:add");
        assertThat(creator.get("/system/config/configKey/sys.user.initPassword").data().asString()).isEqualTo("123456");
        assertThat(creator.get("/system/config/configKey/" + REGISTER).status()).isEqualTo(403);
        ok(as("system:config:query").get("/system/config/configKey/" + REGISTER));
    }

    @Test
    void uniquenessExistenceAndBuiltInProtection() {
        rejected(admin.post("/system/config", with(draft, "configKey", REGISTER)), "参数键名已存在");
        ok(admin.post("/system/config", draft));
        rejected(admin.put("/system/config", with(draft, "configId", id("biz.title"), "configKey", "sys.index.skinName")), "参数键名已存在");
        rejected(admin.put("/system/config", with(draft, "configId", 999, "configKey", "biz.other")), "参数配置不存在");
        rejected(admin.put("/system/config/updateByKey", Map.of("configKey", "biz.missing", "configValue", "x")), "操作失败");
        rejected(admin.delete("/system/config/" + id("biz.title") + ",1"), "内置参数【sys.index.skinName】不能删除");
        assertThat(count("select count(*) from sys_config where config_key in ('biz.title', 'sys.index.skinName')")).isEqualTo(2);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "configName    | ''        | 参数名称不能为空",
        "configKey     | ''        | 参数键名不能为空",
        "configValue   | ''        | 参数键值不能为空",
        "configType    | X         | 系统内置不合法",
        "valueType     | date      | 暂不支持的参数值类型: date",
        "groupKey      | unknown   | 配置分组不存在: unknown",
        "optionsJson   | {bad      | 配置选项 JSON 格式错误",
        "uiPropsJson   | {bad      | UI 属性 JSON 格式错误",
        "uiPropsJson   | [1]       | UI 属性 JSON 格式错误"
    })
    void invalidDefinitionsAreRejected(String field, String value, String reason) {
        rejected(admin.post("/system/config", with(draft, field, value)), reason);
        ok(admin.get("/system/config/panel"));
    }

    @Test
    void switchValuesMustBeBooleans() {
        Map<String, Object> toggle = with(draft, "valueType", "switch", "configValue", "true", "defaultValue", "false");
        rejected(admin.post("/system/config", with(toggle, "configValue", "1")), "参数键值只允许 true 或 false");
        rejected(admin.post("/system/config", with(toggle, "configValue", "TRUE")), "参数键值只允许 true 或 false");
        rejected(admin.post("/system/config", with(toggle, "defaultValue", "no")), "默认值只允许 true 或 false");
        ok(admin.post("/system/config", toggle));
        rejected(admin.put("/system/config/updateByKey", Map.of("configKey", "biz.title", "configValue", "on")), "参数键值只允许 true 或 false");
        assertThat(read("biz.title")).isEqualTo("true");
    }

    @Test
    void selectValuesMustBeOneOfTheOptions() {
        Map<String, Object> select = with(draft, "valueType", "select", "configValue", "a", "defaultValue", "b", "optionsJson", "[{\"label\":\"甲\",\"value\":\"a\"},{\"label\":\"乙\",\"value\":\"b\"}]");
        rejected(admin.post("/system/config", with(select, "optionsJson", "")), "下拉类型必须配置选项");
        rejected(admin.post("/system/config", with(select, "optionsJson", "[]")), "下拉类型必须配置选项");
        rejected(admin.post("/system/config", with(select, "configValue", "c")), "参数键值不在下拉选项范围内");
        rejected(admin.post("/system/config", with(select, "defaultValue", "c")), "默认值不在下拉选项范围内");
        ok(admin.post("/system/config", select));
        rejected(admin.put("/system/config/updateByKey", Map.of("configKey", "biz.title", "configValue", "c")), "不在下拉选项范围内");
        assertThat(texts(item(admin, "biz.title").path("options"), "label")).containsExactly("甲", "乙");
    }

    @Test
    void panelGroupsItemsInOrderAndExplainsWhatIsReadOnly() {
        ok(admin.post("/system/config", with(draft, "uiPropsJson", "{\"readonly\":true}", "displayOrder", 1, "groupKey", "theme", "defaultValue", "origin", "remark", "说明")));
        ok(admin.post("/system/config", with(draft, "configKey", "biz.first", "displayOrder", 0, "groupKey", "theme")));
        ok(admin.post("/system/config", with(draft, "configKey", "biz.loose", "groupKey", "")));
        jdbc.update("insert into sys_config(config_id, config_name, config_key, config_value, config_type, value_type, group_key, display_order) values (900, '旧类型', 'biz.legacy', 'x', 'N', 'json', 'gone', 3)");
        var groups = admin.get("/system/config/panel").data().path("groups");
        assertThat(texts(groups, "groupKey")).containsExactly("account", "theme", "resource", "advanced");
        assertThat(texts(groups, "groupName")).containsExactly("账号与登录", "界面与主题", "资源与文件", "高级配置");
        assertThat(texts(groups.path(1).path("items"), "configKey")).containsSubsequence("biz.first", "biz.title");
        assertThat(texts(groups.path(3).path("items"), "configKey")).contains("biz.loose", "biz.legacy");
        JsonNode first = item(admin, "biz.title");
        assertThat(first.path("configId").asLong()).isEqualTo(id("biz.title"));
        assertThat(first.path("configName").asString()).isEqualTo("标题");
        assertThat(first.path("configValue").asString()).isEqualTo("v1");
        assertThat(first.path("configType").asString()).isEqualTo("N");
        assertThat(first.path("valueType").asString()).isEqualTo("text");
        assertThat(first.path("defaultValue").asString()).isEqualTo("origin");
        assertThat(first.path("remark").asString()).isEqualTo("说明");
        assertThat(first.path("uiProps").path("readonly").asBoolean()).isTrue();
        assertThat(first.path("options").size()).isZero();
        assertThat(first.path("createTime").asString("")).isNotBlank();
        assertThat(first.path("updateTime").asString("")).isNotBlank();
        assertThat(groups.valueStream().map(group -> group.path("displayOrder").asInt()).toList()).isSorted().doesNotHaveDuplicates();
        assertThat(item(admin, "biz.title").path("editableReason").asString()).isEqualTo("该配置已标记为只读");
        assertThat(item(admin, "biz.legacy").path("editableReason").asString()).isEqualTo("该类型暂不支持在配置中心直接编辑");
        assertThat(item(admin, REGISTER).path("editable").asBoolean(false)).isTrue();
        Api editor = as("system:config:list", "system:config:edit");
        assertThat(item(editor, REGISTER).path("editableReason").asString()).isEqualTo("账号敏感配置仅超级管理员可编辑");
        assertThat(item(editor, "biz.first").path("editable").asBoolean(false)).isTrue();
        assertThat(item(as("system:config:list"), "biz.first").path("editableReason").asString()).isEqualTo("缺少 system:config:edit 权限");
    }

    @Test
    void accountSwitchesAreReservedForTheSuperAdministrator() {
        Api editor = as("system:config:edit", "system:config:add");
        for (String key : new String[]{REGISTER, INVITE, "sys.account.forgotPassword"}) {
            rejected(editor.put("/system/config/updateByKey", Map.of("configKey", key, "configValue", "true")), "仅超级管理员可修改该参数");
            jdbc.update("update sys_config set default_value = 'false' where config_key = ?", key);
            rejected(editor.post("/system/config/resetByKey", Map.of("configKey", key)), "仅超级管理员可修改该参数");
        }
        rejected(editor.put("/system/config", with(draft, "configId", id(REGISTER), "configKey", "biz.hijack")), "仅超级管理员可修改该参数");
        ok(editor.post("/system/config", draft));
        rejected(editor.put("/system/config", with(draft, "configId", id("biz.title"), "configKey", "sys.account.forgotPassword")), "");
        assertThat(count("select count(*) from sys_config where config_key like 'sys.account.%' and config_value = 'true'")).isZero();
    }

    @Test
    void accountSwitchesKeepTheirRulesWhenCreatedOrReset() {
        jdbc.update("delete from sys_config where config_key in (?, ?)", REGISTER, INVITE);
        Map<String, Object> register = with(draft, "configKey", REGISTER, "valueType", "switch", "configValue", "false", "defaultValue", "false");
        Map<String, Object> invite = with(draft, "configKey", INVITE, "valueType", "switch", "configValue", "true", "defaultValue", "true");
        rejected(as("system:config:add").post("/system/config", register), "仅超级管理员可修改该参数");
        assertThat(count("select count(*) from sys_config where config_key = ?", REGISTER)).isZero();
        ok(admin.post("/system/config", invite));
        assertThat(read(INVITE)).as("invitations need open registration").isEqualTo("false");
        jdbc.update("update sys_config set config_value = 'true' where config_key = ?", INVITE);
        ok(admin.post("/system/config", register));
        assertThat(value("select config_value from sys_config where config_key = ?", String.class, INVITE)).as("closing registration also closes invitations").isEqualTo("false");
        ok(admin.post("/system/config/resetByKey", Map.of("configKey", INVITE)));
        assertThat(read(INVITE)).isEqualTo("false");
        ok(admin.put("/system/config/updateByKey", Map.of("configKey", REGISTER, "configValue", "true")));
        ok(admin.put("/system/config/updateByKey", Map.of("configKey", INVITE, "configValue", "true")));
        assertThat(read(INVITE)).isEqualTo("true");
        ok(admin.post("/system/config/resetByKey", Map.of("configKey", REGISTER)));
        assertThat(read(INVITE)).isEqualTo("false");
    }

    /** 只提交部分内容时，按合并后的完整配置校验。 */
    @Test
    void partialChangesAreCheckedAgainstTheStoredDefinition() {
        ok(admin.post("/system/config", with(draft, "valueType", "select", "configValue", "a", "defaultValue", "a", "groupKey", "theme", "optionsJson", "[{\"label\":\"甲\",\"value\":\"a\"},{\"label\":\"乙\",\"value\":\"b\"}]")));
        rejected(admin.put("/system/config/updateByKey", Map.of("configKey", "biz.title", "configValue", "c")), "不在下拉选项范围内");
        rejected(admin.put("/system/config", with(draft, "configId", id("biz.title"), "configValue", "b", "optionsJson", "[{\"label\":\"乙\",\"value\":\"b\"}]")), "默认值不在下拉选项范围内");
        ok(admin.put("/system/config/updateByKey", Map.of("configKey", "biz.title", "configValue", "b")));
        assertThat(row("select * from sys_config where config_key = 'biz.title'")).containsEntry("config_value", "b").containsEntry("default_value", "a").containsEntry("group_key", "theme");
        jdbc.update("update sys_config set group_key = 'gone' where config_key = 'biz.title'");
        rejected(admin.put("/system/config/updateByKey", Map.of("configKey", "biz.title", "configValue", "a")), "配置分组不存在");
        jdbc.update("update sys_config set group_key = 'theme', ui_props_json = '{' where config_key = 'biz.title'");
        rejected(admin.put("/system/config/updateByKey", Map.of("configKey", "biz.title", "configValue", "a")), "UI 属性 JSON 格式错误");
    }

    @Test
    void invitationRegistrationDependsOnOpenRegistration() {
        ok(admin.put("/system/config/updateByKey", Map.of("configKey", INVITE, "configValue", "true")));
        assertThat(read(INVITE)).isEqualTo("false");
        ok(admin.put("/system/config/updateByKey", Map.of("configKey", REGISTER, "configValue", "true")));
        redis.advance(java.time.Duration.ofSeconds(6));
        ok(admin.put("/system/config/updateByKey", Map.of("configKey", INVITE, "configValue", "true")));
        assertThat(read(INVITE)).isEqualTo("true");
        ok(admin.put("/system/config/updateByKey", Map.of("configKey", REGISTER, "configValue", "false")));
        assertThat(read(INVITE)).isEqualTo("false");
        assertThat(value("select config_value from sys_config where config_key = ?", String.class, INVITE)).isEqualTo("false");
    }

    @Test
    void resettingRestoresTheDefault() {
        rejected(admin.post("/system/config/resetByKey", Map.of("configKey", "biz.missing")), "参数配置不存在");
        rejected(admin.post("/system/config/resetByKey", Map.of("configKey", "")), "不能为空");
        ok(admin.post("/system/config", with(draft, "defaultValue", "origin")));
        assertThat(read("biz.title")).isEqualTo("v1");
        Api.Reply reply = admin.post("/system/config/resetByKey", Map.of("configKey", "biz.title"));
        ok(reply);
        assertThat(reply.data().asString()).isEqualTo("origin");
        assertThat(read("biz.title")).isEqualTo("origin");
        ok(admin.post("/system/config", with(draft, "configKey", "biz.nodefault")));
        redis.advance(java.time.Duration.ofSeconds(6));
        jdbc.update("update sys_config set value_type = '', group_key = '' where config_key = 'biz.title'");
        ok(admin.post("/system/config/resetByKey", Map.of("configKey", "biz.title")));
        assertThat(row("select value_type from sys_config where config_key = 'biz.title'").get("value_type")).isEqualTo("text");
        redis.advance(java.time.Duration.ofSeconds(6));
        jdbc.update("update sys_config set value_type = 'switch', config_value = 'true' where config_key = 'biz.title'");
        rejected(admin.post("/system/config/resetByKey", Map.of("configKey", "biz.title")), "只允许 true 或 false");
        assertThat(value("select config_value from sys_config where config_key = 'biz.title'", String.class)).isEqualTo("true");
        rejected(admin.post("/system/config/resetByKey", Map.of("configKey", "biz.nodefault")), "没有默认值");
    }

    @Test
    void reorderingMovesItemsBetweenGroups() {
        ok(admin.put("/system/config/reorder", List.of(Map.of("configId", 1, "groupKey", "resource", "displayOrder", 7), Map.of("configId", 3, "groupKey", "theme", "displayOrder", 1))));
        assertThat(row("select group_key, display_order, config_value from sys_config where config_id = 1")).containsEntry("group_key", "resource").containsEntry("display_order", 7).containsEntry("config_value", "skin-purple");
        rejected(admin.put("/system/config/reorder", List.of()), "排序参数不能为空");
        rejected(admin.put("/system/config/reorder", List.of(Map.of("configId", 1, "groupKey", "nowhere", "displayOrder", 1))), "配置分组不存在");
        rejected(admin.put("/system/config/reorder", List.of(Map.of("configId", 1, "groupKey", "theme", "displayOrder", 9), Map.of("configId", 999, "groupKey", "theme", "displayOrder", 1))), "不存在的配置项");
        rejected(admin.put("/system/config/reorder", List.of(Map.of("configId", 1, "groupKey", "theme"))), "显示顺序不能为空");
        rejected(as("system:config:edit").put("/system/config/reorder", List.of(Map.of("configId", 1, "groupKey", "theme", "displayOrder", 1))), "仅超级管理员可调整配置顺序");
        assertThat(value("select display_order from sys_config where config_id = 1", Integer.class)).isEqualTo(7);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "?configName=%E4%BE%A7%E8%BE%B9%E6%A0%8F | sys.index.sideTheme",
        "?configKey=previewList                 | sys.oss.previewListResource",
        "?configType=N                          | ''",
        "?params%5BbeginTime%5D=2020-01-01 00:00:00&params%5BendTime%5D=2020-01-02 00:00:00 | sys.user.initPassword"
    })
    void listFilters(String query, String expected) {
        jdbc.update("update sys_config set create_time = '2020-01-01 12:00:00' where config_id = 2");
        assertThat(texts(admin.get("/system/config/list" + query).rows(), "configKey")).containsExactly(expected.isEmpty() ? new String[0] : expected.split(","));
    }

    @Test
    void detailAndExport() {
        assertThat(admin.get("/system/config/1").data().path("configKey").asString()).isEqualTo("sys.index.skinName");
        assertThat(excel(admin.send("POST", "/system/config/export?configKey=sideTheme", null, null))).singleElement()
            .satisfies(row -> assertThat(row).containsEntry("参数键名", "sys.index.sideTheme").containsEntry("参数键值", "theme-light"));
    }

    @Test
    void otherModulesReadTypedValues() {
        jdbc.update("insert into sys_config(config_id, config_name, config_key, config_value, config_type) values (901, 'o', 'biz.object', '{\"label\":\"甲\",\"value\":\"a\"}', 'N'), (902, 'a', 'biz.array', '[{\"label\":\"甲\",\"value\":\"a\"}]', 'N')");
        assertThat(configs.getConfigValue("biz.object")).startsWith("{");
        assertThat(configs.getConfigMap("biz.object").getStr("label")).isEqualTo("甲");
        assertThat(configs.getConfigArrayMap("biz.array")).singleElement().extracting(row -> ((Dict) row).getStr("value")).isEqualTo("a");
        assertThat(configs.getConfigObject("biz.object", cc.infoq.system.domain.vo.SysConfigOptionVo.class).getValue()).isEqualTo("a");
        assertThat(configs.getConfigArray("biz.array", cc.infoq.system.domain.vo.SysConfigOptionVo.class)).singleElement().extracting("label").isEqualTo("甲");
        assertThat(configs.getConfigMap("biz.none")).isNull();
        assertThat(configs.getConfigArrayMap("biz.none")).isNullOrEmpty();
        assertThat(configs.getConfigObject("biz.none", cc.infoq.system.domain.vo.SysConfigOptionVo.class)).isNull();
        assertThat(configs.getConfigArray("biz.none", cc.infoq.system.domain.vo.SysConfigOptionVo.class)).isEmpty();
    }

    @Test
    void selectsMayOmitTheDefault() {
        ok(admin.post("/system/config", with(draft, "valueType", "select", "configValue", "a", "optionsJson", "[{\"label\":\"甲\",\"value\":\"a\"}]")));
        assertThat(read("biz.title")).isEqualTo("a");
    }

    @Test
    void listIsOrderedByGroupThenDisplayOrder() {
        jdbc.update("update sys_config set display_order = 99 where config_id = 1");
        List<Map<String, Object>> expected = jdbc.queryForList("select config_id from sys_config order by group_key, display_order, config_id");
        assertThat(longs(admin.get("/system/config/list?pageSize=100").rows(), "configId")).hasSizeGreaterThan(5)
            .containsExactlyElementsOf(expected.stream().map(row -> (Long) row.get("config_id")).toList())
            .isNotEqualTo(jdbc.queryForList("select config_id from sys_config order by config_id", Long.class));
    }
}
