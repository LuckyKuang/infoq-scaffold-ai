package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JavaType;
import tools.jackson.databind.exc.UnrecognizedPropertyException;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 全部接口的访问契约：{@code endpoint-access.csv} 逐个登记接口要求的身份与权限，新增接口不登记则失败。
 *
 * <p>规则：public 匿名可用；login 仅需登录；perm 需要该权限；admin 还要求超级管理员角色。
 */
class EndpointAccessTest extends BlackboxCase {

    private static final Map<String, Object> BODIES = bodies();

    private record Rule(String method, String path, String access, String permission) {
        String id() {
            return method + " " + path;
        }

        /** 路径变量填入不存在的主键，避免产生真实业务副作用。 */
        String url() {
            return path.replaceAll("\\{[^}]*}", "999999999");
        }
    }

    private static List<String> lines(String resource) {
        try (var input = EndpointAccessTest.class.getResourceAsStream(resource)) {
            return new String(input.readAllBytes(), StandardCharsets.UTF_8).lines().filter(line -> !line.isBlank() && !line.startsWith("#")).toList();
        } catch (IOException e) {
            throw new AssertionError(e);
        }
    }

    private static List<Rule> rules() {
        return lines("/endpoint-access.csv").stream().map(line -> line.split(",", -1))
            .map(part -> new Rule(part[0], part[1], part[2], part[3])).toList();
    }

    private static Map<String, Object> bodies() {
        try (var input = EndpointAccessTest.class.getResourceAsStream("/endpoint-bodies.json")) {
            return new tools.jackson.databind.ObjectMapper().readValue(input, new tools.jackson.core.type.TypeReference<>() {
            });
        } catch (IOException e) {
            throw new AssertionError(e);
        }
    }

    @Test
    void everyApplicationEndpointIsRegisteredExactlyOnce() {
        TreeSet<String> actual = new TreeSet<>();
        context.getBean("requestMappingHandlerMapping", RequestMappingHandlerMapping.class).getHandlerMethods()
            .forEach((RequestMappingInfo info, org.springframework.web.method.HandlerMethod handler) -> {
                if (handler.getBeanType().getName().startsWith("cc.infoq.")) {
                    info.getMethodsCondition().getMethods().forEach(method ->
                        info.getPatternValues().forEach(path -> actual.add(method + " " + path)));
                }
            });
        List<String> registered = rules().stream().map(Rule::id).toList();
        assertThat(registered).doesNotHaveDuplicates();
        assertThat(new TreeSet<>(registered)).isEqualTo(actual);
    }

    /** {@code endpoint-fields.csv} 登记每个 JSON 请求体接受的字段；前端单元测试据此检查发送的字段，多余的字段会被后端拒绝。 */
    @Test
    void acceptedBodyFieldsOfEveryEndpointAreRegistered() {
        JsonMapper mapper = context.getBean(JsonMapper.class);
        TreeSet<String> actual = new TreeSet<>();
        context.getBean("requestMappingHandlerMapping", RequestMappingHandlerMapping.class).getHandlerMethods().forEach((info, handler) -> {
            for (MethodParameter parameter : handler.getMethodParameters()) {
                if (!handler.getBeanType().getName().startsWith("cc.infoq.") || !parameter.hasParameterAnnotation(RequestBody.class)) {
                    continue;
                }
                JavaType type = mapper.constructType(parameter.getGenericParameterType());
                try {
                    mapper.readerFor(type.isContainerType() ? type.getContentType() : type).readValue("{\"?\":0}");
                } catch (UnrecognizedPropertyException e) {
                    String fields = String.join(" ", new TreeSet<>(e.getKnownPropertyIds().stream().map(String::valueOf).toList()));
                    info.getMethodsCondition().getMethods().forEach(method ->
                        info.getPatternValues().forEach(path -> actual.add(method + "," + path + "," + fields)));
                } catch (JacksonException e) {
                    // 主键数组和原始文本没有字段
                }
            }
        });
        assertThat(new TreeSet<>(lines("/endpoint-fields.csv"))).isEqualTo(actual);
    }

