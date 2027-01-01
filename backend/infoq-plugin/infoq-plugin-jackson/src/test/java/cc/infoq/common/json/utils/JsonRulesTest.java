package cc.infoq.common.json.utils;

import cc.infoq.common.json.handler.Jackson3BigNumberSerializer;
import cc.infoq.common.utils.SpringUtils;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.context.support.GenericApplicationContext;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.module.SimpleModule;

import java.math.BigInteger;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** JSON 工具对空值、坏数据以及前端数值精度的约定。 */
@Tag("dev")
class JsonRulesTest {

    public static class Loop {
        public Loop getSelf() {
            return this;
        }
    }

    @BeforeAll
    static void mapper() {
        GenericApplicationContext context = new GenericApplicationContext();
        context.registerBean(ObjectMapper.class, () -> new ObjectMapper());
        context.refresh();
        new SpringUtils().setApplicationContext(context);
    }

    @Test
    @DisplayName("blank input means no value, not an error")
    void blankInput() {
        assertNull(JsonUtils.toJsonString(null));
        for (String blank : new String[]{null, ""}) {
            assertNull(JsonUtils.parseObject(blank, Map.class));
            assertNull(JsonUtils.parseObjectStrict(blank, Map.class));
            assertNull(JsonUtils.parseObject(blank, new TypeReference<Map<String, String>>() { }));
            assertNull(JsonUtils.parseMap(blank));
            assertNull(JsonUtils.parseArrayMap(blank));
            assertEquals(List.of(), JsonUtils.parseArray(blank, String.class));
            assertFalse(JsonUtils.isJson(blank) || JsonUtils.isJsonObject(blank) || JsonUtils.isJsonArray(blank));
        }
        assertNull(JsonUtils.parseObject(new byte[0], Map.class));
    }

    @Test
    @DisplayName("broken input is an error everywhere except in the checks")
    void brokenInput() {
        String broken = "{\"a\":";
        assertThrows(RuntimeException.class, () -> JsonUtils.parseObject(broken, Map.class));
        assertThrows(RuntimeException.class, () -> JsonUtils.parseObjectStrict(broken, Map.class));
        assertThrows(RuntimeException.class, () -> JsonUtils.parseObject(broken.getBytes(), Map.class));
        assertThrows(RuntimeException.class, () -> JsonUtils.parseObject(broken, new TypeReference<Map<String, String>>() { }));
        assertThrows(RuntimeException.class, () -> JsonUtils.parseMap(broken));
        assertThrows(RuntimeException.class, () -> JsonUtils.parseArrayMap(broken));
        assertThrows(RuntimeException.class, () -> JsonUtils.parseArray(broken, String.class));
        assertThrows(RuntimeException.class, () -> JsonUtils.toJsonString(new Loop()));
        assertFalse(JsonUtils.isJson(broken) || JsonUtils.isJsonObject(broken) || JsonUtils.isJsonArray(broken));
    }

    @Test
    @DisplayName("checks distinguish objects, arrays and plain values")
    void checks() {
        assertTrue(JsonUtils.isJson("1") && JsonUtils.isJson("{}") && JsonUtils.isJson("[]"));
        assertTrue(JsonUtils.isJsonObject("{}") && !JsonUtils.isJsonObject("[]"));
        assertTrue(JsonUtils.isJsonArray("[]") && !JsonUtils.isJsonArray("{}"));
        assertNull(JsonUtils.parseMap("\"text\""));
        assertEquals("1", JsonUtils.parseMap("{\"a\":\"1\"}").getStr("a"));
        assertEquals(2, JsonUtils.parseArrayMap("[{\"a\":1},{\"a\":2}]").get(1).getInt("a"));
    }

    @Test
    @DisplayName("numbers the browser cannot hold exactly become text")
    void browserSafeNumbers() {
        SimpleModule module = new SimpleModule();
        module.addSerializer(Long.class, Jackson3BigNumberSerializer.INSTANCE);
        module.addSerializer(BigInteger.class, Jackson3BigNumberSerializer.INSTANCE);
        ObjectMapper mapper = JsonMapper.builder().addModule(module).build();
        long limit = 9007199254740991L;
        assertEquals("[" + limit + "," + -limit + ",0]", mapper.writeValueAsString(new Long[]{limit, -limit, 0L}));
        assertEquals("[\"" + (limit + 1) + "\",\"" + (-limit - 1) + "\"]", mapper.writeValueAsString(new Long[]{limit + 1, -limit - 1}));
        BigInteger big = BigInteger.valueOf(limit);
        assertEquals("[" + big + "," + big.negate() + ",\"" + big.add(BigInteger.ONE) + "\",\"" + big.negate().subtract(BigInteger.ONE) + "\"]",
            mapper.writeValueAsString(new BigInteger[]{big, big.negate(), big.add(BigInteger.ONE), big.negate().subtract(BigInteger.ONE)}));
    }
}
