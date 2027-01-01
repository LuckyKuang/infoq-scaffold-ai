package cc.infoq.blackbox.support;

import cc.infoq.common.constant.GlobalConstants;
import cc.infoq.common.redis.utils.RedisUtils;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 黑盒用例公共入口：HTTP 客户端、账号准备、登录步骤和数据库事实查询。
 *
 * <p>测试类必须直接继承本类：中间再加一层抽象类会让 Spring 认成另一套配置，重复启动应用。
 */
@BlackboxTest
public abstract class BlackboxCase {

    public static final String APP_CLIENT = "428a8310cd442757ae699df5d894f051";

    @LocalServerPort
    protected int port;
    @Autowired
    protected ApplicationContext context;
    @Autowired
    protected JdbcTemplate jdbc;
    @Autowired
    protected InMemoryRedisson redis;
    @Autowired
    protected MailServerStub mail;
    @Autowired
    protected DatabaseFaults database;
    @Autowired
    protected AsyncTasks async;

    protected Api anonymous;
    protected Api admin;
    protected Accounts accounts;

    @BeforeEach
    void openClients() {
        accounts = new Accounts(context);
        anonymous = new Api(port);
        admin = anonymous.bearer(accounts.admin());
    }

    /** 拥有指定权限、全部数据范围的普通账号。 */
    protected Api as(String... permissions) {
        return anonymous.bearer(accounts.tokenWith(permissions));
    }

    protected Api asUser(long userId) {
        return anonymous.bearer(accounts.token(userId));
    }

    protected <T> T value(String sql, Class<T> type, Object... args) {
        List<T> values = jdbc.queryForList(sql, type, args);
        return values.isEmpty() ? null : values.getFirst();
    }

    protected long count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }

    protected Map<String, Object> row(String sql, Object... args) {
        return jdbc.queryForMap(sql, args);
    }

    /** 执行维护操作，并核对每张表中不属于目标的行原样不动；targets 为表名与目标行条件。 */
    protected void onlyAffects(Map<String, String> targets, Runnable action) {
        Map<String, List<Map<String, Object>>> before = new java.util.LinkedHashMap<>();
        targets.forEach((table, target) -> before.put(table, jdbc.queryForList("select * from " + table + " where not (" + target + ")")));
        action.run();
        targets.forEach((table, target) -> {
            assertThat(before.get(table)).as(table + " needs rows outside the target").isNotEmpty();
            assertThat(jdbc.queryForList("select * from " + table + " where not (" + target + ")")).as(table).containsExactlyInAnyOrderElementsOf(before.get(table));
        });
    }

    protected void config(String key, Object value) {
        assertThat(jdbc.update("update sys_config set config_value = ? where config_key = ?", String.valueOf(value), key)).isEqualTo(1);
    }

    protected static void ok(Api.Reply reply) {
        assertThat(reply.code()).as(reply.toString()).isEqualTo(200);
    }

    /** 业务拒绝：必须给出明确原因，且不能是空指针等系统异常伪装成的失败。 */
    protected static void rejected(Api.Reply reply, String reason) {
        assertThat(reply.code()).as(reply.toString()).isNotEqualTo(200);
        assertThat(reply.msg()).as(reply.toString()).contains(reason);
    }

    /** 读取导出的 Excel：首行为表头，其余每行按表头取值。 */
    protected static List<Map<String, String>> excel(Api.Reply reply) {
        assertThat(reply.status()).isEqualTo(200);
        try (var workbook = org.apache.poi.ss.usermodel.WorkbookFactory.create(new java.io.ByteArrayInputStream(reply.raw().body()))) {
            var formatter = new org.apache.poi.ss.usermodel.DataFormatter();
            var sheet = workbook.getSheetAt(0);
            List<Map<String, String>> rows = new java.util.ArrayList<>();
            for (int i = 1; i <= sheet.getLastRowNum(); i++) {
                Map<String, String> row = new java.util.LinkedHashMap<>();
                for (var cell : sheet.getRow(0)) {
                    row.put(formatter.formatCellValue(cell), formatter.formatCellValue(sheet.getRow(i).getCell(cell.getColumnIndex())));
                }
                rows.add(row);
            }
            return rows;
        } catch (java.io.IOException e) {
            throw new AssertionError("response is not an Excel workbook: " + reply, e);
        }
    }

    /** 生成导入用 Excel，第一行为表头。 */
    protected static byte[] workbook(Object[]... lines) {
        try (var workbook = new org.apache.poi.xssf.usermodel.XSSFWorkbook(); var output = new java.io.ByteArrayOutputStream()) {
            var sheet = workbook.createSheet();
            for (int i = 0; i < lines.length; i++) {
                var row = sheet.createRow(i);
                for (int j = 0; j < lines[i].length; j++) {
                    row.createCell(j).setCellValue(lines[i][j] == null ? "" : String.valueOf(lines[i][j]));
                }
            }
            workbook.write(output);
            return output.toByteArray();
        } catch (java.io.IOException e) {
            throw new AssertionError(e);
        }
    }

    protected static Map<String, Object> with(Map<String, Object> source, Object... overrides) {
        Map<String, Object> copy = new java.util.LinkedHashMap<>(source);
        for (int i = 0; i < overrides.length; i += 2) {
            copy.put((String) overrides[i], overrides[i + 1]);
        }
        return copy;
    }

    protected static List<String> texts(tools.jackson.databind.JsonNode rows, String field) {
        return rows.valueStream().map(row -> row.path(field).asString()).toList();
    }

    protected static List<Long> longs(tools.jackson.databind.JsonNode rows, String field) {
        return rows.valueStream().map(row -> row.path(field).asLong()).toList();
    }

    /** 取一张新验证码，返回提交时需要的 uuid 与正确答案。 */
    protected Map<String, Object> captcha() {
        String uuid = anonymous.get("/auth/code").data().path("uuid").asString();
        return Map.of("uuid", uuid, "code", RedisUtils.getCacheObject(GlobalConstants.CAPTCHA_CODE_KEY + uuid));
    }

    protected Map<String, Object> password(String username, String password) {
        return with(captcha(), "clientId", Api.PC_CLIENT, "grantType", "password", "username", username, "password", password);
    }

    protected Api.Reply login(Map<String, Object> body) {
        return anonymous.header("clientid", String.valueOf(body.get("clientId"))).encrypted().post("/auth/login", body);
    }

    protected Api.Reply submit(String path, Map<String, Object> body) {
        return anonymous.encrypted().post(path, body);
    }

    protected Api loggedIn(Api.Reply reply) {
        ok(reply);
        return anonymous.header("clientid", reply.data().path("client_id").asString()).bearer(reply.data().path("access_token").asString());
    }

    protected long loginLogs(String username, String status, String message) {
        return count("select count(*) from sys_login_info where user_name = ? and status = ? and msg like concat('%', ?, '%')", username, status, message);
    }

    /** 登录记录写入失败时，本次登录必须失败，且不能留下可用的会话。 */
    protected void loginLeavesNoSessionWhenItCannotBeRecorded(java.util.function.Supplier<Api.Reply> login) {
        long before = admin.get("/monitor/online/list").total();
        database.fail("SysUserMapper.update");
        Api.Reply reply = login.get();
        database.reset();
        assertThat(reply.code()).as(reply.toString()).isNotEqualTo(200);
        assertThat(admin.get("/monitor/online/list").total()).isEqualTo(before);
    }
}
