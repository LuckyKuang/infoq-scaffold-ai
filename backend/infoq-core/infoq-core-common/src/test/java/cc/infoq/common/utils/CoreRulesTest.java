package cc.infoq.common.utils;

import cc.infoq.common.config.ThreadPoolConfig;
import cc.infoq.common.domain.ApiResult;
import cc.infoq.common.domain.model.LoginUser;
import cc.infoq.common.enums.EmailCodeScene;
import cc.infoq.common.enums.FormatsType;
import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.exception.base.BaseException;
import cc.infoq.common.factory.YmlPropertySourceFactory;
import cc.infoq.common.service.ConfigService;
import cc.infoq.common.utils.ip.AddressUtils;
import cc.infoq.common.utils.regex.RegexUtils;
import cc.infoq.common.utils.regex.RegexValidator;
import cc.infoq.common.utils.sql.SqlUtil;
import cc.infoq.common.xss.XssValidator;
import cn.hutool.core.exceptions.ValidateException;
import cn.hutool.core.lang.Dict;
import io.github.linpeilie.Converter;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.Mockito;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.context.support.StaticMessageSource;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 公共工具的使用约定与边界。 */
@Tag("dev")
class CoreRulesTest {

    private final Converter converter = Mockito.mock(Converter.class);
    private GenericApplicationContext context;

    @BeforeEach
    void start() {
        StaticMessageSource messages = new StaticMessageSource();
        messages.addMessage("demo.code", Locale.SIMPLIFIED_CHINESE, "你好 {0}");
        context = new GenericApplicationContext();
        context.registerBean(Converter.class, () -> converter);
        context.registerBean("messageSource", StaticMessageSource.class, () -> messages);
        context.refresh();
        new SpringUtils().setApplicationContext(context);
        LocaleContextHolder.setLocale(Locale.SIMPLIFIED_CHINESE);
    }

    @AfterEach
    void stop() {
        LocaleContextHolder.resetLocaleContext();
        RequestContextHolder.resetRequestAttributes();
        context.close();
    }

    private static Date at(String time) {
        return DateUtils.parseDate(time);
    }

    @Test
    @DisplayName("result: success and failure should be told apart by code")
    void results() {
        assertTrue(ApiResult.isSuccess(ApiResult.ok()));
        assertFalse(ApiResult.isError(ApiResult.ok()));
        assertTrue(ApiResult.isError(ApiResult.fail("bad")));
        assertFalse(ApiResult.isSuccess(ApiResult.warn("careful")));
        ApiResult<List<Integer>> data = ApiResult.ok(List.of(1));
        assertEquals(List.of(1), data.getData());
        ApiResult<List<Integer>> failure = ApiResult.fail(List.of(2));
        assertEquals(ApiResult.FAIL, failure.getCode());
        assertEquals(List.of(2), failure.getData());
        ApiResult<Void> forbidden = ApiResult.fail(403, "forbidden");
        assertEquals("403 forbidden", forbidden.getCode() + " " + forbidden.getMsg());
        ApiResult<String> both = ApiResult.ok("done", "payload");
        assertEquals("done payload", both.getMsg() + " " + both.getData());
    }

    @Test
    @DisplayName("messages: should be translated, unknown codes stay visible")
    void messages() {
        assertEquals("你好 tom", MessageUtils.message("demo.code", "tom"));
        assertEquals("missing.code", MessageUtils.message("missing.code"));
        assertEquals("你好 tom", new BaseException("system", "demo.code", new Object[]{"tom"}).getMessage());
        assertEquals("plain", new BaseException("plain").getMessage());
        assertEquals("库存 3 不足", new ServiceException("库存 {} 不足", 3, null).getMessage());
    }

