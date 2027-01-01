package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import com.baomidou.mybatisplus.core.metadata.TableInfo;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.core.io.ClassPathResource;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.util.Arrays;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/** 超过数据库列长的输入必须在校验阶段给出明确提示，而不是变成一条数据库错误。 */
class FieldLengthTest extends BlackboxCase {

    private static final String DATABASE_ERROR = "数据保存或读取失败";

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    private RequestMappingHandlerMapping mappings;

    @Test
    void everyWritableTextFieldIsLimitedToItsColumnLength() throws Exception {
        JsonMapper json = JsonMapper.builder().build();
        JsonNode bodies = json.readTree(new ClassPathResource("endpoint-bodies.json").getContentAsByteArray());
        Map<String, String> problems = new TreeMap<>();
        TreeSet<String> checked = new TreeSet<>();
        for (var mapping : mappings.getHandlerMethods().entrySet()) {
            Class<?> body = Arrays.stream(mapping.getValue().getMethodParameters())
                .filter(parameter -> AnnotatedElementUtils.hasAnnotation(parameter.getParameter(), RequestBody.class))
                .map(parameter -> (Class<?>) parameter.getParameterType()).findFirst().orElse(null);
            TableInfo table = body == null ? null : TableInfoHelper.getTableInfos().stream()
                .filter(info -> body.getSimpleName().equals(info.getEntityType().getSimpleName() + "Bo")).findFirst().orElse(null);
            if (table == null) {
                continue;
            }
            String endpoint = endpoint(mapping.getKey());
            JsonNode valid = bodies.path(endpoint);
            assertThat(valid.isObject()).as("endpoint-bodies.json needs a valid body for %s", endpoint).isTrue();
            Map<String, Integer> lengths = jdbc.queryForList("""
                select lower(column_name) as name, character_maximum_length as size from information_schema.columns
                where lower(table_name) = ? and lower(table_schema) in ('public', lower(database())) and character_maximum_length <= 10000""", table.getTableName().toLowerCase())
                .stream().collect(Collectors.toMap(row -> (String) row.get("name"), row -> ((Number) row.get("size")).intValue()));
            for (var field : table.getFieldList()) {
                Integer length = lengths.get(field.getColumn().toLowerCase());
                if (length == null || field.getPropertyType() != String.class || !declares(body, field.getProperty())) {
                    continue;
                }
                ObjectNode request = ((ObjectNode) valid).deepCopy();
                request.put(field.getProperty(), "x".repeat(length + 1));
                String[] parts = endpoint.split(" ", 2);
                Api.Reply reply = admin.send(parts[0], parts[1].replaceAll("\\{\\w+}", "1"), "application/json", json.writeValueAsBytes(request));
                checked.add(endpoint);
                if (reply.msg().contains(DATABASE_ERROR) || reply.msg().contains("Exception") || reply.msg().contains("SQL")) {
                    problems.put(endpoint + " " + field.getProperty() + "(" + length + ")", reply.msg());
                }
            }
        }
        assertThat(checked).hasSizeGreaterThan(20);
        assertThat(problems.keySet()).as("fields that reach the database although they exceed the column").isEmpty();
    }

    private static boolean declares(Class<?> type, String property) {
        return Arrays.stream(type.getDeclaredFields()).anyMatch(field -> field.getName().equals(property));
    }

    private static String endpoint(RequestMappingInfo info) {
        return info.getMethodsCondition().getMethods().iterator().next() + " " + info.getPatternValues().iterator().next();
    }
}
