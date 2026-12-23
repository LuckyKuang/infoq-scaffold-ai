package cc.infoq.system.service.impl;

import cc.infoq.common.constant.CacheConstants;
import cc.infoq.common.constant.CacheNames;
import cc.infoq.common.constant.SystemConstants;
import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.mybatis.helper.DataPermissionHelper;
import cc.infoq.common.redis.utils.RedisUtils;
import cc.infoq.common.security.auth.SecurityTokenService;
import cc.infoq.system.domain.entity.SysUser;
import cc.infoq.system.mapper.SysUserMapper;
import cn.hutool.crypto.digest.BCrypt;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import lombok.AllArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Date;

@Slf4j
@Service
@AllArgsConstructor
public class AdminBootstrapService {

    private static final int PASSWORD_MIN_LENGTH = 8;
    private static final int PASSWORD_MAX_LENGTH = 30;
    private static final String USERNAME_PATTERN = "\\A[A-Za-z][A-Za-z0-9_-]{2,29}\\z";

    private final SysUserMapper sysUserMapper;
    private final CacheManager cacheManager;
    private final SecurityTokenService securityTokenService;

    @Transactional(rollbackFor = Exception.class)
    public int resetAdminCredentials(String userName, String password) {
        String normalizedUserName = validateUserName(userName);
        validatePassword(password);

        SysUser current = DataPermissionHelper.ignore(() -> sysUserMapper.selectOne(
            new LambdaQueryWrapper<SysUser>()
                .select(SysUser::getUserId, SysUser::getUserName)
                .eq(SysUser::getUserId, SystemConstants.SUPER_ADMIN_ID)));
        if (current == null) {
            throw new ServiceException("未找到 sys_user.user_id=1 管理员");
        }
        boolean conflict = DataPermissionHelper.ignore(() -> sysUserMapper.exists(
            new LambdaQueryWrapper<SysUser>()
                .eq(SysUser::getUserName, normalizedUserName)
                .ne(SysUser::getUserId, SystemConstants.SUPER_ADMIN_ID)));
        if (conflict) {
            throw new ServiceException("管理员用户名已被其他用户占用");
        }

        String passwordHash = BCrypt.hashpw(password);
        int rows = DataPermissionHelper.ignore(() -> sysUserMapper.update(null,
            new LambdaUpdateWrapper<SysUser>()
                .set(SysUser::getUserName, normalizedUserName)
                .set(SysUser::getPassword, passwordHash)
                .set(SysUser::getStatus, SystemConstants.NORMAL)
                .set(SysUser::getUpdateBy, -1L)
                .set(SysUser::getUpdateTime, new Date())
                .eq(SysUser::getUserId, SystemConstants.SUPER_ADMIN_ID)));
        if (rows != 1) {
            throw new ServiceException("管理员更新必须精确影响1行，实际为" + rows + "行");
        }

        evictUserName(SystemConstants.SUPER_ADMIN_ID);
        evictNickname(SystemConstants.SUPER_ADMIN_ID);
        RedisUtils.deleteObject(CacheConstants.PWD_ERR_CNT_KEY + current.getUserName());
        if (!normalizedUserName.equals(current.getUserName())) {
            RedisUtils.deleteObject(CacheConstants.PWD_ERR_CNT_KEY + normalizedUserName);
        }
        securityTokenService.revokeByUserId(SystemConstants.SUPER_ADMIN_ID);
        log.info("Admin bootstrap reset completed for user_id={}, rows={}", SystemConstants.SUPER_ADMIN_ID, rows);
        return rows;
    }

    private void evictUserName(Long userId) {
        Cache cache = cacheManager.getCache(CacheNames.SYS_USER_NAME);
        if (cache == null) {
            throw new ServiceException("管理员用户名缓存不可用");
        }
        cache.evict(userId);
    }

    private void evictNickname(Long userId) {
        Cache cache = cacheManager.getCache(CacheNames.SYS_NICKNAME);
        if (cache == null) {
            throw new ServiceException("管理员昵称缓存不可用");
        }
        cache.evict(userId);
    }

    private static String validateUserName(String userName) {
        if (userName == null || !userName.matches(USERNAME_PATTERN)) {
            throw new ServiceException("管理员用户名必须为3-30位字母开头的字母、数字、下划线或短横线");
        }
        return userName;
    }

    private static void validatePassword(String password) {
        if (password == null || password.length() < PASSWORD_MIN_LENGTH || password.length() > PASSWORD_MAX_LENGTH) {
            throw new ServiceException("管理员密码长度必须为" + PASSWORD_MIN_LENGTH + "-" + PASSWORD_MAX_LENGTH + "位");
        }
        if (password.chars().anyMatch(Character::isISOControl)) {
            throw new ServiceException("管理员密码不得包含控制字符");
        }
    }
}