package cc.infoq.system.service.impl;

import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.security.auth.LoginUserContext;
import cc.infoq.common.security.auth.SecurityTokenService;
import cc.infoq.common.utils.MapstructUtils;
import cc.infoq.common.utils.SpringUtils;
import cc.infoq.system.TableInfoTestInitializer;
import cc.infoq.system.domain.bo.SysRoleBo;
import cc.infoq.system.domain.entity.SysRole;
import cc.infoq.system.domain.entity.SysUser;
import cc.infoq.system.mapper.SysMessageMapper;
import cc.infoq.system.mapper.SysMessageRecipientMapper;
import cc.infoq.system.mapper.SysRoleDeptMapper;
import cc.infoq.system.mapper.SysRoleMapper;
import cc.infoq.system.mapper.SysRoleMenuMapper;
import cc.infoq.system.mapper.SysUserMapper;
import cc.infoq.system.mapper.SysUserRoleMapper;
import io.github.linpeilie.Converter;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.support.GenericApplicationContext;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** 批量写关系表返回失败时的处理：真实数据库下无法触发该返回值，因此只在这里替换 Mapper。 */
@Tag("dev")
class RelationWriteFailureTest {

    private final SysRoleMapper roles = mock(SysRoleMapper.class);
    private final SysRoleMenuMapper roleMenus = mock(SysRoleMenuMapper.class);
    private final SysUserRoleMapper userRoles = mock(SysUserRoleMapper.class);
    private final SecurityTokenService tokens = mock(SecurityTokenService.class);
    private final SysRoleServiceImpl service = new SysRoleServiceImpl(roles, roleMenus, userRoles, mock(SysRoleDeptMapper.class), tokens);

    @BeforeAll
    static void tables() {
        TableInfoTestInitializer.initSystemTableInfo();
        // MapstructUtils 在类初始化时取转换器，必须由本类自己准备，不能依赖其他测试先启动过容器
        GenericApplicationContext context = new GenericApplicationContext();
        context.registerBean(Converter.class, () -> mock(Converter.class));
        context.refresh();
        new SpringUtils().setApplicationContext(context);
    }

    @Test
    @DisplayName("role menus: should report failure when grants were not stored")
    void roleMenusThatWereNotStoredAreReported() {
        SysRoleBo bo = new SysRoleBo();
        bo.setRoleId(6L);
        bo.setStatus("0");
        bo.setMenuIds(new Long[]{100L});
        when(roles.updateById(any(SysRole.class))).thenReturn(1);
        when(roleMenus.insertBatch(any())).thenReturn(false);
        try (var conversion = mockStatic(MapstructUtils.class)) {
            conversion.when(() -> MapstructUtils.convert(bo, SysRole.class)).thenReturn(new SysRole());
            assertEquals(0, service.updateRole(bo));
        }
    }

    @Test
    @DisplayName("role users: should keep sessions when the assignment was not stored")
    void sessionsSurviveWhenRoleUsersWereNotStored() {
        when(userRoles.insertBatch(any())).thenReturn(false);
        try (var context = mockStatic(LoginUserContext.class)) {
            context.when(LoginUserContext::getUserId).thenReturn(1L);
            assertEquals(0, service.insertAuthUsers(6L, new Long[]{20L}));
        }
        verifyNoInteractions(tokens);
    }

    @Test
    @DisplayName("message recipients: should fail without announcing a message nobody received")
    void messagesWithoutRecipientsAreNotAnnounced() {
        SysUserMapper users = mock(SysUserMapper.class);
        SysMessageRecipientMapper recipients = mock(SysMessageRecipientMapper.class);
        ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
        SysUser user = new SysUser();
        user.setUserId(20L);
        when(users.selectList(any())).thenReturn(List.of(user));
        when(recipients.insertBatch(any())).thenReturn(false);
        var messages = new SysMessageServiceImpl(mock(SysMessageMapper.class), recipients, users, events);
        assertEquals("消息接收人创建失败", assertThrows(ServiceException.class,
            () -> messages.publishSystemNotice("标题", "内容", "1", "notice:1")).getMessage());
        verifyNoInteractions(events);
    }
}
