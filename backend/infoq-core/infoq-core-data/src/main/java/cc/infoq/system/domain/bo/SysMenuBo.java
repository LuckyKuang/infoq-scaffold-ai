package cc.infoq.system.domain.bo;

import cc.infoq.common.constant.RegexConstants;
import cc.infoq.common.json.validate.JsonPattern;
import cc.infoq.common.json.validate.JsonType;
import cc.infoq.common.mybatis.core.domain.BaseEntity;
import cc.infoq.system.domain.entity.SysMenu;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.github.linpeilie.annotations.AutoMapper;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 菜单权限业务对象 sys_menu
 *
 * @author Pontus
 */

@Data
@EqualsAndHashCode(callSuper = true)
@AutoMapper(target = SysMenu.class, reverseConvertGenerate = false)
public class SysMenuBo extends BaseEntity {

    /**
     * 菜单ID
     */
    private Long menuId;

    /**
     * 父菜单ID
     */
    private Long parentId;

    /**
     * 菜单名称
     */
    @NotBlank(message = "菜单名称不能为空")
    @Size(min = 0, max = 50, message = "菜单名称长度不能超过{max}个字符")
    private String menuName;

    /**
     * 显示顺序
     */
    @NotNull(message = "显示顺序不能为空")
    private Integer orderNum;

    /**
     * 路由地址
     */
    @Size(min = 0, max = 200, message = "路由地址不能超过{max}个字符")
    private String path;

    /**
     * 组件路径
     */
    @Size(min = 0, max = 255, message = "组件路径不能超过{max}个字符")
    private String component;

    /**
     * 路由参数
     */
    @JsonPattern(type = JsonType.OBJECT, message = "路由参数必须符合JSON格式")
    @Size(max = 255, message = "路由参数长度不能超过{max}个字符")
    private String queryParam;

    /**
     * 是否为外链（0是 1否）
     */
    @Pattern(regexp = "[01]?", message = "是否为外链不合法")
    private String isFrame;

    /**
     * 是否缓存（0缓存 1不缓存）
     */
    @Pattern(regexp = "[01]?", message = "是否缓存不合法")
    private String isCache;

    /**
     * 菜单类型（M目录 C菜单 F按钮）
     */
    @NotBlank(message = "菜单类型不能为空")
    @Pattern(regexp = "[MCF]?", message = "菜单类型不合法")
    private String menuType;

    /**
     * 显示状态（0显示 1隐藏）
     */
    @Pattern(regexp = "[01]?", message = "显示状态不合法")
    private String visible;

    /**
     * 菜单状态（0正常 1停用）
     */
    @Pattern(regexp = "[01]?", message = "菜单状态不合法")
    private String status;

    /**
     * 权限标识
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    @Size(min = 0, max = 100, message = "权限标识长度不能超过{max}个字符")
    @Pattern(regexp = RegexConstants.PERMISSION_STRING, message = "权限标识必须符合 tool:build:list 格式")
    private String perms;

    /**
     * 菜单图标
     */
    @Size(max = 100, message = "菜单图标长度不能超过{max}个字符")
    private String icon;

    /**
     * 备注
     */
    @Size(max = 500, message = "备注长度不能超过{max}个字符")
    private String remark;

}
