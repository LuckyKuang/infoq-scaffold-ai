package cc.infoq.system.service.impl;

import cc.infoq.common.constant.CacheNames;
import cc.infoq.common.constant.SystemConstants;
import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.json.utils.JsonUtils;
import cc.infoq.common.mybatis.core.page.PageQuery;
import cc.infoq.common.mybatis.core.page.TableDataInfo;
import cc.infoq.common.oss.constant.OssConstant;
import cc.infoq.common.oss.properties.OssProperties;
import cc.infoq.common.redis.utils.CacheUtils;
import cc.infoq.common.redis.utils.RedisUtils;
import cc.infoq.common.utils.MapstructUtils;
import cc.infoq.common.utils.ObjectUtils;
import cc.infoq.common.utils.StringUtils;
import cc.infoq.system.domain.bo.SysOssConfigBo;
import cc.infoq.system.domain.entity.SysOssConfig;
import cc.infoq.system.domain.vo.SysOssConfigVo;
import cc.infoq.system.mapper.SysOssConfigMapper;
import cc.infoq.system.service.SysOssConfigService;
import cn.hutool.core.collection.CollUtil;
import cn.hutool.core.util.ObjectUtil;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import lombok.AllArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.List;

/**
 * 对象存储配置Service业务层处理
 *
 * @author Pontus
 */
@Slf4j
@AllArgsConstructor
@Service
public class SysOssConfigServiceImpl implements SysOssConfigService {

    private final SysOssConfigMapper sysOssConfigMapper;

    /**
     * 项目启动时，初始化参数到缓存，加载配置类
     */
    @Override
    public void init() {
        List<SysOssConfig> list = sysOssConfigMapper.selectList();
        // 加载OSS初始化配置
        for (SysOssConfig config : list) {
            String configKey = config.getConfigKey();
            if ("0".equals(config.getStatus())) {
                RedisUtils.setCacheObject(OssConstant.DEFAULT_CONFIG_KEY, configKey);
            }
            putConfigCache(config);
        }
    }

    @Override
    public SysOssConfigVo queryById(Long ossConfigId) {
        return sysOssConfigMapper.selectVoById(ossConfigId);
    }

    @Override
    public TableDataInfo<SysOssConfigVo> queryPageList(SysOssConfigBo bo, PageQuery pageQuery) {
        LambdaQueryWrapper<SysOssConfig> lqw = buildQueryWrapper(bo);
        Page<SysOssConfigVo> result = sysOssConfigMapper.selectVoPage(pageQuery.build(), lqw);
        return TableDataInfo.build(result);
    }


    private LambdaQueryWrapper<SysOssConfig> buildQueryWrapper(SysOssConfigBo bo) {
        LambdaQueryWrapper<SysOssConfig> lqw = Wrappers.lambdaQuery();
        lqw.eq(StringUtils.isNotBlank(bo.getConfigKey()), SysOssConfig::getConfigKey, bo.getConfigKey());
        lqw.like(StringUtils.isNotBlank(bo.getBucketName()), SysOssConfig::getBucketName, bo.getBucketName());
        lqw.eq(StringUtils.isNotBlank(bo.getStatus()), SysOssConfig::getStatus, bo.getStatus());
        lqw.orderByAsc(SysOssConfig::getOssConfigId);
        return lqw;
    }

    @Override
    public Boolean insertByBo(SysOssConfigBo bo) {
        SysOssConfig config = MapstructUtils.convert(bo, SysOssConfig.class);
        validEntityBeforeSave(config);
        // 默认配置只能通过 updateOssConfigStatus 切换，避免同时存在多个默认配置
        config.setStatus(SystemConstants.DISABLE);
        boolean flag = sysOssConfigMapper.insert(config) > 0;
        if (flag) {
            // 从数据库查询完整的数据做缓存
            config = sysOssConfigMapper.selectById(config.getOssConfigId());
            putConfigCache(config);
        }
        return flag;
    }

    @Override
    public Boolean updateByBo(SysOssConfigBo bo) {
        SysOssConfig config = MapstructUtils.convert(bo, SysOssConfig.class);
        validEntityBeforeSave(config);
        SysOssConfig existing = sysOssConfigMapper.selectById(config.getOssConfigId());
        if (ObjectUtil.isNull(existing)) {
            throw new ServiceException("OSS配置不存在");
        }
        // 默认配置只能通过 updateOssConfigStatus 切换，编辑时保持原状态
        config.setStatus(existing.getStatus());
        LambdaUpdateWrapper<SysOssConfig> luw = new LambdaUpdateWrapper<>();
        luw.set(ObjectUtil.isNull(config.getPrefix()), SysOssConfig::getPrefix, "");
        luw.set(ObjectUtil.isNull(config.getRegion()), SysOssConfig::getRegion, "");
        luw.set(ObjectUtil.isNull(config.getExt1()), SysOssConfig::getExt1, "");
        luw.set(ObjectUtil.isNull(config.getRemark()), SysOssConfig::getRemark, "");
        luw.eq(SysOssConfig::getOssConfigId, config.getOssConfigId());
        boolean flag = sysOssConfigMapper.update(config, luw) > 0;
        if (flag) {
            if (!StringUtils.equals(existing.getConfigKey(), config.getConfigKey())) {
                CacheUtils.evict(CacheNames.SYS_OSS_CONFIG, existing.getConfigKey());
                if (SystemConstants.NORMAL.equals(existing.getStatus())) {
                    RedisUtils.setCacheObject(OssConstant.DEFAULT_CONFIG_KEY, config.getConfigKey());
                }
            }
            // 从数据库查询完整的数据做缓存
            config = sysOssConfigMapper.selectById(config.getOssConfigId());
            putConfigCache(config);
        }
        return flag;
    }

