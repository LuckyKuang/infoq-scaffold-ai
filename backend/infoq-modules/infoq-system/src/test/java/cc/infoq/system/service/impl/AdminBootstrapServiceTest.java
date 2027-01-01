package cc.infoq.system.service.impl;

import cc.infoq.common.constant.CacheConstants;
import cc.infoq.common.constant.CacheNames;
import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.mybatis.helper.DataPermissionHelper;
import cc.infoq.common.redis.utils.RedisUtils;
import cc.infoq.common.security.auth.SecurityTokenService;
import cc.infoq.common.utils.SpringUtils;
import cc.infoq.system.TableInfoTestInitializer;
import cc.infoq.system.domain.entity.SysUser;
import cc.infoq.system.mapper.SysUserMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.redisson.api.RedissonClient;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.context.support.GenericApplicationContext;

import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@Tag("dev")
class AdminBootstrapServiceTest {

    @BeforeEach
    void initTestContext() {
        TableInfoTestInitializer.initSystemTableInfo();
        GenericApplicationContext context = new GenericApplicationContext();
        context.registerBean(RedissonClient.class, () -> org.mockito.Mockito.mock(RedissonClient.class));
        context.refresh();
        new SpringUtils().setApplicationContext(context);
    }

    @Mock
    private SysUserMapper sysUserMapper;
    @Mock
    private CacheManager cacheManager;
    @Mock
    private Cache userNameCache;
    @Mock
    private Cache nicknameCache;
    @Mock
    private SecurityTokenService securityTokenService;

    @Test
    void resetShouldUpdateOnlySuperAdminAndInvalidateOldCredentials() {
        SysUser current = new SysUser(1L);
        current.setUserName("admin");
        when(sysUserMapper.selectOne(any())).thenReturn(current);
        when(sysUserMapper.exists(any())).thenReturn(false);
        when(sysUserMapper.update(any(), any())).thenReturn(1);
        when(cacheManager.getCache(CacheNames.SYS_USER_NAME)).thenReturn(userNameCache);
        when(cacheManager.getCache(CacheNames.SYS_NICKNAME)).thenReturn(nicknameCache);
        AdminBootstrapService service = new AdminBootstrapService(sysUserMapper, cacheManager, securityTokenService);

        int rows;
        try (MockedStatic<DataPermissionHelper> dataPermission = mockStatic(DataPermissionHelper.class);
             MockedStatic<RedisUtils> redis = mockStatic(RedisUtils.class)) {
            dataPermission.when(() -> DataPermissionHelper.ignore(any(Supplier.class)))
                .thenAnswer(invocation -> ((Supplier<?>) invocation.getArgument(0)).get());
            rows = service.resetAdminCredentials("admin_new", "Aa1@strong-pass");
            redis.verify(() -> RedisUtils.deleteObject(CacheConstants.PWD_ERR_CNT_KEY + "admin"));
            redis.verify(() -> RedisUtils.deleteObject(CacheConstants.PWD_ERR_CNT_KEY + "admin_new"));
        }

        assertEquals(1, rows);
        verify(userNameCache).evict(1L);
        verify(nicknameCache).evict(1L);
        verify(securityTokenService).revokeByUserId(1L);
    }

    @Test
    void resetShouldRejectUsernameConflictBeforeUpdate() {
        SysUser current = new SysUser(1L);
        current.setUserName("admin");
        when(sysUserMapper.selectOne(any())).thenReturn(current);
        when(sysUserMapper.exists(any())).thenReturn(true);
        AdminBootstrapService service = new AdminBootstrapService(sysUserMapper, cacheManager, securityTokenService);

        try (MockedStatic<DataPermissionHelper> dataPermission = mockStatic(DataPermissionHelper.class)) {
            dataPermission.when(() -> DataPermissionHelper.ignore(any(Supplier.class)))
                .thenAnswer(invocation -> ((Supplier<?>) invocation.getArgument(0)).get());
            assertThrows(ServiceException.class, () -> service.resetAdminCredentials("admin_new", "Aa1@strong-pass"));
        }

        verify(sysUserMapper, never()).update(any(), any());
        verifyNoInteractions(cacheManager, securityTokenService);
    }

