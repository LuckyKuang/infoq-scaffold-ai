package cc.infoq.common.log.event;

import cc.infoq.common.security.auth.SecurityAuthNames;
import cc.infoq.common.utils.ServletUtils;
import cc.infoq.common.utils.StringUtils;
import jakarta.servlet.http.HttpServletRequest;
import lombok.Data;

import java.io.Serial;
import java.io.Serializable;

/**
 * 登录事件
 *
 * @author Pontus
 */

@Data
public class LoginInfoEvent implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    /**
     * 用户账号
     */
    private String username;

    /**
     * 登录状态 0成功 1失败
     */
    private String status;

    /**
     * 提示消息
     */
    private String message;

    /**
     * 来源 IP
     */
    private String ip = StringUtils.EMPTY;

    /**
     * 浏览器标识（User-Agent）；没有请求时为 null
     */
    private String userAgent;

    /**
     * 认证客户端 id
     */
    private String clientId;

    /**
     * 客户端运行时上报的客户端标识
     */
    private String clientKey;

    /**
     * 客户端运行时上报的设备类型
     */
    private String deviceType;

    /**
     * 其他参数
     */
    private Object[] args;

    /**
     * 记录来源信息。监听器异步执行，届时请求可能已经结束并被容器回收，所以必须在发布前取出，不能保存请求对象
     *
     * @param request 当前请求，没有时为 null
     */
    public void setRequest(HttpServletRequest request) {
        if (request == null) {
            return;
        }
        ip = ServletUtils.getClientIP(request);
        userAgent = request.getHeader("User-Agent");
        clientId = request.getHeader(SecurityAuthNames.CLIENT_ID);
        clientKey = request.getHeader("x-client-key");
        deviceType = request.getHeader("x-device-type");
    }

}