    @Test
    @DisplayName("convert: missing input should not reach the converter")
    void conversion() {
        StringBuilder target = new StringBuilder();
        Mockito.when(converter.convert("src", String.class)).thenReturn("mapped");
        Mockito.when(converter.convert("src", target)).thenReturn(target);
        Mockito.when(converter.convert(List.of("a"), String.class)).thenReturn(List.of("A"));
        Mockito.when(converter.convert(Map.of("k", "v"), String.class)).thenReturn("map");
        assertEquals("mapped", MapstructUtils.convert("src", String.class));
        assertSame(target, MapstructUtils.convert("src", target));
        assertEquals(List.of("A"), MapstructUtils.convert(List.of("a"), String.class));
        assertEquals("map", MapstructUtils.convert(Map.of("k", "v"), String.class));
        assertNull(MapstructUtils.convert((Object) null, String.class));
        assertNull(MapstructUtils.convert((List<String>) null, String.class));
        assertEquals(List.of(), MapstructUtils.convert(List.<String>of(), String.class));
        assertNull(MapstructUtils.convert((Map<String, Object>) null, String.class));
    }

    @Test
    @DisplayName("login user: an id needs both parts")
    void loginIds() {
        LoginUser user = new LoginUser();
        assertEquals("用户类型不能为空", assertThrows(IllegalArgumentException.class, user::getLoginId).getMessage());
        user.setUserType("pc");
        assertEquals("用户ID不能为空", assertThrows(IllegalArgumentException.class, user::getLoginId).getMessage());
        user.setUserId(8L);
        assertEquals("pc:8", user.getLoginId());
    }

    @Test
    @DisplayName("email scene: only the published scenes are accepted")
    void emailScenes() {
        for (EmailCodeScene scene : EmailCodeScene.values()) {
            assertSame(scene, EmailCodeScene.fromCode(scene.getCode()));
        }
        for (String unknown : new String[]{null, "", "REGISTER", "other"}) {
            assertEquals("不支持的邮件验证码场景", assertThrows(ServiceException.class, () -> EmailCodeScene.fromCode(unknown)).getMessage());
        }
    }

    @Test
    @DisplayName("config: values should be readable in their own type")
    void typedConfiguration() {
        Map<String, String> values = Map.of("bool", "true", "int", "7", "long", "9", "decimal", "1.23");
        ConfigService config = Mockito.mock(ConfigService.class, Mockito.CALLS_REAL_METHODS);
        Mockito.doAnswer(call -> values.get(call.<String>getArgument(0))).when(config).getConfigValue(Mockito.anyString());
        Mockito.doReturn(Dict.create()).when(config).getConfigMap(Mockito.anyString());
        assertTrue(config.getConfigBool("bool"));
        assertEquals(7, config.getConfigInt("int"));
        assertEquals(9L, config.getConfigLong("long"));
        assertEquals(new BigDecimal("1.23"), config.getConfigDecimal("decimal"));
    }

    @ParameterizedTest
    @CsvSource(nullValues = "-", value = {
        "127.0.0.1,内网IP", "10.1.2.3,内网IP", "172.16.0.1,内网IP", "192.168.1.1,内网IP", "::1,内网IP", "fe80::1,内网IP",
        "fc00::1,内网IP", "fd12:3456:789a::1,内网IP", "::ffff:192.168.1.1,内网IP", "-,XX XX", "'',XX XX", "300.1.1.1,XX XX", "<b>bad</b>,XX XX"
    })
    @DisplayName("address: private addresses are recognised in both protocols")
    void privateAddresses(String ip, String expected) {
        assertEquals(expected, AddressUtils.getRealAddressByIP(ip));
    }

    @Test
    @DisplayName("address: public addresses are not called private")
    void publicAddresses() {
        assertFalse(NetUtils.isInnerIPv6("2400:3200::1"));
        assertFalse(NetUtils.isInnerIPv6("::ffff:8.8.8.8"));
        assertThrows(IllegalArgumentException.class, () -> NetUtils.isInnerIPv6("10.0.0.1"));
    }

