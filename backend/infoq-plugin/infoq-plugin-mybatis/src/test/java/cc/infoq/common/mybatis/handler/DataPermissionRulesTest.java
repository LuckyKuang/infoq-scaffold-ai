package cc.infoq.common.mybatis.handler;

import cc.infoq.common.domain.dto.RoleDTO;
import cc.infoq.common.domain.model.LoginUser;
import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.mybatis.annotation.DataColumn;
import cc.infoq.common.mybatis.annotation.DataPermission;
import cc.infoq.common.mybatis.aspect.DataPermissionAdvice;
import cc.infoq.common.mybatis.aspect.DataPermissionPointcut;
import cc.infoq.common.mybatis.enums.DataScopeType;
import cc.infoq.common.mybatis.helper.DataPermissionHelper;
import cc.infoq.common.security.auth.CurrentUserService;
import cc.infoq.common.security.auth.LoginUserContext;
import cc.infoq.common.utils.SpringUtils;
import com.baomidou.mybatisplus.core.plugins.IgnoreStrategy;
import com.baomidou.mybatisplus.core.plugins.InterceptorIgnoreHelper;
import net.sf.jsqlparser.expression.Expression;
import net.sf.jsqlparser.parser.CCJSqlParserUtil;
import org.aopalliance.intercept.MethodInvocation;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mockito;
import org.springframework.context.support.GenericApplicationContext;

import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 数据权限规则：每种范围生成的条件、多角色如何合并，以及配置错误时拒绝执行而不是放开数据。 */
@Tag("dev")
class DataPermissionRulesTest {

    /** 供 SQL 模板调用的部门查询。 */
    public static class Scopes {
        public String getRoleCustom(Long roleId) {
            return roleId + "01";
        }

        public String getDeptAndChild(Long deptId) {
            return deptId + "," + deptId + "1";
        }
    }

    interface Rules {
        @DataPermission({@DataColumn(key = "deptName", value = "dept_id"), @DataColumn(key = "userName", value = "create_by")})
        void both();

        @DataPermission(value = {@DataColumn(key = "deptName", value = "dept_id"), @DataColumn(key = "userName", value = "create_by")}, joinStr = "OR")
        void alwaysAny();

        @DataPermission(@DataColumn(key = "userName", value = "create_by"))
        void onlyUser();

        @DataPermission(@DataColumn(key = "deptName", value = " "))
        void blankColumn();

        @DataPermission(@DataColumn(key = "userName", value = "create by"))
        void brokenColumn();

        @DataPermission(@DataColumn(key = "deptName", value = "dept_id", permission = "skip"))
        void skippable();
    }

    @DataPermission(@DataColumn(key = "deptName", value = "dept_id"))
    interface Marked {
        void query();
    }

    interface Plain {
        void query();
    }

    private final PlusDataPermissionHandler handler = new PlusDataPermissionHandler();

    @BeforeAll
    static void services() {
        GenericApplicationContext context = new GenericApplicationContext();
        context.registerBean("sdss", Scopes.class);
        context.refresh();
        new SpringUtils().setApplicationContext(context);
    }

    @BeforeEach
    void currentUser() {
        CurrentUserService service = Mockito.mock(CurrentUserService.class);
        Mockito.when(service.isSuperAdmin(1L)).thenReturn(true);
        LoginUserContext.setCurrentUserService(service);
    }

    @AfterEach
    void clear() {
        LoginUserContext.setCurrentUserService(null);
        DataPermissionHelper.removePermission();
        DataPermissionHelper.clearContext();
        InterceptorIgnoreHelper.clearIgnoreStrategy();
    }

    private static LoginUser user(String... scopes) {
        LoginUser user = new LoginUser();
        user.setUserId(7L);
        user.setDeptId(5L);
        user.setMenuPermission(Set.of());
        List<RoleDTO> roles = new ArrayList<>();
        for (String scope : scopes) {
            RoleDTO role = new RoleDTO();
            role.setRoleId(roles.size() + 1L);
            role.setDataScope(scope);
            roles.add(role);
        }
        user.setRoles(roles);
        return user;
    }

