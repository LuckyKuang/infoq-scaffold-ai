package cc.infoq.blackbox;

import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.common.service.DictService;
import cc.infoq.system.service.SysDictTypeService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 字典类型与字典数据：唯一性、缓存一致性、删除保护以及标签翻译。 */
class DictionaryTest extends BlackboxCase {

    @Autowired
    private DictService dictionary;
    @Autowired
    private SysDictTypeService types;

    private final Map<String, Object> type = Map.of("dictName", "颜色", "dictType", "biz_color");
    private final Map<String, Object> red = Map.of("dictType", "biz_color", "dictLabel", "红", "dictValue", "r", "dictSort", 2);

    private Long typeId(String name) {
        return value("select dict_id from sys_dict_type where dict_type = ?", Long.class, name);
    }

    private Long code(String label) {
        return value("select dict_code from sys_dict_data where dict_label = ?", Long.class, label);
    }

    private java.util.List<String> labels(String dictType) {
        return texts(admin.get("/system/dict/data/type/" + dictType).data(), "dictLabel");
    }

    @Test
    void everyChangeIsVisibleThroughTheCachedLookup() {
        assertThat(labels("biz_color")).isEmpty();
        assertThat(dictionary.getDictType("biz_color")).isNull();
        ok(admin.post("/system/dict/type", type));
        assertThat(dictionary.getDictType("biz_color").getDictName()).isEqualTo("颜色");
        ok(admin.post("/system/dict/data", red));
        ok(admin.post("/system/dict/data", with(red, "dictLabel", "蓝", "dictValue", "b", "dictSort", 1)));
        assertThat(labels("biz_color")).containsExactly("蓝", "红");
        ok(admin.put("/system/dict/data", with(red, "dictCode", code("红"), "dictLabel", "大红")));
        assertThat(labels("biz_color")).containsExactly("蓝", "大红");
        ok(admin.delete("/system/dict/data/" + code("蓝")));
        assertThat(labels("biz_color")).containsExactly("大红");
        ok(admin.put("/system/dict/type", Map.of("dictId", typeId("biz_color"), "dictName", "新颜色", "dictType", "biz_colour")));
        assertThat(labels("biz_color")).isEmpty();
        assertThat(labels("biz_colour")).containsExactly("大红");
        assertThat(dictionary.getDictType("biz_colour").getDictName()).isEqualTo("新颜色");
        assertThat(dictionary.getDictType("biz_color")).isNull();
    }

    @Test
    void movingAnItemToAnotherTypeRefreshesBothTypes() {
        ok(admin.post("/system/dict/type", type));
        ok(admin.post("/system/dict/type", Map.of("dictName", "尺寸", "dictType", "biz_size")));
        ok(admin.post("/system/dict/data", red));
        assertThat(labels("biz_color")).containsExactly("红");
        ok(admin.put("/system/dict/data", with(red, "dictCode", code("红"), "dictType", "biz_size")));
        assertThat(labels("biz_color")).isEmpty();
        assertThat(labels("biz_size")).containsExactly("红");
    }

    @Test
    void manualDatabaseChangesAppearAfterACacheRefresh() {
        assertThat(labels("sys_user_sex")).containsExactly("男", "女", "未知");
        jdbc.update("update sys_dict_data set dict_label = '先生' where dict_type = 'sys_user_sex' and dict_value = '0'");
        assertThat(labels("sys_user_sex")).contains("男");
        ok(admin.delete("/system/dict/type/refreshCache"));
        assertThat(labels("sys_user_sex")).contains("先生");
    }

