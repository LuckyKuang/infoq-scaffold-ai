package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.common.constant.CacheConstants;
import cc.infoq.common.redis.utils.RedisUtils;
import cc.infoq.common.service.UserService;
import cc.infoq.system.service.impl.AdminBootstrapService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** 部署时重置超级管理员账号：新凭据立即可用，旧凭据、旧会话、锁定状态和名称缓存全部失效。 */
class AdminBootstrapTest extends BlackboxCase {

    @Autowired
    private AdminBootstrapService bootstrap;
    @Autowired
    private UserService users;

    @Test
    void newCredentialsReplaceEverythingOld() {
        jdbc.update("update sys_user set status = '1', update_by = 1, update_time = '2020-01-01 00:00:00' where user_id = 1");
        RedisUtils.setCacheObject(CacheConstants.PWD_ERR_CNT_KEY + "admin", 5);
        RedisUtils.setCacheObject(CacheConstants.PWD_ERR_CNT_KEY + "root-1", 5);
        assertThat(users.selectUserNameById(1L)).isEqualTo("admin");
        assertThat(bootstrap.resetAdminCredentials("root-1", "Str0ng!Passw0rd")).isEqualTo(1);
        assertThat(row("select update_by, update_time from sys_user where user_id = 1")).containsEntry("update_by", -1L)
            .hasEntrySatisfying("update_time", time -> assertThat(String.valueOf(time)).doesNotStartWith("2020"));
        assertThat(admin.get("/system/user/getInfo").status()).isEqualTo(401);
        assertThat(users.selectUserNameById(1L)).isEqualTo("root-1");
        rejected(login(password("admin", "admin123")), "不存在");
        Api root = loggedIn(login(password("root-1", "Str0ng!Passw0rd")));
        assertThat(root.get("/system/user/getInfo").data().path("permissions").path(0).asString()).isEqualTo("*:*:*");
    }

    @Test
    void keepingTheNameOnlyChangesThePassword() {
        assertThat(bootstrap.resetAdminCredentials("admin", "Str0ng!Passw0rd")).isEqualTo(1);
        ok(login(password("admin", "Str0ng!Passw0rd")));
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "ab", "1admin", "admin name", "管理员", "a234567890123456789012345678901"})
    void invalidNamesAreRejected(String name) {
        assertThatThrownBy(() -> bootstrap.resetAdminCredentials(name, "Str0ng!Passw0rd")).hasMessageContaining("3-30位");
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "1234567", "1234567890123456789012345678901"})
    void passwordLengthIsLimited(String password) {
        assertThatThrownBy(() -> bootstrap.resetAdminCredentials("admin", password)).hasMessageContaining("8-30位");
    }

    @Test
    void limitsAreInclusive() {
        bootstrap.resetAdminCredentials("abc", "12345678");
        bootstrap.resetAdminCredentials("a23456789012345678901234567890", "123456789012345678901234567890");
        assertThatThrownBy(() -> bootstrap.resetAdminCredentials("admin", "1234567\n")).hasMessageContaining("控制字符");
    }

    @Test
    void conflictsMissingAccountsAndOutagesChangeNothing() {
        accounts.user(8701L, "alice", 103L);
        assertThatThrownBy(() -> bootstrap.resetAdminCredentials("alice", "Str0ng!Passw0rd")).hasMessage("管理员用户名已被其他用户占用");
        redis.failKeys(cc.infoq.common.security.auth.SecurityAuthNames.TOKEN_USER_INDEX_KEY_PREFIX);
        assertThatThrownBy(() -> bootstrap.resetAdminCredentials("root", "Str0ng!Passw0rd")).isInstanceOf(RuntimeException.class);
        redis.recover();
        assertThat(value("select user_name from sys_user where user_id = 1", String.class)).isEqualTo("admin");
        database.affectNothing("SysUserMapper.update");
        assertThatThrownBy(() -> bootstrap.resetAdminCredentials("root", "Str0ng!Passw0rd")).hasMessageContaining("实际为0行");
        database.reset();
        jdbc.update("delete from sys_user where user_id = 1");
        assertThatThrownBy(() -> bootstrap.resetAdminCredentials("root", "Str0ng!Passw0rd")).hasMessage("未找到 sys_user.user_id=1 管理员");
    }
}