    /**
     * 保存前的数据校验
     */
    private void validEntityBeforeSave(SysOssConfig entity) {
        if (StringUtils.isNotEmpty(entity.getConfigKey())
            && !checkConfigKeyUnique(entity)) {
            throw new ServiceException("操作配置'{}'失败, 配置key已存在!", entity.getConfigKey());
        }
    }

    @Override
    public Boolean deleteWithValidByIds(Collection<Long> ids, Boolean isValid) {
        if (isValid) {
            if (CollUtil.containsAny(ids, OssConstant.SYSTEM_DATA_IDS)) {
                throw new ServiceException("系统内置, 不可删除!");
            }
        }
        List<SysOssConfig> list = sysOssConfigMapper.selectByIds(ids);
        if (list.stream().anyMatch(config -> SystemConstants.NORMAL.equals(config.getStatus()))) {
            throw new ServiceException("默认OSS配置不可删除，请先启用其他配置");
        }
        boolean flag = sysOssConfigMapper.deleteByIds(ids) > 0;
        if (flag) {
            list.forEach(sysOssConfig ->
                CacheUtils.evict(CacheNames.SYS_OSS_CONFIG, sysOssConfig.getConfigKey()));
        }
        return flag;
    }

    /**
     * 判断configKey是否唯一
     */
    private boolean checkConfigKeyUnique(SysOssConfig sysOssConfig) {
        long ossConfigId = ObjectUtils.notNull(sysOssConfig.getOssConfigId(), -1L);
        SysOssConfig info = sysOssConfigMapper.selectOne(new LambdaQueryWrapper<SysOssConfig>()
            .select(SysOssConfig::getOssConfigId, SysOssConfig::getConfigKey)
            .eq(SysOssConfig::getConfigKey, sysOssConfig.getConfigKey()));
        if (ObjectUtil.isNotNull(info) && info.getOssConfigId() != ossConfigId) {
            return false;
        }
        return true;
    }

    /**
     * 启用禁用状态
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public int updateOssConfigStatus(SysOssConfigBo bo) {
        // 该接口语义是“切换默认配置”；停用默认配置会留下没有启用项而 Redis 仍指向它的不一致状态
        if (!SystemConstants.NORMAL.equals(bo.getStatus())) {
            throw new ServiceException("不能直接停用默认OSS配置，请启用其他配置以切换默认");
        }
        SysOssConfig sysOssConfig = sysOssConfigMapper.selectById(bo.getOssConfigId());
        if (ObjectUtil.isNull(sysOssConfig)) {
            throw new ServiceException("OSS配置不存在");
        }
        int row = sysOssConfigMapper.update(null, new LambdaUpdateWrapper<SysOssConfig>()
            .set(SysOssConfig::getStatus, SystemConstants.DISABLE)
            .ne(SysOssConfig::getOssConfigId, sysOssConfig.getOssConfigId()));
        row += sysOssConfigMapper.update(null, new LambdaUpdateWrapper<SysOssConfig>()
            .set(SysOssConfig::getStatus, SystemConstants.NORMAL)
            .eq(SysOssConfig::getOssConfigId, sysOssConfig.getOssConfigId()));
        if (row > 0) {
            RedisUtils.setCacheObject(OssConstant.DEFAULT_CONFIG_KEY, sysOssConfig.getConfigKey());
        }
        return row;
    }

    private static void putConfigCache(SysOssConfig config) {
        CacheUtils.put(CacheNames.SYS_OSS_CONFIG, config.getConfigKey(), JsonUtils.toJsonString(toOssProperties(config)));
    }

    private static OssProperties toOssProperties(SysOssConfig config) {
        OssProperties properties = new OssProperties();
        properties.setEndpoint(config.getEndpoint());
        properties.setDomain(config.getDomain());
        properties.setPrefix(config.getPrefix());
        properties.setAccessKey(config.getAccessKey());
        properties.setSecretKey(config.getSecretKey());
        properties.setBucketName(config.getBucketName());
        properties.setRegion(config.getRegion());
        properties.setIsHttps(config.getIsHttps());
        properties.setAccessPolicy(config.getAccessPolicy());
        return properties;
    }

}