    @Test
    void resetShouldFailWhenUpdateDoesNotAffectExactlyOneRow() {
        SysUser current = new SysUser(1L);
        current.setUserName("admin");
        when(sysUserMapper.selectOne(any())).thenReturn(current);
        when(sysUserMapper.exists(any())).thenReturn(false);
        when(sysUserMapper.update(any(), any())).thenReturn(0);
        AdminBootstrapService service = new AdminBootstrapService(sysUserMapper, cacheManager, securityTokenService);

        try (MockedStatic<DataPermissionHelper> dataPermission = mockStatic(DataPermissionHelper.class)) {
            dataPermission.when(() -> DataPermissionHelper.ignore(any(Supplier.class)))
                .thenAnswer(invocation -> ((Supplier<?>) invocation.getArgument(0)).get());
            assertThrows(ServiceException.class, () -> service.resetAdminCredentials("admin_new", "Aa1@strong-pass"));
        }

        verifyNoInteractions(cacheManager, securityTokenService);
    }

    @Test
    void resetShouldPropagateSessionRevocationFailure() {
        SysUser current = new SysUser(1L);
        current.setUserName("admin");
        when(sysUserMapper.selectOne(any())).thenReturn(current);
        when(sysUserMapper.exists(any())).thenReturn(false);
        when(sysUserMapper.update(any(), any())).thenReturn(1);
        when(cacheManager.getCache(CacheNames.SYS_USER_NAME)).thenReturn(userNameCache);
        when(cacheManager.getCache(CacheNames.SYS_NICKNAME)).thenReturn(nicknameCache);
        when(securityTokenService.revokeByUserId(1L)).thenThrow(new IllegalStateException("revoke failed"));
        AdminBootstrapService service = new AdminBootstrapService(sysUserMapper, cacheManager, securityTokenService);

        try (MockedStatic<DataPermissionHelper> dataPermission = mockStatic(DataPermissionHelper.class);
             MockedStatic<RedisUtils> ignored = mockStatic(RedisUtils.class)) {
            dataPermission.when(() -> DataPermissionHelper.ignore(any(Supplier.class)))
                .thenAnswer(invocation -> ((Supplier<?>) invocation.getArgument(0)).get());
            assertThrows(IllegalStateException.class, () -> service.resetAdminCredentials("admin_new", "Aa1@strong-pass"));
        }
    }

    @Test
    void resetShouldFailWhenStaleNamesCannotBeEvicted() {
        SysUser current = new SysUser(1L);
        current.setUserName("admin");
        when(sysUserMapper.selectOne(any())).thenReturn(current);
        when(sysUserMapper.exists(any())).thenReturn(false);
        when(sysUserMapper.update(any(), any())).thenReturn(1);
        AdminBootstrapService service = new AdminBootstrapService(sysUserMapper, cacheManager, securityTokenService);

        try (MockedStatic<DataPermissionHelper> dataPermission = mockStatic(DataPermissionHelper.class);
             MockedStatic<RedisUtils> redis = mockStatic(RedisUtils.class)) {
            dataPermission.when(() -> DataPermissionHelper.ignore(any(Supplier.class)))
                .thenAnswer(invocation -> ((Supplier<?>) invocation.getArgument(0)).get());
            assertEquals("管理员用户名缓存不可用", assertThrows(ServiceException.class,
                () -> service.resetAdminCredentials("admin_new", "Aa1@strong-pass")).getMessage());
            when(cacheManager.getCache(CacheNames.SYS_USER_NAME)).thenReturn(userNameCache);
            assertEquals("管理员昵称缓存不可用", assertThrows(ServiceException.class,
                () -> service.resetAdminCredentials("admin_new", "Aa1@strong-pass")).getMessage());
        }
    }
}
