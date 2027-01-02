package cc.infoq.system.service.impl;

import cc.infoq.common.constant.Constants;
import cc.infoq.common.constant.SystemConstants;
import cc.infoq.common.domain.dto.UserOnlineDTO;
import cc.infoq.common.domain.model.LoginUser;
import cc.infoq.common.domain.model.PasswordLoginBody;
import cc.infoq.common.enums.LoginType;
import cc.infoq.common.exception.user.UserException;
import cc.infoq.common.json.utils.JsonUtils;
import cc.infoq.common.security.auth.SecurityIssuedToken;
import cc.infoq.common.security.auth.SecurityTokenService;
import cc.infoq.common.utils.ValidatorUtils;
import cc.infoq.system.domain.entity.SysUser;
import cc.infoq.system.domain.vo.LoginVo;
import cc.infoq.system.domain.vo.SysClientVo;
import cc.infoq.system.domain.vo.SysUserVo;
import cc.infoq.system.listener.UserActionListener;
import cc.infoq.system.mapper.SysUserMapper;
import cc.infoq.system.service.AuthStrategy;
import cc.infoq.system.service.SysLoginService;
import cc.infoq.system.support.CaptchaVerifier;
import cn.hutool.core.util.ObjectUtil;
import cn.hutool.crypto.digest.BCrypt;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import lombok.AllArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.UUID;

/**
 * 密码认证策略
 *
 * @author Pontus
 */
@Slf4j
@Service("password" + AuthStrategy.BASE_NAME)
@AllArgsConstructor
public class PasswordAuthStrategy implements AuthStrategy {

    /**
     * 账号不存在时用来比对的摘要，使耗时与真实账号一致
     */
    private static final String UNKNOWN_ACCOUNT_PASSWORD = BCrypt.hashpw(UUID.randomUUID().toString());

    private final CaptchaVerifier captchaVerifier;
    private final SysLoginService loginService;
    private final SysUserMapper userMapper;
    private final SecurityTokenService tokenService;
    private final UserActionListener userActionListener;

    @Override
    public AuthStrategy.LoginResult loginForResult(String body, SysClientVo client) {
        PasswordLoginBody loginBody = JsonUtils.parseObjectStrict(body, PasswordLoginBody.class);
        ValidatorUtils.validate(loginBody);
        String username = loginBody.getUsername();
        String password = loginBody.getPassword();
        String code = loginBody.getCode();
        String uuid = loginBody.getUuid();

        verifyCaptcha(username, code, uuid);
        SysUserVo user = userMapper.selectVoOne(new LambdaQueryWrapper<SysUser>().eq(SysUser::getUserName, username));
        if (ObjectUtil.isNull(user)) {
            log.info("登录用户：{} 不存在.", username);
        }
        // 账号不存在与密码错误的提示、计次和锁定完全一致，不能据此试探账号；密码正确后才告知账号已停用
        String passwordHash = ObjectUtil.isNull(user) ? UNKNOWN_ACCOUNT_PASSWORD : user.getPassword();
        loginService.checkLogin(LoginType.PASSWORD, username, () -> !BCrypt.checkpw(password, passwordHash));
        requireEnabled(user);
        // 构建登录用户信息（包含权限、角色、岗位等上下文）
        LoginUser loginUser = loginService.buildLoginUser(user);
        loginUser.setClientKey(client.getClientKey());
        loginUser.setDeviceType(client.getDeviceType());
        UserOnlineDTO onlineUser = userActionListener.buildOnlineUser(loginUser, client.getClientId(), client.getDeviceType());
        SecurityIssuedToken issuedToken = tokenService.issue(AuthStrategy.createIssueRequest(loginUser, client, onlineUser));
        try {
            userActionListener.recordLoginSuccess(loginUser);
        } catch (RuntimeException e) {
            tokenService.revoke(issuedToken.accessToken());
            throw e;
        }
        LoginVo loginVo = AuthStrategy.createLoginVo(issuedToken, client);
        return new AuthStrategy.LoginResult(loginVo, loginUser.getUserId());
    }

    /**
     * 校验图形验证码，未通过时记录登录日志
     */
    private void verifyCaptcha(String username, String code, String uuid) {
        try {
            captchaVerifier.verify(code, uuid);
        } catch (UserException e) {
            loginService.recordLoginInfo(username, Constants.LOGIN_FAIL, e.getMessage());
            throw e;
        }
    }

    private void requireEnabled(SysUserVo user) {
        if (SystemConstants.DISABLE.equals(user.getStatus())) {
            log.info("登录用户：{} 已被停用.", user.getUserName());
            throw new UserException("user.blocked", user.getUserName());
        }
    }

}