    @Test
    @DisplayName("request: every documented hint should mark an ajax request")
    void ajaxRequests() {
        assertFalse(ServletUtils.isAjaxRequest(new MockHttpServletRequest("GET", "/page")));
        assertFalse(ServletUtils.isAjaxRequest(new MockHttpServletRequest("GET", "/page.html")));
        assertTrue(ServletUtils.isAjaxRequest(new MockHttpServletRequest("GET", "/data/list.json")));
        assertTrue(ServletUtils.isAjaxRequest(new MockHttpServletRequest("GET", "/data/list.XML")));
        MockHttpServletRequest accept = new MockHttpServletRequest("GET", "/page");
        accept.addHeader("accept", "text/html");
        assertFalse(ServletUtils.isAjaxRequest(accept));
        accept.addHeader("X-Requested-With", "fetch");
        assertFalse(ServletUtils.isAjaxRequest(accept));
        accept.setParameter("__ajax", "json");
        assertTrue(ServletUtils.isAjaxRequest(accept));
        MockHttpServletRequest script = new MockHttpServletRequest("GET", "/page");
        script.addHeader("X-Requested-With", "XMLHttpRequest");
        assertTrue(ServletUtils.isAjaxRequest(script));
        MockHttpServletRequest json = new MockHttpServletRequest("GET", "/page");
        json.addHeader("accept", "application/json, text/plain");
        assertTrue(ServletUtils.isAjaxRequest(json));
    }