    @Test
    void deletedTypesDisappearFromTheCachedLookup() {
        ok(admin.post("/system/dict/type", type));
        assertThat(types.selectDictTypeByType("biz_color")).isNotNull();
        jdbc.update("update sys_dict_type set dict_name = '手工改名' where dict_type = 'biz_color'");
        assertThat(types.selectDictTypeByType("biz_color").getDictName()).isNotEqualTo("手工改名");
        ok(admin.delete("/system/dict/type/refreshCache"));
        assertThat(types.selectDictTypeByType("biz_color").getDictName()).isEqualTo("手工改名");
        ok(admin.put("/system/dict/type", Map.of("dictId", typeId("biz_color"), "dictName", "再次改名", "dictType", "biz_color")));
        assertThat(types.selectDictTypeByType("biz_color").getDictName()).isEqualTo("再次改名");
        jdbc.update("insert into sys_dict_data(dict_code, dict_sort, dict_label, dict_value, dict_type) values (9901, 1, '红', 'red', 'biz_color')");
        ok(admin.delete("/system/dict/type/refreshCache"));
        assertThat(labels("biz_color")).containsExactly("红");
        assertThat(types.selectDictTypeByType("biz_color")).as("cached before the deletion").isNotNull();
        jdbc.update("delete from sys_dict_data where dict_code = 9901");
        ok(admin.delete("/system/dict/type/" + typeId("biz_color")));
        assertThat(types.selectDictTypeByType("biz_color")).isNull();
        assertThat(labels("biz_color")).isEmpty();
    }

    @Test
    void typeRules() {
        ok(admin.post("/system/dict/type", type));
        rejected(admin.post("/system/dict/type", with(type, "dictName", "重复")), "字典类型已存在");
        rejected(admin.put("/system/dict/type", Map.of("dictId", typeId("biz_color"), "dictName", "颜色", "dictType", "sys_user_sex")), "字典类型已存在");
        ok(admin.put("/system/dict/type", Map.of("dictId", typeId("biz_color"), "dictName", "只改名称", "dictType", "biz_color")));
        rejected(admin.put("/system/dict/type", Map.of("dictId", 999, "dictName", "无", "dictType", "nothing")), "字典类型不存在");
        rejected(admin.post("/system/dict/type", with(type, "dictType", "1abc")), "字典类型必须以字母开头");
        rejected(admin.post("/system/dict/type", with(type, "dictType", "Abc")), "字典类型必须以字母开头");
        rejected(admin.post("/system/dict/type", with(type, "dictType", "a".repeat(101))), "不能超过100个字符");
        rejected(admin.post("/system/dict/type", with(type, "dictName", "")), "字典名称不能为空");
        rejected(admin.delete("/system/dict/type/" + typeId("biz_color") + "," + typeId("sys_user_sex")), "用户性别已分配,不能删除");
        assertThat(count("select count(*) from sys_dict_type where dict_type in ('biz_color', 'sys_user_sex')")).isEqualTo(2);
        ok(admin.delete("/system/dict/type/" + typeId("biz_color")));
        assertThat(count("select count(*) from sys_dict_type where dict_type = 'biz_color'")).isZero();
        ok(admin.delete("/system/dict/type/999"));
    }

