package cc.infoq.common.security.auth;

import cc.infoq.common.domain.model.LoginUser;
import cc.infoq.common.enums.UserType;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.security.authentication.AuthenticationCredentialsNotFoundException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 当前登录用户与权限判断规则：未登录、身份不完整时明确失败，授权只取决于令牌会话里的权限和角色。 */
@Tag("dev")
class CurrentUserRulesTest {

    private final CurrentUserService current = new CurrentUserService();
    private final SecurityAuthorizationService authorization = new SecurityAuthorizationService(current);

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
        LoginUserContext.setCurrentUserService(null);
    }

    private static LoginUser user(long id, Set<String> permissions, Set<String> roles) {
        LoginUser user = new LoginUser();
        user.setUserId(id);
        user.setUserType("sys_user");
        user.setUsername("alice");
        user.setDeptId(103L);
        user.setDeptName("研发");
        user.setDeptCategory("RD");
        user.setMenuPermission(permissions);
        user.setRolePermission(roles);
        return user;
    }

    private static void signIn(LoginUser user) {
        SecurityTokenSession session = new SecurityTokenSession();
        session.setLoginUser(user);
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
            new SecurityTokenAuthentication("token", "digest", null, session), null, List.of()));
    }

    @Test
    @DisplayName("current user: should expose every identity field of the token session")
    void identityComesFromTheTokenSession() {
        LoginUser alice = user(20L, Set.of(), Set.of());
        signIn(alice);
        LoginUserContext.setCurrentUserService(current);

        assertSame(alice, LoginUserContext.getLoginUser());
        assertEquals(20L, LoginUserContext.getUserId());
        assertEquals("20", LoginUserContext.getUserIdStr());
        assertEquals("alice", LoginUserContext.getUsername());
        assertEquals(103L, LoginUserContext.getDeptId());
        assertEquals("研发", LoginUserContext.getDeptName());
        assertEquals("RD", LoginUserContext.getDeptCategory());
        assertEquals(UserType.SYS_USER, LoginUserContext.getUserType());
        assertTrue(LoginUserContext.isLogin());
        assertFalse(LoginUserContext.isSuperAdmin());
        assertTrue(LoginUserContext.isSuperAdmin(1L));
        assertFalse(LoginUserContext.isSuperAdmin(null));
        alice.setUserId(null);
        assertNull(LoginUserContext.getUserIdStr());
        signIn(user(1L, Set.of(), Set.of()));
        assertTrue(LoginUserContext.isSuperAdmin());
    }

    @Test
    @DisplayName("current user: should fail explicitly for anonymous, foreign or incomplete authentications")
    void incompleteAuthenticationsAreRejected() {
        assertFalse(current.isLogin());
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("alice", "secret"));
        assertEquals("Spring Security authentication is missing", assertThrows(SecurityAuthenticationException.class, current::getAuthentication).getMessage());
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("alice", null, List.of()));
        assertEquals("Spring Security principal is not a security token session", assertThrows(SecurityAuthenticationException.class, current::getAuthentication).getMessage());
        assertFalse(current.isLogin());
        signIn(null);
        assertTrue(current.isLogin());
        assertEquals("LoginUser is missing from token session", assertThrows(SecurityAuthenticationException.class, current::getLoginUser).getMessage());
        for (org.junit.jupiter.api.function.Executable check : List.<org.junit.jupiter.api.function.Executable>of(
            () -> authorization.hasPermission("a"), () -> authorization.hasAllPermissions("a"), () -> authorization.hasRole("a"), () -> authorization.hasAllRoles("a"))) {
            assertThrows(AuthenticationCredentialsNotFoundException.class, check);
        }
    }

    @ParameterizedTest
    @CsvSource(nullValues = "-", value = {
        // 已授权         要求            任一    全部
        "a|b|c,          a|b,            true,  true",
        "a,              a|b,            true,  false",
        "a,              b,              false, false",
        "a,              A,              false, false",
        "a,              a|' ',          true,  true",
        "a,              ' ',            false, false",
        "a,              -,              false, false",
        "'',             a,              false, false",
        "-,              a,              false, false"
    })
    @DisplayName("authorization: any/all should compare exactly and deny when nothing is granted or required")
    void grantsAreMatchedExactly(String granted, String required, boolean any, boolean all) {
        Set<String> grants = granted == null ? null : granted.isEmpty() ? Set.of() : Set.of(granted.split("\\|"));
        String[] needs = required == null ? null : required.replace("'", "").split("\\|");

        signIn(user(20L, grants, Set.of("unrelated")));
        assertEquals(any, authorization.hasAnyPermission(needs));
        assertEquals(all, authorization.hasAllPermissions(needs));

        signIn(user(20L, Set.of("unrelated"), grants));
        assertEquals(any, authorization.hasAnyRole(needs));
        assertEquals(all, authorization.hasAllRoles(needs));
    }

    @Test
    @DisplayName("authorization: wildcards and the super administrator are granted everything except empty requirements")
    void wildcardAndSuperAdministrator() {
        signIn(user(20L, Set.of("*:*:*"), Set.of("*:*:*")));
        assertTrue(authorization.hasAnyPermission("x"));
        assertTrue(authorization.hasAllPermissions("x", "y"));
        assertFalse(authorization.hasRole("admin"), "通配符只适用于菜单权限");
        assertFalse(authorization.hasAllPermissions());

        signIn(user(1L, null, null));
        assertTrue(authorization.hasAnyPermission("x"));
        assertTrue(authorization.hasAllPermissions("x", "y"));
        assertTrue(authorization.hasAnyRole("x"));
        assertTrue(authorization.hasAllRoles("x", "y"));
        assertFalse(authorization.hasAnyPermission());
        assertFalse(authorization.hasAllRoles());
    }

    @Test
    @DisplayName("current user: should fail explicitly before the application is ready")
    void missingServiceIsReported() {
        try (var context = new org.springframework.context.support.GenericApplicationContext()) {
            context.refresh();
            new cc.infoq.common.utils.SpringUtils().setApplicationContext(context);
            assertEquals("CurrentUserService bean is not available", assertThrows(SecurityAuthenticationException.class, LoginUserContext::getUserId).getMessage());
        }
    }
}
