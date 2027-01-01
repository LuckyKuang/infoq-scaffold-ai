package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 岗位维护：部门归属、编码唯一、已分配保护与数据范围。 */
class PostManagementTest extends BlackboxCase {

    private final Map<String, Object> draft = Map.of("deptId", 104, "postCode", "seller", "postName", "销售", "postSort", 7, "status", "0", "postCategory", "biz");

    private List<String> codes(Api.Reply reply) {
        ok(reply);
        return texts(reply.rows(), "postCode");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "?deptId=103                     | cto,pm",
        "?belongDeptId=101&postCode=c    | cto,director,ceo",
        "?belongDeptId=102               | ''",
        "?postCode=HR                    | hr",
        "?postName=%E8%91%A3%E4%BA%8B    | ceo,director",
        "?status=1                       | user",
        "?postCategory=manage            | pm",
        "?params%5BbeginTime%5D=2020-01-01 00:00:00&params%5BendTime%5D=2020-01-02 00:00:00 | hr"
    })
    void listFilters(String query, String expected) {
        jdbc.update("update sys_post set status = '1' where post_id = 4");
        jdbc.update("update sys_post set post_category = 'management' where post_id = 2");
        jdbc.update("update sys_post set create_time = '2020-01-01 12:00:00' where post_id = 3");
        assertThat(codes(admin.get("/system/post/list" + query))).containsExactlyInAnyOrder(expected.isEmpty() ? new String[0] : expected.split(","));
    }

    @Test
    void listIsOrderedByPostSort() {
        jdbc.update("update sys_post set post_sort = post_id where post_id > 0");
        assertThat(codes(admin.get("/system/post/list"))).containsExactly("ceo", "pm", "hr", "user", "director", "cto");
    }

    @Test
    void dataScopeLimitsVisiblePosts() {
        Api scoped = anonymous.bearer(accounts.tokenScoped("3", 103L, "system:post:list", "system:post:query"));
        assertThat(codes(scoped.get("/system/post/list"))).containsExactly("cto", "pm");
        ok(scoped.get("/system/post/2"));
        assertThat(scoped.get("/system/post/1").data().isNull()).isTrue();
    }

    @Test
    void createAndEditEnforceUniqueness() {
        ok(admin.post("/system/post", draft));
        assertThat(row("select * from sys_post where post_code = 'seller'")).containsEntry("post_name", "销售").containsEntry("dept_id", 104L)
            .containsEntry("post_sort", 7).containsEntry("post_category", "biz");
        rejected(admin.post("/system/post", with(draft, "postCode", "seller2")), "岗位名称已存在");
        rejected(admin.post("/system/post", with(draft, "postName", "销售2")), "岗位编码已存在");
        ok(admin.post("/system/post", with(draft, "deptId", 108, "postCode", "seller3")));
        Map<String, Object> pm = Map.of("postId", 2, "deptId", 103, "postCode", "pm", "postName", "产品经理", "postSort", 2, "status", "0");
        ok(admin.put("/system/post", with(pm, "postName", "产品负责人")));
        assertThat(value("select post_name from sys_post where post_id = 2", String.class)).isEqualTo("产品负责人");
        rejected(admin.put("/system/post", with(pm, "postName", "技术总监")), "岗位名称已存在");
        rejected(admin.put("/system/post", with(pm, "postCode", "cto")), "岗位编码已存在");
    }

    @Test
    void validatesFieldBoundaries() {
        rejected(admin.post("/system/post", with(draft, "postCode", "")), "岗位编码不能为空");
        rejected(admin.post("/system/post", with(draft, "postName", "")), "岗位名称不能为空");
        rejected(admin.post("/system/post", with(draft, "postCode", "c".repeat(65))), "岗位编码长度不能超过64个字符");
        rejected(admin.post("/system/post", with(draft, "postName", "岗".repeat(51))), "岗位名称长度不能超过50个字符");
        rejected(admin.post("/system/post", with(draft, "postCategory", "c".repeat(101))), "类别编码长度不能超过100个字符");
        rejected(admin.post("/system/post", Map.of("postCode", "a", "postName", "b", "postSort", 1)), "部门id不能为空");
        ok(admin.post("/system/post", with(draft, "postCode", "c".repeat(64), "postName", "岗".repeat(50), "postCategory", "c".repeat(100))));
    }

    @Test
    void assignedPostsCannotBeDisabledOrDeleted() {
        rejected(admin.put("/system/post", Map.of("postId", 1, "deptId", 110, "postCode", "ceo", "postName", "董事长", "postSort", 1, "status", "1")),
            "存在已分配用户，不能禁用");
        ok(admin.put("/system/post", Map.of("postId", 3, "deptId", 111, "postCode", "hr", "postName", "人力资源", "postSort", 3, "status", "1")));
        rejected(admin.delete("/system/post/2,1"), "董事长已分配，不能删除");
        assertThat(count("select count(*) from sys_post")).isEqualTo(6);
        ok(admin.delete("/system/post/2,3"));
        assertThat(count("select count(*) from sys_post where post_id in (2, 3)")).isZero();
        assertThat(admin.delete("/system/post/999999").code()).isEqualTo(500);
    }

    @Test
    void optionSelectSupportsDepartmentAndExplicitIds() {
        jdbc.update("update sys_post set status = '1' where post_id = 4");
        assertThat(texts(admin.get("/system/post/optionselect?deptId=103").data(), "postCode")).containsExactly("cto", "pm");
        assertThat(texts(admin.get("/system/post/optionselect?postIds=1,2,4").data(), "postCode")).containsExactlyInAnyOrder("ceo", "pm");
        assertThat(admin.get("/system/post/optionselect").data().size()).isZero();
    }

    @Test
    void departmentTreeAndExportAreAvailable() {
        assertThat(texts(admin.get("/system/post/deptTree").data(), "label")).containsExactly("吊炸天有限公司");
        assertThat(excel(admin.send("POST", "/system/post/export?deptId=103", null, null)).stream().map(row -> row.get("岗位编码"))).containsExactly("cto", "pm");
    }
}