    @Test
    void anonymousCallersReachOnlyPublicEndpoints() {
        List<String> violations = new ArrayList<>();
        for (Rule rule : rules()) {
            if (rule.path().startsWith("/resource/sse") || rule.path().startsWith("/auth/browser-session")) {
                continue; // 由控制器或 CSRF 过滤器单独认证，见 SseConnectionTest 与 BrowserSessionTest
            }
            int status = call(anonymous, rule).status();
            if ("public".equals(rule.access()) == (status == 401)) {
                violations.add(rule.id() + " -> " + status);
            }
        }
        assertThat(violations).isEmpty();
    }

    @Test
    void loggedInUserWithoutPermissionIsForbiddenEverywhereExceptSelfService() {
        Api nobody = as();
        List<String> violations = new ArrayList<>();
        for (Rule rule : rules()) {
            if (List.of("perm", "admin").contains(rule.access())) {
                Api.Reply reply = call(nobody, rule);
                if (reply.status() != 403) {
                    violations.add(rule.id() + " -> " + reply.status());
                }
            }
        }
        assertThat(violations).isEmpty();
    }

    @Test
    void holdingEveryOtherPermissionStillDoesNotUnlockAnEndpoint() {
        // 逐个验证“缺的正是这一个权限”，防止接口错绑到其他权限标识
        TreeSet<String> permissions = new TreeSet<>();
        rules().stream().map(Rule::permission).filter(value -> !value.isEmpty()).forEach(permissions::add);
        Map<String, Api> allExcept = new TreeMap<>();
        long role = accounts.role(70_000, "except_one", "1", permissions.toArray(String[]::new));
        long id = role;
        for (String missing : permissions) {
            // 权限在登录时写入会话：每个账号登录前收回一个权限，登录后再恢复给下一个账号使用
            accounts.revoke(role, missing);
            accounts.user(++id, "except_" + id, 103L, role);
            TreeSet<String> others = new TreeSet<>(permissions);
            others.remove(missing);
            assertThat(new TreeSet<>(accounts.loginUser(id).getMenuPermission())).isEqualTo(others);
            allExcept.put(missing, asUser(id));
            accounts.grant(role, missing);
        }
        List<String> violations = new ArrayList<>();
        for (Rule rule : rules()) {
            if (!rule.permission().isEmpty()) {
                int status = call(allExcept.get(rule.permission()), rule).status();
                if (status != 403) {
                    violations.add(rule.id() + " without " + rule.permission() + " -> " + status);
                }
            }
        }
        assertThat(violations).isEmpty();
    }

    @Test
    void exactPermissionUnlocksTheEndpointAndAdminEndpointsAlsoNeedTheSuperAdminRole() {
        TreeSet<String> permissions = new TreeSet<>();
        rules().stream().map(Rule::permission).filter(value -> !value.isEmpty()).forEach(permissions::add);
        Map<String, Api> only = new TreeMap<>();
        long id = 60_000;
        for (String permission : permissions) {
            accounts.role(++id, "only_" + id, "1", permission);
            accounts.user(id, "only_" + id, 103L, id);
            only.put(permission, asUser(id));
        }
        List<String> violations = new ArrayList<>();
        for (Rule rule : rules()) {
            if (rule.permission().isEmpty()) {
                continue;
            }
            int status = call(only.get(rule.permission()), rule).status();
            if ("admin".equals(rule.access()) != (status == 403)) {
                violations.add(rule.id() + " with only " + rule.permission() + " -> " + status);
            }
        }
        assertThat(violations).isEmpty();
    }

    private static Api.Reply call(Api api, Rule rule) {
        if (rule.path().endsWith("/upload") || rule.path().endsWith("/importData") || rule.path().endsWith("/avatar")) {
            String field = rule.path().endsWith("/avatar") ? "avatarfile" : "file";
            return api.upload(rule.method(), rule.url(), field, "empty.bin", "application/octet-stream", new byte[0]);
        }
        boolean hasBody = List.of("POST", "PUT").contains(rule.method());
        if (!hasBody) {
            return api.send(rule.method(), rule.url(), null, null);
        }
        // 参数校验先于方法级鉴权执行，必须提交合法请求体才能证明拒绝来自权限
        Object body = BODIES.getOrDefault(rule.id(), Map.of());
        return api.encrypted().json(rule.method(), rule.url(), body);
    }

    @Test
    void unsupportedMethodsAreReportedAsSuch() {
        Api.Reply reply = anonymous.get("/auth/login");
        assertThat(reply.toString()).contains("405").doesNotContain("加密");
    }
}
