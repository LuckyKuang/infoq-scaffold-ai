package cc.infoq.blackbox.support;

import cc.infoq.common.domain.model.LoginUser;
import cc.infoq.common.mybatis.helper.DataPermissionHelper;
import cc.infoq.common.security.auth.SecurityTokenAuthentication;
import cc.infoq.common.security.auth.SecurityTokenIssueRequest;
import cc.infoq.common.security.auth.SecurityTokenService;
import cc.infoq.system.domain.vo.SysUserVo;
import cc.infoq.system.mapper.SysUserMapper;
import cc.infoq.system.service.SysLoginService;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;

/** 准备业务账号：直接写基线表建立角色与菜单授权，再按真实登录用户装载流程签发令牌。 */
public final class Accounts {

    /** 发布脚本中的超级管理员。 */
    public static final long ADMIN = 1L;
    /** BCrypt("admin123")，仅供测试账号使用。 */
    public static final String PASSWORD = "admin123";
    public static final String PASSWORD_HASH = cn.hutool.crypto.digest.BCrypt.hashpw(PASSWORD, cn.hutool.crypto.digest.BCrypt.gensalt(4));

    private final ApplicationContext context;
    private final JdbcTemplate jdbc;

    public Accounts(ApplicationContext context) {
        this.context = context;
        this.jdbc = context.getBean(JdbcTemplate.class);
    }

    public long role(long roleId, String key, String dataScope, String... permissions) {
        jdbc.update("insert into sys_role(role_id, role_name, role_key, role_sort, data_scope, status, del_flag, create_dept, create_by, create_time)"
            + " values (?, ?, ?, 9, ?, '0', '0', 103, 1, now())", roleId, "角色" + roleId, key, dataScope);
        for (String permission : permissions) {
            grant(roleId, permission);
        }
        return roleId;
    }

    public void grant(long roleId, String permission) {
        List<Long> menus = jdbc.queryForList("select menu_id from sys_menu where perms = ?", Long.class, permission);
        if (menus.isEmpty()) {
            throw new AssertionError("permission is not declared in the released menu script: " + permission);
        }
        jdbc.update("insert into sys_role_menu(role_id, menu_id) values (?, ?)", roleId, menus.getFirst());
    }

    public void revoke(long roleId, String permission) {
        jdbc.update("delete from sys_role_menu where role_id = ? and menu_id in (select menu_id from sys_menu where perms = ?)", roleId, permission);
    }

    public long user(long userId, String name, Long deptId, Long... roleIds) {
        jdbc.update("insert into sys_user(user_id, dept_id, user_name, nick_name, user_type, email, phonenumber, sex, password, status, del_flag,"
                + " create_dept, create_by, create_time) values (?, ?, ?, ?, 'sys_user', ?, ?, '0', ?, '0', '0', ?, 1, now())",
            userId, deptId, name, "昵称" + name, name + "@example.com", "139" + String.format("%08d", userId), PASSWORD_HASH, deptId);
        for (Long roleId : roleIds) {
            jdbc.update("insert into sys_user_role(user_id, role_id) values (?, ?)", userId, roleId);
        }
        return userId;
    }

    /** 建一个只有指定权限的账号（全部数据权限），返回令牌。 */
    public String tokenWith(String... permissions) {
        return tokenScoped("1", 103L, permissions);
    }

    public String tokenScoped(String dataScope, Long deptId, String... permissions) {
        long id = 90_000L + jdbc.queryForObject("select count(*) from sys_user", Long.class);
        role(id, "role_" + id, dataScope, permissions);
        user(id, "user_" + id, deptId, id);
        return token(id);
    }

    public String admin() {
        return token(ADMIN);
    }

    public LoginUser loginUser(long userId) {
        SysUserVo user = DataPermissionHelper.ignore(() -> context.getBean(SysUserMapper.class).selectVoById(userId));
        return context.getBean(SysLoginService.class).buildLoginUser(user);
    }

    public String token(long userId) {
        return context.getBean(SecurityTokenService.class)
            .issue(new SecurityTokenIssueRequest(loginUser(userId), Api.PC_CLIENT, "pc", 3600L, -1L, null)).accessToken();
    }

    /** 让当前测试线程以指定用户身份直接调用 Service。 */
    public void actAs(long userId) {
        SecurityTokenAuthentication authentication = context.getBean(SecurityTokenService.class).authenticate(token(userId), Api.PC_CLIENT);
        var securityContext = SecurityContextHolder.createEmptyContext();
        securityContext.setAuthentication(new UsernamePasswordAuthenticationToken(authentication, null, List.of()));
        SecurityContextHolder.setContext(securityContext);
    }
}
