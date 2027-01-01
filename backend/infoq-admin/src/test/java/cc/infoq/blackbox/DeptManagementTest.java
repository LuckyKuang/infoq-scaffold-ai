package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 部门树维护：层级、祖级列表、启停联动、删除保护与数据范围。 */
class DeptManagementTest extends BlackboxCase {

    private final Map<String, Object> draft = Map.of("parentId", 103, "deptName", "平台组", "orderNum", 1, "status", "0", "deptCategory", "platform");

    private List<Long> ids(Api.Reply reply) {
        ok(reply);
        return longs(reply.data(), "deptId");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                       | 100,101,102,110,103,104,106,111,112,120,108,109",
        "?deptId=103            | 103",
        "?parentId=102          | 108,109",
        "?deptName=%E5%B8%82%E5%9C%BA | 104,108",
        "?status=1              | ''",
        "?deptCategory=tech     | 103",
        "?belongDeptId=102      | 102,108,109",
        "?params%5BbeginTime%5D=2020-01-01 00:00:00&params%5BendTime%5D=2020-01-02 00:00:00 | 109"
    })
    void listFiltersAndKeepsTreeOrder(String query, String expected) {
        jdbc.update("update sys_dept set dept_category = 'technology' where dept_id = 103");
        jdbc.update("update sys_dept set create_time = '2020-01-01 12:00:00' where dept_id = 109");
        jdbc.update("insert into sys_dept(dept_id, parent_id, ancestors, dept_name, order_num, status, del_flag) values (120, 103, '0,100,101,103', '前端组', 1, '0', '0')");
        List<Long> wanted = expected.isEmpty() ? List.of() : java.util.Arrays.stream(expected.split(",")).map(Long::valueOf).toList();
        assertThat(ids(admin.get("/system/dept/list" + (query == null ? "" : query)))).containsExactlyElementsOf(wanted);
    }

    @Test
    void dataScopeLimitsListDetailAndOptions() {
        Api scoped = anonymous.bearer(accounts.tokenScoped("4", 102L, "system:dept:list", "system:dept:query", "system:dept:add", "system:dept:edit", "system:dept:remove"));
        assertThat(ids(scoped.get("/system/dept/list"))).containsExactly(102L, 108L, 109L);
        assertThat(ids(scoped.get("/system/dept/optionselect"))).containsExactlyInAnyOrder(102L, 108L, 109L);
        ok(scoped.get("/system/dept/108"));
        rejected(scoped.get("/system/dept/103"), "没有权限访问部门数据");
        rejected(scoped.post("/system/dept", draft), "没有权限访问部门数据");
        rejected(scoped.put("/system/dept", with(draft, "deptId", 104, "parentId", 101)), "没有权限访问部门数据");
        rejected(scoped.put("/system/dept", with(draft, "deptId", 109, "parentId", 101)), "没有权限访问部门数据");
        rejected(scoped.delete("/system/dept/106"), "没有权限访问部门数据");
        assertThat(count("select count(*) from sys_dept where dept_id = 106 and del_flag = '0'")).isEqualTo(1);
    }

    @Test
    void excludeListOmitsTheNodeAndItsDescendants() {
        assertThat(ids(admin.get("/system/dept/list/exclude/101"))).containsExactly(100L, 102L, 108L, 109L);
        assertThat(ids(admin.get("/system/dept/list/exclude/108"))).contains(102L, 109L, 103L).doesNotContain(108L);
    }

    @Test
    void detailIncludesTheParentNameAndStaysCurrentAfterTheParentIsRenamed() {
        assertThat(admin.get("/system/dept/103").data().path("parentName").asString()).isEqualTo("北京总公司");
        assertThat(admin.get("/system/dept/100").data().path("parentName").asString("")).isEmpty();
        ok(admin.put("/system/dept", Map.of("deptId", 101, "parentId", 100, "deptName", "北京公司", "orderNum", 1, "status", "0")));
        assertThat(admin.get("/system/dept/103").data().path("parentName").asString()).isEqualTo("北京公司");
        assertThat(admin.get("/system/dept/999999").data().isNull()).isTrue();
    }

    @Test
    void createExtendsTheParentAncestors() {
        ok(admin.post("/system/dept", draft));
        assertThat(row("select * from sys_dept where dept_name = '平台组'")).containsEntry("ancestors", "0,100,101,103").containsEntry("parent_id", 103L)
            .containsEntry("dept_category", "platform").containsEntry("create_by", 1L);
    }

    @Test
    void createRejectsInvalidParentsDuplicatesAndBadFields() {
        rejected(admin.post("/system/dept", with(draft, "parentId", 101, "deptName", "研发部门")), "部门名称已存在");
        ok(admin.post("/system/dept", with(draft, "parentId", 102, "deptName", "研发部门")));
        rejected(admin.post("/system/dept", with(draft, "parentId", 999999)), "上级部门不存在");
        rejected(admin.post("/system/dept", Map.of("deptName", "无上级", "orderNum", 1)), "上级部门不存在");
        jdbc.update("update sys_dept set status = '1' where dept_id = 109");
        rejected(admin.post("/system/dept", with(draft, "parentId", 109)), "部门停用，不允许新增");
        rejected(admin.post("/system/dept", with(draft, "deptName", "")), "部门名称不能为空");
        rejected(admin.post("/system/dept", with(draft, "deptName", "部".repeat(31))), "部门名称长度不能超过30个字符");
        rejected(admin.post("/system/dept", with(draft, "phone", "1".repeat(12))), "联系电话长度不能超过11个字符");
        rejected(admin.post("/system/dept", with(draft, "email", "bad")), "邮箱格式不正确");
        ok(admin.post("/system/dept", with(draft, "deptName", "部".repeat(30), "phone", "1".repeat(11))));
    }

    @Test
    void newChildBecomesVisibleToDepartmentScopedUsersImmediately() {
        Api scoped = anonymous.bearer(accounts.tokenScoped("4", 102L, "system:dept:list"));
        assertThat(ids(scoped.get("/system/dept/list"))).hasSize(3);
        ok(admin.post("/system/dept", with(draft, "parentId", 108)));
        assertThat(ids(scoped.get("/system/dept/list"))).hasSize(4);
    }

    @Test
    void movingADepartmentRewritesTheWholeSubtree() {
        ok(admin.post("/system/dept", draft));
        Long child = value("select dept_id from sys_dept where dept_name = '平台组'", Long.class);
        ok(admin.post("/system/dept", with(draft, "parentId", child, "deptName", "网关组")));
        ok(admin.put("/system/dept", Map.of("deptId", 103, "parentId", 102, "deptName", "研发部门", "orderNum", 2, "status", "0")));
        assertThat(value("select ancestors from sys_dept where dept_id = 103", String.class)).isEqualTo("0,100,102");
        assertThat(value("select ancestors from sys_dept where dept_id = ?", String.class, child)).isEqualTo("0,100,102,103");
        assertThat(value("select ancestors from sys_dept where dept_name = '网关组'", String.class)).isEqualTo("0,100,102,103," + child);
        assertThat(value("select ancestors from sys_dept where dept_id = 104", String.class)).isEqualTo("0,100,101");
        assertThat(ids(admin.get("/system/dept/list?belongDeptId=102"))).contains(103L, child);
    }

    @Test
    void moveRejectsCyclesAndMissingParents() {
        Map<String, Object> beijing = Map.of("deptId", 101, "parentId", 100, "deptName", "北京总公司", "orderNum", 1, "status", "0");
        rejected(admin.put("/system/dept", with(beijing, "parentId", 101)), "上级部门不能是自己");
        rejected(admin.put("/system/dept", with(beijing, "parentId", 103)), "上级部门不能是当前部门或其子部门");
        rejected(admin.put("/system/dept", with(beijing, "parentId", 999999)), "上级部门不存在");
        rejected(admin.put("/system/dept", with(beijing, "deptId", 999999, "deptName", "幽灵")), "部门不存在，无法修改");
        rejected(admin.put("/system/dept", with(beijing, "deptName", "广州分公司")), "部门名称已存在");
        assertThat(value("select ancestors from sys_dept where dept_id = 101", String.class)).isEqualTo("0,100");
    }

    @Test
    void updateWithoutAParentIsRejectedClearly() {
        rejected(admin.put("/system/dept", Map.of("deptId", 103, "deptName", "研发部门", "orderNum", 2)), "上级部门不能为空");
    }

    @Test
    void theRootDepartmentCanBeRenamedInPlace() {
        ok(admin.put("/system/dept", Map.of("deptId", 100, "parentId", 0, "deptName", "总公司", "orderNum", 0, "status", "0")));
        assertThat(row("select dept_name, ancestors from sys_dept where dept_id = 100")).containsEntry("dept_name", "总公司").containsEntry("ancestors", "0");
    }

    @Test
    void disablingRequiresNoActiveChildrenOrUsers() {
        rejected(admin.put("/system/dept", Map.of("deptId", 101, "parentId", 100, "deptName", "北京总公司", "orderNum", 1, "status", "1")), "包含未停用的子部门");
        rejected(admin.put("/system/dept", Map.of("deptId", 108, "parentId", 102, "deptName", "市场部门", "orderNum", 1, "status", "1")), "存在已分配用户，不能禁用");
        ok(admin.put("/system/dept", Map.of("deptId", 109, "parentId", 102, "deptName", "财务部门", "orderNum", 2, "status", "1")));
        assertThat(value("select status from sys_dept where dept_id = 109", String.class)).isEqualTo("1");
        assertThat(ids(admin.get("/system/dept/optionselect"))).doesNotContain(109L).contains(108L);
        jdbc.update("update sys_dept set status = '1' where parent_id = 101");
        ok(admin.put("/system/dept", Map.of("deptId", 101, "parentId", 100, "deptName", "北京总公司", "orderNum", 1, "status", "1")));
    }

    @Test
    void enablingAChildReenablesAllAncestorsAndRefreshesCachedDetails() {
        jdbc.update("update sys_dept set status = '1' where dept_id in (101, 104, 106)");
        assertThat(admin.get("/system/dept/101").data().path("status").asString()).isEqualTo("1");
        ok(admin.put("/system/dept", Map.of("deptId", 104, "parentId", 101, "deptName", "市场部门", "orderNum", 3, "status", "0")));
        assertThat(jdbc.queryForList("select dept_id from sys_dept where status = '1'", Long.class)).containsExactly(106L);
        assertThat(admin.get("/system/dept/101").data().path("status").asString()).isEqualTo("0");
    }

    @Test
    void deleteIsBlockedByDefaultDepartmentChildrenUsersAndPosts() {
        rejected(admin.delete("/system/dept/100"), "默认部门,不允许删除");
        rejected(admin.delete("/system/dept/102"), "存在下级部门,不允许删除");
        rejected(admin.delete("/system/dept/108"), "部门存在用户,不允许删除");
        rejected(admin.delete("/system/dept/111"), "部门存在岗位,不允许删除");
        ok(admin.delete("/system/dept/106"));
        assertThat(value("select del_flag from sys_dept where dept_id = 106", String.class)).isEqualTo("1");
        assertThat(ids(admin.get("/system/dept/list"))).doesNotContain(106L);
        assertThat(admin.delete("/system/dept/999999").code()).isEqualTo(500);
    }

    @Test
    void optionSelectReturnsRequestedEnabledDepartments() {
        jdbc.update("update sys_dept set status = '1' where dept_id = 104");
        assertThat(ids(admin.get("/system/dept/optionselect?deptIds=103,104,106"))).containsExactlyInAnyOrder(103L, 106L);
    }

    @Test
    void treeMarksDisabledDepartments() {
        jdbc.update("update sys_dept set status = '1' where dept_id = 109");
        var guangzhou = admin.get("/system/user/deptTree").data().path(0).path("children").path(1);
        assertThat(guangzhou.path("children").valueStream().map(node -> node.path("label").asString() + "=" + node.path("disabled").asBoolean()).toList())
            .containsExactly("市场部门=false", "财务部门=true");
        assertThat(admin.get("/system/user/deptTree?deptName=nobody").data().size()).isZero();
    }
}