    @Test
    void dataRules() {
        ok(admin.post("/system/dict/data", red));
        rejected(admin.post("/system/dict/data", with(red, "dictLabel", "另一个红")), "字典键值已存在");
        ok(admin.post("/system/dict/data", with(red, "dictLabel", "绿", "dictValue", "g")));
        rejected(admin.put("/system/dict/data", with(red, "dictCode", code("绿"), "dictLabel", "绿")), "字典键值已存在");
        ok(admin.put("/system/dict/data", with(red, "dictCode", code("红"), "remark", "自己可以保持原值")));
        ok(admin.post("/system/dict/data", with(red, "dictType", "biz_light", "dictLabel", "红灯")));
        rejected(admin.put("/system/dict/data", with(red, "dictCode", 999, "dictValue", "z")), "操作失败");
        rejected(admin.post("/system/dict/data", with(red, "dictLabel", "")), "字典标签不能为空");
        rejected(admin.post("/system/dict/data", with(red, "dictValue", "v".repeat(101))), "字典键值长度不能超过100个字符");
        rejected(admin.post("/system/dict/data", with(red, "dictType", "")), "字典类型不能为空");
        ok(admin.delete("/system/dict/data/999"));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "?dictName=%E6%80%A7%E5%88%AB | sys_user_sex",
        "?dictType=grant              | sys_grant_type",
        "?params%5BbeginTime%5D=2020-01-01 00:00:00&params%5BendTime%5D=2020-01-02 00:00:00 | sys_user_sex",
        "?dictType=nobody             | ''"
    })
    void typeListFilters(String query, String expected) {
        jdbc.update("update sys_dict_type set create_time = '2020-01-01 12:00:00' where dict_id = 1");
        assertThat(texts(admin.get("/system/dict/type/list" + query).rows(), "dictType")).containsExactly(expected.isEmpty() ? new String[0] : expected.split(","));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "?dictType=sys_user_sex                       | 女,未知,男",
        "?dictType=sys_user_sex&dictLabel=%E7%94%B7   | 男",
        "?dictType=sys_user_sex&dictSort=2            | 女",
        "?dictType=sys_user                           | ''"
    })
    void dataListFilters(String query, String expected) {
        jdbc.update("update sys_dict_data set dict_sort = 9 where dict_type = 'sys_user_sex' and dict_value = '0'");
        assertThat(texts(admin.get("/system/dict/data/list" + query).rows(), "dictLabel")).containsExactly(expected.isEmpty() ? new String[0] : expected.split(","));
    }

    @Test
    void detailOptionsAndExports() {
        assertThat(admin.get("/system/dict/type/1").data().path("dictType").asString()).isEqualTo("sys_user_sex");
        assertThat(admin.get("/system/dict/data/1").data().path("dictLabel").asString()).isEqualTo("男");
        assertThat(texts(admin.get("/system/dict/type/optionselect").data(), "dictType")).contains("sys_user_sex", "sys_yes_no");
        assertThat(excel(admin.send("POST", "/system/dict/type/export?dictType=sys_user_sex", null, null))).singleElement()
            .satisfies(row -> assertThat(row).containsEntry("字典名称", "用户性别"));
        assertThat(excel(admin.send("POST", "/system/dict/data/export?dictType=sys_user_sex&dictSort=2", null, null))).singleElement()
            .satisfies(row -> assertThat(row).containsEntry("字典标签", "女").containsEntry("字典键值", "1"));
    }

    @Test
    void translatesSingleAndMultipleValuesBothWays() {
        assertThat(dictionary.getDictLabel("sys_user_sex", "0", ",")).isEqualTo("男");
        assertThat(dictionary.getDictLabel("sys_user_sex", "0,1,9", ",")).isEqualTo("男,女,");
        assertThat(dictionary.getDictLabel("sys_user_sex", "9", ",")).isEmpty();
        assertThat(dictionary.getDictLabel("unknown_type", "0", ",")).isEmpty();
        assertThat(dictionary.getDictValue("sys_user_sex", "女", ",")).isEqualTo("1");
        assertThat(dictionary.getDictValue("sys_user_sex", "男,女,无", ",")).isEqualTo("0,1,");
        assertThat(dictionary.getDictValue("sys_user_sex", "无", ",")).isEmpty();
        assertThat(dictionary.getAllDictByDictType("sys_user_sex")).containsExactly(Map.entry("0", "男"), Map.entry("1", "女"), Map.entry("2", "未知"));
        assertThat(dictionary.getAllDictByDictType("unknown_type")).isEmpty();
        assertThat(dictionary.getDictData("sys_user_sex")).extracting("dictLabel").containsExactly("男", "女", "未知");
        assertThat(dictionary.getDictData("unknown_type")).isNullOrEmpty();
    }

    @Test
    void dictionariesQueriedBeforeTheyExistAreFoundOnceCreated() {
        assertThat(admin.get("/system/dict/data/type/biz_later").data()).isEmpty();
        ok(admin.post("/system/dict/type", Map.of("dictName", "临时", "dictType", "biz_later")));
        assertThat(admin.get("/system/dict/data/type/biz_later").data()).isEmpty();
        ok(admin.post("/system/dict/data", Map.of("dictLabel", "甲", "dictValue", "a", "dictType", "biz_later", "dictSort", 1)));
        assertThat(texts(admin.get("/system/dict/data/type/biz_later").data(), "dictLabel")).containsExactly("甲");
    }
}