    @Test
    @DisplayName("request: using request helpers outside a request should say so")
    void requestBinding() {
        assertThrows(IllegalStateException.class, ServletUtils::getRequest);
        assertThrows(IllegalStateException.class, ServletUtils::getResponse);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Forwarded-For", "203.0.113.9");
        MockHttpServletResponse response = new MockHttpServletResponse();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request, response));
        assertSame(response, ServletUtils.getResponse());
        assertEquals("203.0.113.9", ServletUtils.getHeaders(request).get("x-forwarded-for"));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        assertThrows(IllegalStateException.class, ServletUtils::getResponse);
    }

    @Test
    @DisplayName("collections: empty input should always give an empty, usable result")
    void emptyCollections() {
        for (Collection<String> none : Arrays.asList(null, List.<String>of())) {
            assertEquals(List.of(), StreamUtils.filter(none, item -> true));
            assertTrue(StreamUtils.findFirst(none, item -> true).isEmpty());
            assertTrue(StreamUtils.findAny(none, item -> true).isEmpty());
            assertEquals("", StreamUtils.join(none, item -> item));
            assertEquals(List.of(), StreamUtils.sorted(none, Comparator.naturalOrder()));
            assertEquals(Map.of(), StreamUtils.toIdentityMap(none, item -> item));
            assertEquals(Map.of(), StreamUtils.groupByKey(none, item -> item));
            assertEquals(Map.of(), StreamUtils.groupBy2Key(none, item -> item, item -> item));
            assertEquals(Map.of(), StreamUtils.group2Map(none, item -> item, item -> item));
        }
        assertEquals(Map.of(), StreamUtils.toMap(Collections.<String, String>emptyMap(), (key, value) -> value));
        assertEquals("b", StreamUtils.findAny(List.of("a", "b"), "b"::equals).orElseThrow());
        assertEquals("n1,n3", StreamUtils.join(Arrays.asList(1, null, 3), value -> value == null ? null : "n" + value));
    }

    @Test
    @DisplayName("split: blanks are dropped or kept as requested")
    void splitting() {
        assertEquals(List.of(), StringUtils.str2List(null, ",", true, true));
        assertEquals(List.of(), StringUtils.str2List("  ", ",", true, true));
        assertEquals(List.of("a", "b"), StringUtils.str2List(" a , ,b", ",", true, true));
        assertEquals(List.of(" a ", " ", "b"), StringUtils.str2List(" a , ,b", ",", false, false));
        assertFalse(StringUtils.matches("/a", List.of()));
        assertFalse(StringUtils.matches("", List.of("/**")));
        assertTrue(StringUtils.matches("/a/b", List.of("/x", "/a/*")));
        assertFalse(StringUtils.ishttp("ftp://host/file"));
        assertFalse(StringUtils.ishttp("http:no-host"));
        assertTrue(StringUtils.ishttp("https://host/file"));
    }

    @Test
    @DisplayName("dates: durations are measured in the requested unit")
    void durations() {
        Date start = at("2026-01-01 00:00:00");
        Date end = at("2026-01-02 01:01:01");
        Map<TimeUnit, Long> expected = Map.of(TimeUnit.DAYS, 1L, TimeUnit.HOURS, 25L, TimeUnit.MINUTES, 1501L, TimeUnit.SECONDS, 90061L,
            TimeUnit.MILLISECONDS, 90061000L, TimeUnit.MICROSECONDS, 90061000000L, TimeUnit.NANOSECONDS, 90061000000000L);
        expected.forEach((unit, value) -> {
            assertEquals(value, DateUtils.difference(start, end, unit));
            assertEquals(value, DateUtils.difference(end, start, unit));
        });
        assertEquals("1天 1小时 1分钟 1秒", DateUtils.getTimeDifference(end, start));
        assertEquals("1小时", DateUtils.getTimeDifference(at("2026-01-01 01:00:00"), start));
        assertEquals("0秒", DateUtils.getTimeDifference(start, start));
        assertNull(DateUtils.parseDate(null));
        assertNull(DateUtils.parseDate("not a date"));
        assertThrows(RuntimeException.class, () -> DateUtils.parseDateTime(FormatsType.YYYY_MM_DD, "x"));
    }

    @Test
    @DisplayName("dates: a range may be exactly as long as allowed but not longer")
    void ranges() {
        Date start = at("2026-01-01 00:00:00");
        DateUtils.validateDateRange(start, at("2026-01-31 23:59:59"), 30, TimeUnit.DAYS);
        DateUtils.validateDateRange(start, at("2026-01-01 02:00:00"), 2, TimeUnit.HOURS);
        DateUtils.validateDateRange(start, at("2026-01-01 00:10:00"), 10, TimeUnit.MINUTES);
        DateUtils.validateDateRange(start, start, 0, TimeUnit.DAYS);
        assertEquals("最大时间跨度为 30 days", assertThrows(ServiceException.class,
            () -> DateUtils.validateDateRange(start, at("2026-02-01"), 30, TimeUnit.DAYS)).getMessage());
        assertEquals("最大时间跨度为 10 minutes", assertThrows(ServiceException.class,
            () -> DateUtils.validateDateRange(start, at("2026-01-01 00:11:00"), 10, TimeUnit.MINUTES)).getMessage());
        assertEquals("结束日期不能早于开始日期", assertThrows(ServiceException.class,
            () -> DateUtils.validateDateRange(at("2026-01-02"), start, 1, TimeUnit.DAYS)).getMessage());
        assertThrows(IllegalArgumentException.class, () -> DateUtils.validateDateRange(start, start, 1, TimeUnit.SECONDS));
    }

    @ParameterizedTest
    @CsvSource({
        "2026-07-15 12:00:30,刚刚", "2026-07-15 12:00:00,1分钟前", "2026-07-15 11:02:00,59分钟前", "2026-07-15 11:01:00,上午 11:01",
        "2026-07-15 06:59:00,凌晨 06:59", "2026-07-15 07:00:00,上午 07:00", "2026-07-14 23:59:00,昨天 23:59", "2026-07-13 08:00:00,周一 08:00",
        "2026-07-12 08:00:00,07-12 08:00", "2025-12-31 08:00:00,2025-12-31 08:00", "2026-07-15 12:02:00,2026-07-15 12:02"
    })
    @DisplayName("friendly time: wording changes at each boundary")
    void friendlyTimes(String time, String expected) {
        assertEquals(expected, DateUtils.formatFriendlyTime(at(time), at("2026-07-15 12:01:00")));
    }

    @Test
    @DisplayName("sql: only plain column lists may be used for ordering")
    void sqlFragments() {
        assertEquals("a asc, b_1 desc", SqlUtil.escapeOrderBySql("a asc, b_1 desc"));
        assertNull(SqlUtil.escapeOrderBySql(null));
        assertThrows(IllegalArgumentException.class, () -> SqlUtil.escapeOrderBySql("a;drop table x"));
        SqlUtil.filterKeyword(null);
        SqlUtil.filterKeyword("user_name");
        assertThrows(IllegalArgumentException.class, () -> SqlUtil.filterKeyword("1 UNION SELECT password"));
    }

    @Test
    @DisplayName("patterns: valid input is handed back, invalid input is explained")
    void patterns() {
        assertEquals("admin_1", RegexValidator.validateAccount("admin_1", "账号不合法"));
        assertEquals("账号不合法", assertThrows(ValidateException.class, () -> RegexValidator.validateAccount("1 a", "账号不合法")).getMessage());
        assertEquals("1", RegexValidator.validateStatus("1", "状态不合法"));
        assertEquals("状态不合法", assertThrows(ValidateException.class, () -> RegexValidator.validateStatus("2", "状态不合法")).getMessage());
        assertEquals("abc", RegexUtils.extractFromString("x-abc-y", "x-(\\w+)-y", "none"));
        assertEquals("none", RegexUtils.extractFromString("zzz", "x-(\\w+)-y", "none"));
        assertEquals("none", RegexUtils.extractFromString("x-abc-y", "(", "none"));
        assertTrue(new XssValidator().isValid("plain text", null));
        assertFalse(new XssValidator().isValid("<script>alert(1)</script>", null));
        assertNull(ObjectUtils.notNullGetter("value", null));
        assertEquals("other", ObjectUtils.notNullGetter("value", null, "other"));
        assertEquals(5, ObjectUtils.notNullGetter("value", String::length, 0));
    }

    private static EncodedResource file(String name, String content) {
        return new EncodedResource(new ByteArrayResource(content.getBytes(StandardCharsets.UTF_8)) {
            @Override
            public String getFilename() {
                return name;
            }
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {"a.yml", "a.yaml"})
    @DisplayName("property files: yaml and plain files should both be readable")
    void propertyFiles(String name) throws Exception {
        YmlPropertySourceFactory factory = new YmlPropertySourceFactory();
        assertEquals("v", factory.createPropertySource(null, file(name, "a:\n  b: v")).getProperty("a.b"));
        assertEquals("v", factory.createPropertySource("plain", file("a.properties", "a.b=v")).getProperty("a.b"));
        assertEquals("v", factory.createPropertySource("unnamed", file(null, "a.b=v")).getProperty("a.b"));
    }

    @Test
    @DisplayName("background pool: should survive failing jobs and stop with the application")
    void backgroundPool() throws Exception {
        for (boolean virtual : new boolean[]{true, false}) {
            context.getEnvironment().getSystemProperties().put("spring.threads.virtual.enabled", String.valueOf(virtual));
            try {
                ThreadPoolConfig config = new ThreadPoolConfig();
                ScheduledExecutorService pool = ReflectionTestUtils.invokeMethod(config, "scheduledExecutorService");
                assertThrows(ExecutionException.class, () -> pool.submit(() -> {
                    throw new IllegalStateException("broken job");
                }).get(5, TimeUnit.SECONDS));
                assertEquals(virtual, pool.submit(() -> Thread.currentThread().isVirtual()).get(5, TimeUnit.SECONDS));
                config.destroy();
                assertTrue(pool.isTerminated());
                config.destroy();
            } finally {
                context.getEnvironment().getSystemProperties().remove("spring.threads.virtual.enabled");
            }
        }
        new ThreadPoolConfig().destroy();
    }
}
