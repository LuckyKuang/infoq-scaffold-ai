package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.system.service.SysMenuService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 依据 docs/specs/menu-permission/spec.md：菜单维护、路由唯一性、动态路由与级联删除。 */
class MenuManagementTest extends BlackboxCase {

    @Autowired
    private SysMenuService menus;

    private final Map<String, Object> draft = with(Map.of(), "parentId", 1, "menuName", "报表", "orderNum", 50, "path", "report",
        "component", "system/report/index", "isFrame", "1", "isCache", "0", "menuType", "C", "visible", "0", "status", "0", "perms", "system:report:list");

    private static JsonNode child(JsonNode nodes, String field, String value) {
        return nodes.valueStream().filter(node -> value.equals(node.path(field).asString(""))).findFirst()
            .orElseThrow(() -> new AssertionError(value + " not found in " + nodes));
    }

    private Long id(String name) {
        return value("select menu_id from sys_menu where menu_name = ?", Long.class, name);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "?menuName=%E7%94%A8%E6%88%B7%E7%AE%A1%E7%90%86 | 100",
        "?menuType=M&parentId=0                          | 1,2",
        "?parentId=108&menuType=C                        | 500,501",
        "?parentId=1&menuType=M                          | 108",
        "?visible=1&menuName=%E5%88%86%E9%85%8D          | 131",
        "?status=1                                       | 104",
        "?menuName=nobody                                | ''"
    })
    void listFilters(String query, String expected) {
        jdbc.update("update sys_menu set status = '1' where menu_id = 104");
        jdbc.update("update sys_menu set visible = '0' where menu_id = 130");
        Api.Reply reply = admin.get("/system/menu/list" + query);
        ok(reply);
        assertThat(longs(reply.data(), "menuId")).containsExactlyElementsOf(
            expected.isEmpty() ? List.of() : java.util.Arrays.stream(expected.split(",")).map(Long::valueOf).toList());
    }

    @Test
    void ordinaryUsersOnlySeeTheirOwnMenusInTheRoleEditor() {
        Api limited = as("system:menu:query", "system:role:list");
        List<String> labels = texts(limited.get("/system/menu/treeselect").data(), "label");
        assertThat(labels).doesNotContain("系统监控");
        assertThat(limited.get("/system/menu/treeselect").text()).contains("角色管理").doesNotContain("岗位管理");
        accounts.user(4005L, "nomenus", 103L);
        assertThat(asUser(4005L).get("/system/menu/getRouters").data().size()).isZero();
    }

    @Test
    void treeSelectNestsChildrenAndExposesDisplayAttributes() {
        JsonNode system = child(admin.get("/system/menu/treeselect").data(), "label", "系统管理");
        JsonNode user = child(system.path("children"), "label", "用户管理");
        assertThat(user.path("menuType").asString()).isEqualTo("C");
        assertThat(user.path("icon").asString()).isEqualTo("user");
        assertThat(user.path("visible").asString()).isEqualTo("0");
        assertThat(user.path("status").asString()).isEqualTo("0");
        assertThat(texts(user.path("children"), "label")).contains("用户查询", "用户新增");
        assertThat(admin.get("/system/menu/treeselect?menuName=nobody").data().size()).isZero();
    }

    @Test
    void roleTreeMarksGrantedMenus() {
        accounts.role(4001L, "menus", "1");
        jdbc.update("insert into sys_role_menu(role_id, menu_id) values (4001, 1), (4001, 100), (4001, 101)");
        JsonNode linked = admin.get("/system/menu/roleMenuTreeselect/4001").data();
        // 父子联动时不回传父节点 1，避免前端把它的全部子菜单误勾选
        assertThat(linked.path("checkedKeys").valueStream().map(JsonNode::asLong).toList()).containsExactlyInAnyOrder(100L, 101L);
        assertThat(texts(linked.path("menus"), "label")).contains("系统管理", "系统监控");
        jdbc.update("update sys_role set menu_check_strictly = 0 where role_id = 4001");
        assertThat(admin.get("/system/menu/roleMenuTreeselect/4001").data().path("checkedKeys").valueStream().map(JsonNode::asLong).toList())
            .containsExactlyInAnyOrder(1L, 100L, 101L);
        rejected(admin.get("/system/menu/roleMenuTreeselect/999999"), "角色不存在");
    }

    @Test
    void roleTreeRequiresAccessToTheRole() {
        accounts.role(4001L, "menus", "1");
        jdbc.update("update sys_role set create_dept = 103 where role_id = 4001");
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 104L, "system:menu:query"));
        rejected(scoped.get("/system/menu/roleMenuTreeselect/4001"), "没有权限访问部分角色数据");
        jdbc.update("update sys_role set create_dept = 104 where role_id = 4001");
        ok(scoped.get("/system/menu/roleMenuTreeselect/4001"));
    }

    @Test
    void createAndDetailRoundTrip() {
        ok(admin.post("/system/menu", with(draft, "queryParam", "{\"id\":1}", "icon", "chart", "remark", "备注")));
        JsonNode menu = admin.get("/system/menu/" + id("报表")).data();
        assertThat(menu.path("path").asString()).isEqualTo("report");
        assertThat(menu.path("component").asString()).isEqualTo("system/report/index");
        assertThat(menu.path("perms").asString()).isEqualTo("system:report:list");
        assertThat(menu.path("queryParam").asString()).isEqualTo("{\"id\":1}");
        assertThat(menu.path("orderNum").asInt()).isEqualTo(50);
    }

    @Test
    void menuNamesAreUniqueAmongSiblingsOnly() {
        rejected(admin.post("/system/menu", with(draft, "menuName", "用户管理")), "菜单名称已存在");
        ok(admin.post("/system/menu", with(draft, "menuName", "用户管理", "parentId", 2)));
        rejected(admin.put("/system/menu", with(draft, "menuId", 101, "menuName", "用户管理")), "菜单名称已存在");
        ok(admin.put("/system/menu", with(draft, "menuId", 101, "menuName", "角色管理", "path", "role")));
    }

    @Test
    void routesMustBeUniqueAmongSiblingsAndByRouteName() {
        rejected(admin.post("/system/menu", with(draft, "path", "user")), "路由名称或地址已存在");
        rejected(admin.post("/system/menu", with(draft, "path", "USER")), "路由名称或地址已存在");
        rejected(admin.post("/system/menu", with(draft, "parentId", 2, "path", "user")), "路由名称或地址已存在");
        rejected(admin.post("/system/menu", with(draft, "parentId", 0, "path", "system", "menuType", "M")), "路由名称或地址已存在");
        rejected(admin.post("/system/menu", with(draft, "path", "")), "路由名称或地址已存在");
        rejected(admin.put("/system/menu", with(draft, "menuId", 101, "path", "user")), "路由名称或地址已存在");
        ok(admin.post("/system/menu", draft));
        ok(admin.put("/system/menu", with(draft, "menuId", id("报表"), "orderNum", 51)));
        ok(admin.post("/system/menu", with(draft, "menuName", "大写", "path", "Ledger")));
        rejected(admin.post("/system/menu", with(draft, "menuName", "小写", "path", "ledger")), "路由名称或地址已存在");
    }

    @Test
    void rootPagesDoNotOccupyAGlobalRouteName() {
        ok(admin.post("/system/menu", with(draft, "parentId", 0, "menuName", "首页一", "path", "standalone")));
        ok(admin.post("/system/menu", with(draft, "parentId", 2, "menuName", "首页二", "path", "other")));
        rejected(admin.post("/system/menu", with(draft, "parentId", 0, "menuName", "首页三", "path", "standalone")), "路由名称或地址已存在");
    }

    @Test
    void buttonsDoNotTakePartInRouteChecks() {
        Map<String, Object> button = Map.of("parentId", 100, "menuName", "用户审核", "orderNum", 9, "menuType", "F", "perms", "system:user:audit",
            "isFrame", "1", "isCache", "0", "visible", "0", "status", "0");
        ok(admin.post("/system/menu", button));
        assertThat(value("select perms from sys_menu where menu_name = '用户审核'", String.class)).isEqualTo("system:user:audit");
        ok(admin.post("/system/menu", with(button, "menuName", "用户审核2", "path", "user")));
        ok(admin.post("/system/menu", with(button, "menuName", "用户审核3", "path", "report")));
        ok(admin.post("/system/menu", draft));
        ok(admin.put("/system/menu", with(button, "menuId", id("用户审核"), "perms", "system:user:approve")));
    }

    @Test
    void externalLinksMustUseHttp() {
        rejected(admin.post("/system/menu", with(draft, "isFrame", "0", "path", "docs")), "地址必须以http(s)://开头");
        rejected(admin.post("/system/menu", with(draft, "isFrame", "0", "path", "javascript:alert(1)")), "地址必须以http(s)://开头");
        rejected(admin.put("/system/menu", with(draft, "menuId", 101, "menuName", "角色管理", "isFrame", "0", "path", "ftp://x")), "地址必须以http(s)://开头");
        ok(admin.post("/system/menu", with(draft, "isFrame", "0", "path", "https://example.com/docs")));
    }

    @Test
    void validatesFields() {
        rejected(admin.post("/system/menu", with(draft, "menuName", "")), "菜单名称不能为空");
        rejected(admin.post("/system/menu", with(draft, "menuName", "菜".repeat(51))), "菜单名称长度不能超过50个字符");
        rejected(admin.post("/system/menu", with(draft, "path", "p".repeat(201))), "路由地址不能超过200个字符");
        rejected(admin.post("/system/menu", with(draft, "component", "c".repeat(256))), "组件路径不能超过");
        rejected(admin.post("/system/menu", with(draft, "perms", "bad perms!")), "权限标识必须符合");
        rejected(admin.post("/system/menu", with(draft, "perms", "a:" + "b".repeat(99))), "权限标识长度不能超过100个字符");
        rejected(admin.post("/system/menu", with(draft, "queryParam", "[1]")), "路由参数必须符合JSON格式");
        rejected(admin.post("/system/menu", with(draft, "menuType", "")), "菜单类型不能为空");
        rejected(admin.post("/system/menu", with(draft, "orderNum", null)), "显示顺序不能为空");
        ok(admin.post("/system/menu", with(draft, "menuName", "菜".repeat(50), "path", "p".repeat(200))));
    }

    @Test
    void editRejectsSelfParentAndMissingId() {
        rejected(admin.put("/system/menu", with(draft, "menuId", 1, "parentId", 1)), "上级菜单不能选择自己");
        rejected(admin.put("/system/menu", with(draft, "menuName", "无编号")), "菜单ID不能为空");
        assertThat(admin.put("/system/menu", with(draft, "menuId", 999999)).code()).isEqualTo(500);
    }

    @Test
    void editRejectsMovingAMenuBelowItsOwnDescendants() {
        rejected(admin.put("/system/menu", with(draft, "menuId", 1, "menuName", "系统管理", "parentId", 108, "path", "system", "menuType", "M")), "上级菜单不能选择");
        assertThat(value("select parent_id from sys_menu where menu_id = 1", Long.class)).isZero();
    }

    @Test
    void disabledRolesGrantNothing() {
        accounts.role(4002L, "viewer", "1", "system:post:list");
        accounts.user(4002L, "viewer", 103L, 4002L);
        jdbc.update("insert into sys_role_menu(role_id, menu_id) values (4002, 1), (4002, 100)");
        jdbc.update("update sys_menu set perms = null where menu_id = 100");
        ok(asUser(4002L).get("/system/post/list"));
        assertThat(asUser(4002L).get("/system/menu/getRouters").data().size()).isEqualTo(1);
        assertThat(asUser(4002L).get("/system/user/getInfo").data().path("permissions").valueStream().map(JsonNode::asString).toList()).containsExactly("system:post:list");
        assertThat(menus.selectMenuPermsByRoleId(4002L)).containsExactly("system:post:list");
        jdbc.update("update sys_role set status = '1' where role_id = 4002");
        assertThat(menus.selectMenuPermsByRoleId(4002L)).isEmpty();
        assertThat(asUser(4002L).get("/system/post/list").status()).isEqualTo(403);
        assertThat(asUser(4002L).get("/system/menu/getRouters").data().size()).isZero();
    }

    private final Map<String, Object> userMenu = with(Map.of(), "menuId", 100, "parentId", 1, "menuName", "用户管理", "orderNum", 1, "path", "user",
        "component", "system/user/index", "isFrame", "1", "isCache", "0", "menuType", "C", "visible", "0", "perms", "system:user:list");

    private List<String> permissions(long user) {
        return asUser(user).get("/system/user/getInfo").data().path("permissions").valueStream().map(JsonNode::asString).toList();
    }

    /** 停用菜单等于收回它和全部下级提供的接口权限，已登录的人也不例外。 */
    @Test
    void disablingAMenuWithdrawsItsPermissionsImmediately() {
        accounts.role(4007L, "grants", "1", "system:user:list", "system:user:add", "system:post:list");
        accounts.user(4007L, "grants", 103L, 4007L);
        accounts.role(4008L, "buttons", "1", "system:user:add", "system:post:list");
        accounts.user(4008L, "buttons", 103L, 4008L);
        accounts.role(4009L, "posts", "1", "system:post:list");
        accounts.user(4009L, "posts", 103L, 4009L);
        Api granted = asUser(4007L);
        Api button = asUser(4008L);
        Api unrelated = asUser(4009L);
        jdbc.update("insert into sys_role_menu(role_id, menu_id) values (1, 100)");
        ok(granted.get("/system/user/list"));

        ok(admin.put("/system/menu", with(userMenu, "status", "1")));
        assertThat(granted.get("/system/user/list").status()).isEqualTo(401);
        assertThat(button.get("/system/user/getInfo").status()).as("only holds a button below the menu").isEqualTo(401);
        ok(unrelated.get("/system/post/list"));
        ok(admin.get("/system/user/list"));
        assertThat(asUser(4007L).get("/system/user/list").status()).isEqualTo(403);
        assertThat(permissions(4007L)).containsExactly("system:post:list");
        assertThat(permissions(4008L)).containsExactly("system:post:list");
        assertThat(menus.selectMenuPermsByRoleId(4007L)).containsExactly("system:post:list");

        Api again = asUser(4007L);
        ok(admin.put("/system/menu", with(userMenu, "status", "1", "orderNum", 2)));
        ok(again.get("/system/post/list"));
        ok(admin.put("/system/menu", with(userMenu, "status", "0")));
        ok(again.get("/system/post/list"));
        assertThat(permissions(4007L)).containsExactlyInAnyOrder("system:user:list", "system:user:add", "system:post:list");
    }

    @Test
    void disabledDirectoriesWithdrawEverythingBelowThem() {
        accounts.role(4007L, "grants", "1", "system:user:add", "monitor:operLog:list", "monitor:online:list");
        accounts.user(4007L, "grants", 103L, 4007L);
        jdbc.update("update sys_menu set status = '1' where menu_id = 1");
        assertThat(permissions(4007L)).containsExactly("monitor:online:list");
        assertThat(menus.selectMenuPermsByRoleId(4007L)).containsExactly("monitor:online:list");
        assertThat(asUser(4007L).get("/monitor/operLog/list").status()).isEqualTo(403);
    }

    @Test
    void aPermissionSurvivesWhileAnotherEnabledMenuStillGrantsIt() {
        accounts.role(4007L, "grants", "1", "system:user:list", "system:post:list");
        accounts.user(4007L, "grants", 103L, 4007L);
        jdbc.update("update sys_menu set perms = 'system:user:list' where menu_id = 104");
        ok(admin.put("/system/menu", with(userMenu, "status", "1")));
        assertThat(permissions(4007L)).containsExactly("system:user:list");
    }

    @Test
    void aMenuStaysEnabledWhenExistingSessionsCannotBeEnded() {
        accounts.role(4007L, "grants", "1", "system:user:list");
        accounts.user(4007L, "grants", 103L, 4007L);
        Api granted = asUser(4007L);
        redis.failKeys(cc.infoq.common.security.auth.SecurityAuthNames.TOKEN_ROLE_INDEX_KEY_PREFIX);
        assertThat(admin.put("/system/menu", with(userMenu, "status", "1")).code()).isEqualTo(503);
        redis.recover();
        assertThat(value("select status from sys_menu where menu_id = 100", String.class)).isEqualTo("0");
        ok(granted.get("/system/user/list"));
    }

    @Test
    void deleteIsBlockedByChildrenAndRoleGrants() {
        rejected(admin.delete("/system/menu/100"), "存在子菜单,不允许删除");
        accounts.role(4003L, "granted", "1", "system:user:add");
        Long add = value("select menu_id from sys_menu where perms = 'system:user:add'", Long.class);
        rejected(admin.delete("/system/menu/" + add), "菜单已分配,不允许删除");
        jdbc.update("delete from sys_role_menu where menu_id = ?", add);
        ok(admin.delete("/system/menu/" + add));
        assertThat(count("select count(*) from sys_menu where menu_id = ?", add)).isZero();
        assertThat(admin.delete("/system/menu/999999").code()).isEqualTo(500);
    }

    @Test
    void cascadeDeleteRemovesGrantsButRejectsOrphans() {
        jdbc.update("delete from sys_role_menu where menu_id = 104");
        jdbc.update("insert into sys_role_menu(role_id, menu_id) values (4, 104)");
        rejected(admin.delete("/system/menu/cascade/104"), "存在子菜单,不允许删除");
        List<Long> tree = jdbc.queryForList("select menu_id from sys_menu where menu_id = 104 or parent_id = 104", Long.class);
        ok(admin.delete("/system/menu/cascade/" + String.join(",", tree.stream().map(String::valueOf).toList())));
        assertThat(count("select count(*) from sys_menu where menu_id = 104 or parent_id = 104")).isZero();
        assertThat(count("select count(*) from sys_role_menu where menu_id = 104")).isZero();
        assertThat(count("select count(*) from sys_menu where menu_id = 103")).isEqualTo(1);
    }

    @Test
    void routersDescribeDirectoriesPagesAndHiddenEntries() {
        JsonNode routers = admin.get("/system/menu/getRouters").data();
        JsonNode system = child(routers, "path", "/system");
        assertThat(system.path("component").asString()).isEqualTo("Layout");
        assertThat(system.path("redirect").asString()).isEqualTo("noRedirect");
        assertThat(system.path("alwaysShow").asBoolean()).isTrue();
        assertThat(system.path("name").asString()).isEqualTo("System1");
        assertThat(system.path("meta").path("title").asString()).isEqualTo("系统管理");
        JsonNode user = child(system.path("children"), "path", "user");
        assertThat(user.path("component").asString()).isEqualTo("system/user/index");
        assertThat(user.path("name").asString()).isEqualTo("User100");
        assertThat(user.path("hidden").asBoolean()).isFalse();
        JsonNode log = child(system.path("children"), "path", "log");
        assertThat(log.path("component").asString()).isEqualTo("ParentView");
        assertThat(texts(log.path("children"), "path")).containsExactly("operLog", "loginInfo");
        JsonNode assign = child(system.path("children"), "path", "user-auth/role/:userId");
        assertThat(assign.path("hidden").asBoolean()).isTrue();
        assertThat(assign.path("meta").path("noCache").asBoolean()).isTrue();
        assertThat(assign.path("meta").path("activeMenu").asString()).isEqualTo("/system/user");
        assertThat(routers.toString()).doesNotContain("用户新增");
    }

    @Test
    void routersSupportRootPagesInnerLinksAndExternalLinks() {
        ok(admin.post("/system/menu", with(draft, "parentId", 0, "menuName", "大屏", "path", "board", "component", "board/index", "queryParam", "{\"a\":1}")));
        ok(admin.post("/system/menu", with(draft, "parentId", 0, "menuName", "内嵌", "path", "https://www.example.com:8080", "component", "", "menuType", "M", "isFrame", "1")));
        ok(admin.post("/system/menu", with(draft, "parentId", 1, "menuName", "子内嵌", "path", "http://docs.example.com", "component", "", "isFrame", "1")));
        ok(admin.post("/system/menu", with(draft, "parentId", 0, "menuName", "外链", "path", "https://example.org", "component", "", "menuType", "M", "isFrame", "0")));
        JsonNode routers = admin.get("/system/menu/getRouters").data();

        JsonNode page = routers.valueStream().filter(node -> node.path("children").path(0).path("path").asString("").equals("board")).findFirst().orElseThrow();
        assertThat(page.path("path").asString()).isEqualTo("/");
        assertThat(page.path("component").asString()).isEqualTo("Layout");
        assertThat(page.path("meta").isMissingNode() || page.path("meta").isNull()).isTrue();
        assertThat(page.path("children").path(0).path("component").asString()).isEqualTo("board/index");
        assertThat(page.path("children").path(0).path("name").asString()).isEqualTo("Board" + id("大屏"));
        assertThat(page.path("children").path(0).path("meta").path("title").asString()).isEqualTo("大屏");
        assertThat(page.path("query").asString()).isEqualTo("{\"a\":1}");
        assertThat(page.path("children").path(0).path("query").asString()).isEqualTo("{\"a\":1}");

        JsonNode inner = routers.valueStream().filter(node -> node.path("meta").path("title").asString("").equals("内嵌")).findFirst().orElseThrow();
        assertThat(inner.path("path").asString()).isEqualTo("/");
        assertThat(inner.path("children").path(0).path("component").asString()).isEqualTo("InnerLink");
        assertThat(inner.path("children").path(0).path("path").asString()).isEqualTo("example/com/8080");
        assertThat(inner.path("meta").path("link").asString("")).isEmpty();
        assertThat(inner.path("children").path(0).path("name").asString()).isEqualTo("Example/com/8080" + id("内嵌"));
        assertThat(inner.path("children").path(0).path("meta").path("link").asString()).isEqualTo("https://www.example.com:8080");

        JsonNode nested = child(child(routers, "path", "/system").path("children"), "path", "docs/example/com");
        assertThat(nested.path("component").asString()).isEqualTo("InnerLink");
        assertThat(nested.path("meta").path("link").asString()).isEqualTo("http://docs.example.com");

        JsonNode external = child(routers, "path", "https://example.org");
        assertThat(external.path("component").asString()).isEqualTo("Layout");
        assertThat(external.path("meta").path("link").asString()).isEqualTo("https://example.org");
    }

    /**
     * 菜单表单提示“外网地址需内链访问则以 http(s):// 开头”，一级的“目录”和“菜单”都可以这样填
     */
    @Test
    void rootMenuWithWebAddressIsEmbedded() {
        ok(admin.post("/system/menu", with(draft, "parentId", 0, "menuName", "内嵌", "path", "https://www.example.com", "component", "", "menuType", "C", "isFrame", "1")));
        JsonNode routers = admin.get("/system/menu/getRouters").data();
        JsonNode inner = routers.valueStream().filter(node -> node.path("meta").path("title").asString("").equals("内嵌")).findFirst().orElseThrow();
        assertThat(inner.path("path").asString()).isEqualTo("/");
        assertThat(inner.path("component").asString()).isEqualTo("Layout");
        JsonNode page = inner.path("children").path(0);
        assertThat(page.path("path").asString()).isEqualTo("example/com");
        assertThat(page.path("component").asString()).isEqualTo("InnerLink");
        assertThat(page.path("meta").path("link").asString()).isEqualTo("https://www.example.com");
    }

    @Test
    void routersAreLimitedToGrantedEnabledMenus() {
        accounts.role(4004L, "partial", "1", "system:user:list", "system:post:list", "system:user:add");
        accounts.user(4004L, "partial", 103L, 4004L);
        jdbc.update("insert into sys_role_menu(role_id, menu_id) values (4004, 1)");
        jdbc.update("update sys_menu set status = '1' where menu_id = 104");
        JsonNode routers = asUser(4004L).get("/system/menu/getRouters").data();
        assertThat(texts(routers, "path")).containsExactly("/system");
        assertThat(texts(routers.path(0).path("children"), "path")).containsExactly("user");
    }

    @Test
    void routersFollowTheMaintainedOrderAndSkipDisabledMenusAndButtonsForEveryone() {
        accounts.role(4006L, "menus", "1", "system:user:list", "system:role:list", "system:menu:list", "system:dept:list");
        accounts.user(4006L, "menus", 103L, 4006L);
        ok(admin.post("/system/menu", Map.of("parentId", 1, "menuName", "目录按钮", "orderNum", 0, "menuType", "F", "perms", "system:direct:button",
            "isFrame", "1", "isCache", "0", "visible", "0", "status", "0")));
        jdbc.update("insert into sys_role_menu(role_id, menu_id) values (4006, 1), (4006, ?)", id("目录按钮"));
        jdbc.update("update sys_menu set status = '1' where menu_id = 101");
        jdbc.update("update sys_menu set order_num = 0 where menu_id = 103");
        for (Api user : List.of(admin, asUser(4006L))) {
            List<String> pages = texts(child(user.get("/system/menu/getRouters").data(), "path", "/system").path("children"), "path");
            assertThat(pages).doesNotContain("role", "").filteredOn(page -> !page.contains(":")).startsWith("dept", "user", "menu");
        }
    }

    @Test
    void externalLinksCanBeEdited() {
        ok(admin.post("/system/menu", Map.of("menuName", "外链", "parentId", 0, "orderNum", 1, "menuType", "M", "isFrame", "0", "path", "https://example.com", "visible", "0", "status", "0", "isCache", "1")));
        Long id = value("select menu_id from sys_menu where menu_name = '外链'", Long.class);
        ok(admin.put("/system/menu", Map.of("menuId", id, "menuName", "外链", "parentId", 0, "orderNum", 2, "menuType", "M", "isFrame", "0", "path", "https://example.org", "visible", "0", "status", "0", "isCache", "1")));
        assertThat(value("select path from sys_menu where menu_id = ?", String.class, id)).isEqualTo("https://example.org");
    }
}
