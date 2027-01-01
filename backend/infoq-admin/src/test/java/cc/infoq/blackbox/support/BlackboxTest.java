package cc.infoq.blackbox.support;

import cc.infoq.admin.SysAdminApplication;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 启动真实 {@link SysAdminApplication}（真实配置、安全链、校验、AOP、事务和 SQL），通过 HTTP 或 Service 入口验证业务行为。
 *
 * <p>所有测试类共用一个上下文；每个用例前数据库恢复到发布脚本基线，Redis 清空。
 *
 * <p>默认使用 H2；设置环境变量 {@code BLACKBOX_DATABASE_URL}、{@code _USERNAME}、{@code _PASSWORD}、{@code _DRIVER} 后改用真实 MySQL 运行同一套用例。
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Tag("dev")
@SpringBootTest(
    classes = SysAdminApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
        // 只监听本机地址：监听全部地址时，其他进程可以再绑定 127.0.0.1 的同一端口并截走测试请求
        "server.address=127.0.0.1",
        "spring.datasource.dynamic.p6spy=false",
        "spring.datasource.dynamic.datasource.master.driverClassName=${blackbox.database.driver:org.h2.Driver}",
        "spring.datasource.dynamic.datasource.master.url=${blackbox.database.url:jdbc:h2:mem:blackbox;MODE=MySQL;DATABASE_TO_LOWER=TRUE;"
            + "CASE_INSENSITIVE_IDENTIFIERS=TRUE;IGNORECASE=TRUE;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=5000}",
        "spring.datasource.dynamic.datasource.master.username=${blackbox.database.username:sa}",
        "spring.datasource.dynamic.datasource.master.password=${blackbox.database.password:}",
        "spring.datasource.dynamic.hikari.keepaliveTime=0",
        "spring.datasource.dynamic.hikari.registerMbeans=false",
        "spring.quartz.auto-startup=false",
        "spring.main.banner-mode=off",
        "logging.config=classpath:logback-blackbox.xml",
        "mail.enabled=true",
        "mail.host=127.0.0.1",
        "mail.auth=false",
        "mail.from=noreply@example.com",
        "mail.starttlsEnable=false",
        "mail.sslEnable=false",
        "infoq.push.enabled=true",
        "infoq.push.sse-enabled=true",
        "infoq.push.websocket-enabled=true",
        "websocket.enabled=true",
        "infoq.auth.wechat-miniapp.enabled=true",
        "infoq.auth.wechat-miniapp.app-id=wx-blackbox",
        "infoq.auth.wechat-miniapp.secret=wx-blackbox-secret",
        "infoq.blackbox=true"
    })
@Import(BlackboxConfiguration.class)
@ExtendWith(BlackboxStateExtension.class)
public @interface BlackboxTest {
}
