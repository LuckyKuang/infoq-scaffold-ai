package cc.infoq.system.domain.bo;

import cc.infoq.common.constant.RegexConstants;
import cc.infoq.common.constant.SystemConstants;
import cc.infoq.common.mybatis.core.domain.BaseEntity;
import cc.infoq.common.validate.AddGroup;
import cc.infoq.common.validate.ResetPwdGroup;
import cc.infoq.common.validate.StatusGroup;
import cc.infoq.common.xss.Xss;
import cc.infoq.system.domain.entity.SysUser;
import io.github.linpeilie.annotations.AutoMapper;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import jakarta.validation.groups.Default;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

/**
 * 用户信息业务对象 sys_user
 *
 * @author Pontus
 */

@Data
@NoArgsConstructor
@EqualsAndHashCode(callSuper = true)
@AutoMapper(target = SysUser.class, reverseConvertGenerate = false)
public class SysUserBo extends BaseEntity {

    /**
     * 用户ID
     */
    @NotNull(message = "用户ID不能为空", groups = { ResetPwdGroup.class, StatusGroup.class })
    private Long userId;

    /**
     * 部门ID
     */
    private Long deptId;

    /**
     * 用户账号
     */
    @Xss(message = "用户账号不能包含脚本字符")
    @NotBlank(message = "用户账号不能为空")
    @Size(min = 0, max = 30, message = "用户账号长度不能超过{max}个字符")
    private String userName;

    /**
     * 用户昵称
     */
    @Xss(message = "用户昵称不能包含脚本字符")
    @NotBlank(message = "用户昵称不能为空")
    @Size(min = 0, max = 30, message = "用户昵称长度不能超过{max}个字符")
    private String nickName;

    /**
     * 用户类型（sys_user系统用户）
     */
    @Size(max = 10, message = "用户类型长度不能超过{max}个字符")
    private String userType;

    /**
     * 用户邮箱
     */
    @Email(message = "邮箱格式不正确")
    @Size(min = 0, max = 50, message = "邮箱长度不能超过{max}个字符")
    private String email;

    /**
     * 手机号码
     */
    @Size(min = 0, max = 11, message = "手机号码长度不能超过{max}个字符")
    private String phonenumber;

    /**
     * 用户性别（0男 1女 2未知）
     */
    @Size(max = 1, message = "用户性别长度不能超过{max}个字符")
    private String sex;

    /**
     * 密码
     */
    @NotBlank(message = "密码不能为空", groups = { AddGroup.class, ResetPwdGroup.class })
    @Size(min = 8, max = 30, message = "{user.password.length.valid}", groups = { ResetPwdGroup.class })
    @Pattern(regexp = RegexConstants.PASSWORD, message = "{user.password.format.valid}", groups = { ResetPwdGroup.class })
    private String password;

    /**
     * 帐号状态（0正常 1停用）
     */
    @NotBlank(message = "状态不能为空", groups = { StatusGroup.class })
    @Pattern(regexp = "[01]?", message = "帐号状态不合法", groups = { Default.class, StatusGroup.class })
    private String status;

    /**
     * 备注
     */
    @Size(max = 500, message = "备注长度不能超过{max}个字符")
    private String remark;

    /**
     * 角色组
     */
    @Size(min = 1, message = "用户角色不能为空")
    private Long[] roleIds;

    /**
     * 岗位组
     */
    private Long[] postIds;

    /**
     * 数据权限 当前角色ID
     */
    private Long roleId;

    /**
     * 用户ID
     */
    private String userIds;

    /**
     * 排除不查询的用户(工作流用)
     */
    private String excludeUserIds;

    public SysUserBo(Long userId) {
        this.userId = userId;
    }

    public boolean isSuperAdmin() {
        return SystemConstants.SUPER_ADMIN_ID.equals(this.userId);
    }

}
