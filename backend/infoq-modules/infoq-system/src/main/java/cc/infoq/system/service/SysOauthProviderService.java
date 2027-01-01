package cc.infoq.system.service;

import cc.infoq.system.domain.vo.OAuthProviderOptionVo;
import cc.infoq.system.domain.vo.SysOauthProviderVo;

import java.util.List;

public interface SysOauthProviderService {

    List<OAuthProviderOptionVo> listLoginProviders();

    SysOauthProviderVo requireLoginProvider(String providerCode);

    /**
     * 只校验平台的启用与登录开关；用于微信小程序等不走 OAuth 授权跳转、由自身配置校验参数的平台。
     *
     * @param providerCode 平台编码
     * @return 平台信息
     */
    SysOauthProviderVo requireEnabledLoginProvider(String providerCode);

    /**
     * 获取允许绑定的 OAuth Provider。
     */
    SysOauthProviderVo requireBindProvider(String providerCode);
}
