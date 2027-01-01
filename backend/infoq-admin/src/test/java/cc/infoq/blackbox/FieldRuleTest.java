package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** 每个输入字段的必填、长度和取值规则：越界一格必须拒绝并说明原因，边界以内不得误拒。规则表见 field-rules.txt。 */
class FieldRuleTest extends BlackboxCase {

    private static final String LOGIN = "\"clientId\":\"" + Api.PC_CLIENT + "\",\"grantType\":";
    private static final String EXTRA_BODIES = """
        {
          "PUT /system/config/reorder": {"configId": 999999999, "groupKey": "account", "displayOrder": 1},
          "PUT /system/user/profile": {"nickName": "小明"},
          "PUT /system/user/profile/updatePwd": {"oldPassword": "wrong-old", "newPassword": "Matrix@123"},
          "POST /auth/login#password": {%1$s"password", "username": "nobody", "password": "Matrix@123"},
          "POST /auth/login#email": {%1$s"email", "email": "nobody@example.com", "emailCode": "0000"},
          "POST /auth/login#miniapp": {%1$s"miniapp", "code": "code"},
          "POST /auth/oauth/ticket": {%1$s"oauth", "loginTicket": "ticket"},
          "POST /auth/register": {%1$s"password", "username": "nobody", "password": "Matrix@123", "email": "nobody@example.com", "emailCode": "0000"},
          "POST /auth/forgot-password": {"email": "nobody@example.com", "emailCode": "0000", "newPassword": "Matrix@123"},
          "POST /auth/email/code": {"scene": "email_login", "email": "nobody@example.com"}
        }""".formatted(LOGIN);

    private final JsonMapper json = JsonMapper.builder().build();

    @Test
    void everyFieldRuleHoldsExactlyAtItsBoundary() throws Exception {
        ObjectNode bodies = (ObjectNode) json.readTree(new ClassPathResource("endpoint-bodies.json").getContentAsByteArray());
        bodies.setAll((ObjectNode) json.readTree(EXTRA_BODIES));
        jdbc.update("update sys_client set grant_type = 'password,email,miniapp,oauth' where id = 1");
        List<String> problems = new ArrayList<>();
        int checked = 0;
        for (String line : new ClassPathResource("field-rules.txt").getContentAsString(StandardCharsets.UTF_8).lines().filter(text -> !text.startsWith("#")).toList()) {
            String[] rule = line.split(" \\| ");
            for (String endpoint : rule[0].split(", ")) {
                for (String invalid : values(rule[2], false)) {
                    String message = submit(bodies, endpoint, rule[1], invalid);
                    if (!Arrays.asList(message.split(", ")).contains(rule[3])) {
                        problems.add(endpoint + " accepts " + rule[1] + "=" + shorten(invalid) + ", expected: " + rule[3] + ", was: " + message);
                    }
                    checked++;
                }
                for (String valid : values(rule[2], true)) {
                    String message = submit(bodies, endpoint, rule[1], valid);
                    if (message.contains(rule[3])) {
                        problems.add(endpoint + " refuses valid " + rule[1] + "=" + shorten(valid) + ": " + message);
                    }
                }
            }
        }
        assertThat(problems).isEmpty();
        assertThat(checked).isGreaterThan(300);
    }

    private String submit(ObjectNode bodies, String endpoint, String field, String value) {
        JsonNode valid = bodies.path(endpoint);
        assertThat(valid.isObject()).as("valid body for %s", endpoint).isTrue();
        ObjectNode body = ((ObjectNode) valid).deepCopy();
        if (value == null) {
            body.remove(field);
        } else {
            body.set(field, json.readTree(value));
        }
        String[] parts = endpoint.replaceAll("#.*", "").split(" ");
        boolean secret = parts[1].startsWith("/auth/") || parts[1].endsWith("Pwd");
        Api user = parts[1].startsWith("/auth/") ? anonymous : admin;
        return (secret ? user.encrypted() : user).json(parts[0], parts[1], parts[1].endsWith("/reorder") ? List.of(body) : body).msg();
    }

    /** 由规则推出越界值或边界内的值，均为 JSON 文本；null 表示不提交该字段。 */
    private static List<String> values(String rule, boolean valid) {
        String[] parts = rule.split(" ", 2);
        return switch (parts[0]) {
            case "blank" -> valid ? List.of() : Arrays.asList(null, "\"\"", "\"  \"");
            case "missing" -> valid ? List.of() : Arrays.asList((String) null);
            case "max" -> List.of(text(Integer.parseInt(parts[1]) + (valid ? 0 : 1)));
            case "min" -> List.of(text(Integer.parseInt(parts[1]) - (valid ? 0 : 1)));
            case "atLeast" -> List.of(String.valueOf(Integer.parseInt(parts[1]) - (valid ? 0 : 1)));
            case "atMost" -> List.of(String.valueOf(Integer.parseInt(parts[1]) + (valid ? 0 : 1)));
            case "only" -> valid ? quoted(parts[1]) : List.of("\"9\"", "\"" + parts[1].replace(",", "") + "\"", "\"z\"");
            case "reject" -> quoted(parts[1].split(" ~ ")[valid ? 1 : 0]);
            default -> throw new IllegalArgumentException(rule);
        };
    }

    private static List<String> quoted(String values) {
        return Arrays.stream(values.split(",")).map(value -> value.startsWith("[") ? value : "\"" + value + "\"").toList();
    }

    private static String text(int length) {
        return "\"" + "a".repeat(length) + "\"";
    }

    private static String shorten(String value) {
        return value == null || value.length() < 40 ? value : value.length() - 2 + " characters";
    }
}