    private String condition(String rule, LoginUser user, boolean select, String where) throws Exception {
        DataPermissionHelper.setPermission(Rules.class.getDeclaredMethod(rule).getAnnotation(DataPermission.class));
        DataPermissionHelper.setVariable("user", user);
        Expression original = where == null ? null : CCJSqlParserUtil.parseCondExpression(where);
        Expression result = handler.getSqlSegment(original, select);
        return result == null ? null : result.toString();
    }

    private String refused(String rule, LoginUser user) {
        String message = assertThrows(ServiceException.class, () -> condition(rule, user, true, null)).getMessage();
        assertTrue(handler.invalid(), "拒绝后也要清除本次权限标记");
        return message;
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', nullValues = "-", value = {
        "1|-", "2|((dept_id IN (101)))", "3|((dept_id = 5))", "4|((dept_id IN (5, 51)))", "5|((create_by = 7))", "6|((dept_id IN (5, 51) OR create_by = 7))"
    })
    @DisplayName("scope: each data scope should limit exactly its own rows")
    void scopes(String scope, String expected) throws Exception {
        assertEquals(expected, condition("both", user(scope), true, null));
    }

    @Test
    @DisplayName("combine: existing conditions stay effective, roles add up when reading and restrict when writing")
    void combining() throws Exception {
        String reading = condition("both", user("3", "5"), true, "status = 0 OR status = 1");
        assertTrue(reading.startsWith("(status = 0 OR status = 1) AND (") && reading.contains(" OR (") && reading.contains("(dept_id = 5)") && reading.contains("(create_by = 7)"), reading);
        String writing = condition("both", user("6", "2"), false, null);
        assertTrue(Set.of("((dept_id IN (5, 51) OR create_by = 7) AND (dept_id IN (201)))", "((dept_id IN (201)) AND (dept_id IN (5, 51) OR create_by = 7))").contains(writing), writing);
        assertTrue(condition("alwaysAny", user("3", "5"), false, null).contains(") OR ("));
        assertEquals("status = 1", condition("both", user("3", "1"), true, "status = 1"), "任一角色拥有全部数据时不再限制");
        LoginUser admin = user("5");
        admin.setUserId(1L);
        assertEquals("status = 1", condition("both", admin, true, "status = 1"), "超级管理员不受限制");
    }

    @Test
    @DisplayName("mismatch: a scope the query cannot express should return nothing instead of everything")
    void inexpressibleScopes() throws Exception {
        assertEquals("(1 = 0)", condition("onlyUser", user("3"), true, null));
        assertEquals("status = 1 AND (1 = 0)", condition("both", user(), true, "status = 1"), "没有角色的用户看不到任何受控数据");
        LoginUser roleless = user();
        roleless.setRoles(null);
        assertEquals("(1 = 0)", condition("both", roleless, false, null));
        LoginUser exempt = user("3");
        exempt.setMenuPermission(Set.of("skip"));
        assertEquals("(1 = 1)", condition("skippable", exempt, true, null));
        assertEquals("((dept_id = 5))", condition("skippable", user("3"), true, null));
    }

    @Test
    @DisplayName("incomplete: missing information should stop the query")
    void incompleteInformation() {
        assertEquals("数据权限解析异常 => 当前登录用户缺失", refused("both", null));
        assertEquals("角色数据范围异常 => 数据列不能为空", refused("blankColumn", user("3")));
        assertTrue(refused("brokenColumn", user("5")).startsWith("数据权限解析异常 => "));
        for (String unknown : new String[]{"9", "", null}) {
            assertTrue(refused("both", user(unknown)).startsWith("角色数据范围异常 => "));
        }
        LoginUser noDept = user("3");
        noDept.setDeptId(null);
        for (String scope : List.of("3", "4", "6")) {
            noDept.getRoles().getFirst().setDataScope(scope);
            assertEquals("角色数据范围异常 => 用户部门ID缺失", refused("both", noDept));
        }
        LoginUser noId = user("5");
        noId.setUserId(null);
        for (String scope : List.of("5", "6")) {
            noId.getRoles().getFirst().setDataScope(scope);
            assertEquals("角色数据范围异常 => 用户ID缺失", refused("both", noId));
        }
        LoginUser noRole = user("2");
        noRole.getRoles().getFirst().setRoleId(null);
        assertEquals("角色数据范围异常 => 角色ID缺失", refused("both", noRole));
        assertNull(DataScopeType.findCode(" "));
    }

    @Test
    @DisplayName("ignore: nesting and other ignore settings should be restored exactly")
    void ignoring() {
        InterceptorIgnoreHelper.handle(IgnoreStrategy.builder().build());
        DataPermissionHelper.ignore(() -> assertTrue(ignored()));
        assertFalse(ignored());
        for (IgnoreStrategy other : List.of(IgnoreStrategy.builder().dynamicTableName(true).build(), IgnoreStrategy.builder().blockAttack(true).build(),
            IgnoreStrategy.builder().illegalSql(true).build(), IgnoreStrategy.builder().others(java.util.Map.of("x", true)).build())) {
            InterceptorIgnoreHelper.handle(other);
            DataPermissionHelper.ignore(() -> {
                DataPermissionHelper.ignore(() -> assertTrue(ignored()));
                assertTrue(ignored(), "内层结束后外层仍应忽略");
            });
            assertFalse(ignored());
            assertTrue(InterceptorIgnoreHelper.hasIgnoreStrategy(), "不能清掉其他忽略设置");
        }
        InterceptorIgnoreHelper.clearIgnoreStrategy();
        assertThrows(IllegalStateException.class, () -> DataPermissionHelper.ignore((Runnable) () -> {
            InterceptorIgnoreHelper.clearIgnoreStrategy();
            throw new IllegalStateException("broken");
        }));
        assertFalse(ignored());
    }

    private static boolean ignored() {
        return InterceptorIgnoreHelper.willIgnoreDataPermission("any");
    }

    @Test
    @DisplayName("annotation: should be found on methods, mapper interfaces and behind proxies")
    void annotations() throws Throwable {
        DataPermissionPointcut pointcut = new DataPermissionPointcut();
        Object proxy = Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[]{Marked.class}, (self, method, args) -> null);
        Object bare = Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[0], (self, method, args) -> null);
        Object implemented = new Marked() {
            @Override
            public void query() {
            }
        };
        assertTrue(pointcut.matches(Rules.class.getDeclaredMethod("both"), Plain.class));
        assertTrue(pointcut.matches(Marked.class.getMethod("query"), proxy.getClass()));
        assertTrue(pointcut.matches(Marked.class.getMethod("query"), Marked.class));
        assertFalse(pointcut.matches(Plain.class.getMethod("query"), Plain.class));
        assertFalse(pointcut.matches(Plain.class.getMethod("query"), bare.getClass()));

        DataPermission[] seen = new DataPermission[1];
        MethodInvocation invocation = Mockito.mock(MethodInvocation.class);
        Mockito.when(invocation.getMethod()).thenReturn(Plain.class.getMethod("query"));
        Mockito.when(invocation.proceed()).thenAnswer(call -> {
            seen[0] = DataPermissionHelper.getPermission();
            return null;
        });
        Mockito.when(invocation.getThis()).thenReturn(proxy);
        new DataPermissionAdvice().invoke(invocation);
        assertSame(Marked.class.getAnnotation(DataPermission.class), seen[0]);
        Mockito.when(invocation.getThis()).thenReturn(implemented);
        new DataPermissionAdvice().invoke(invocation);
        assertNull(seen[0]);
        assertTrue(handler.invalid());
    }
}
