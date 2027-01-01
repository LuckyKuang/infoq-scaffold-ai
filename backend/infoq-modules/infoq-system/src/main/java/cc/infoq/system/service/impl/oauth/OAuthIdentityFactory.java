package cc.infoq.system.service.impl.oauth;

import cc.infoq.common.constant.SystemConstants;
import cc.infoq.common.json.utils.JsonUtils;
import cc.infoq.common.oauth.domain.OAuthIdentityProfile;
import cc.infoq.common.utils.DateUtils;
import cc.infoq.common.utils.StringUtils;
import cc.infoq.system.domain.entity.SysOauthIdentity;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 第三方身份实体构建。
 * @author Pontus
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class OAuthIdentityFactory {

    private static final int NAME_MAX_LENGTH = 128;
    private static final int AVATAR_MAX_LENGTH = 512;

    /**
     * 第三方回调没有本地登录态，审计人必须显式指定为身份所属用户。
     */
    static SysOauthIdentity create(Long userId, OAuthIdentityProfile profile) {
        SysOauthIdentity identity = new SysOauthIdentity();
        identity.setUserId(userId);
        identity.setProviderCode(profile.getProviderCode());
        identity.setProviderKey(profile.getProviderKey());
        identity.setProviderSubject(profile.getSubject());
        identity.setUnionId(profile.getUnionId());
        identity.setOpenId(profile.getOpenId());
        identity.setProviderUsername(StringUtils.left(profile.getUsername(), NAME_MAX_LENGTH));
        identity.setProviderNickname(StringUtils.left(profile.getNickname(), NAME_MAX_LENGTH));
        identity.setProviderEmail(profile.getEmail());
        identity.setProviderAvatar(StringUtils.length(profile.getAvatar()) > AVATAR_MAX_LENGTH ? null : profile.getAvatar());
        identity.setEmailVerified(Boolean.TRUE.equals(profile.getEmailVerified()) ? SystemConstants.YES : SystemConstants.NO);
        identity.setMetadataJson(JsonUtils.toJsonString(profile.getRawAttributes()));
        identity.setStatus(SystemConstants.NORMAL);
        identity.setLastLoginTime(DateUtils.getNowDate());
        identity.setDelFlag(SystemConstants.NORMAL);
        identity.setCreateBy(userId);
        identity.setUpdateBy(userId);
        return identity;
    }
}
