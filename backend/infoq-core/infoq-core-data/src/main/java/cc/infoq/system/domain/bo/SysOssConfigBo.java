package cc.infoq.system.domain.bo;

import cc.infoq.common.mybatis.core.domain.BaseEntity;
import cc.infoq.common.validate.AddGroup;
import cc.infoq.common.validate.EditGroup;
import cc.infoq.common.validate.StatusGroup;
import cc.infoq.system.domain.entity.SysOssConfig;
import io.github.linpeilie.annotations.AutoMapper;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 对象存储配置业务对象 sys_oss_config
 *
 * @author Pontus
 */

@Data
@EqualsAndHashCode(callSuper = true)
@AutoMapper(target = SysOssConfig.class, reverseConvertGenerate = false)
public class SysOssConfigBo extends BaseEntity {

    /**
     * 主键
     */
    @NotNull(message = "主键不能为空", groups = {EditGroup.class, StatusGroup.class})
    private Long ossConfigId;

    /**
     * 配置key
     */
    @NotBlank(message = "配置key不能为空", groups = {AddGroup.class, EditGroup.class})
    @Size(min = 2, max = 20, message = "configKey长度必须介于{min}和{max} 之间", groups = { AddGroup.class, EditGroup.class })
    private String configKey;

    /**
     * accessKey
     */
    @NotBlank(message = "accessKey不能为空", groups = {AddGroup.class, EditGroup.class})
    @Size(min = 2, max = 100, message = "accessKey长度必须介于{min}和{max} 之间", groups = { AddGroup.class, EditGroup.class })
    private String accessKey;

    /**
     * 秘钥
     */
    @NotBlank(message = "secretKey不能为空", groups = {AddGroup.class, EditGroup.class})
    @Size(min = 2, max = 100, message = "secretKey长度必须介于{min}和{max} 之间", groups = { AddGroup.class, EditGroup.class })
    private String secretKey;

    /**
     * 桶名称
     */
    @NotBlank(message = "桶名称不能为空", groups = {AddGroup.class, EditGroup.class})
    @Size(min = 2, max = 100, message = "bucketName长度必须介于{min}和{max}之间", groups = { AddGroup.class, EditGroup.class })
    private String bucketName;

    /**
     * 前缀
     */
    @Size(max = 255, message = "前缀长度不能超过{max}个字符", groups = { AddGroup.class, EditGroup.class })
    private String prefix;

    /**
     * 访问站点
     */
    @NotBlank(message = "访问站点不能为空", groups = {AddGroup.class, EditGroup.class})
    @Size(min = 2, max = 100, message = "endpoint长度必须介于{min}和{max}之间", groups = { AddGroup.class, EditGroup.class })
    private String endpoint;

    /**
     * 自定义域名
     */
    @Size(max = 255, message = "自定义域名长度不能超过{max}个字符", groups = { AddGroup.class, EditGroup.class })
    private String domain;

    /**
     * 是否https（Y=是,N=否）
     */
    @Pattern(regexp = "[YN]?", message = "是否https不合法", groups = { AddGroup.class, EditGroup.class })
    private String isHttps;

    /**
     * 是否默认（0=是,1=否）
     */
    @NotBlank(message = "状态不能为空", groups = {StatusGroup.class})
    private String status;

    /**
     * 域
     */
    @Size(max = 255, message = "区域长度不能超过{max}个字符", groups = { AddGroup.class, EditGroup.class })
    private String region;

    /**
     * 扩展字段
     */
    @Size(max = 255, message = "扩展字段长度不能超过{max}个字符", groups = { AddGroup.class, EditGroup.class })
    private String ext1;

    /**
     * 备注
     */
    @Size(max = 500, message = "备注长度不能超过{max}个字符", groups = { AddGroup.class, EditGroup.class })
    private String remark;

    /**
     * 桶权限类型(0private 1public 2custom)
     */
    @NotBlank(message = "桶权限类型不能为空", groups = {AddGroup.class, EditGroup.class})
    @Pattern(regexp = "[012]?", message = "桶权限类型不合法", groups = { AddGroup.class, EditGroup.class })
    private String accessPolicy;

}
