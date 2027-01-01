package cc.infoq.blackbox.support;

import cc.infoq.common.utils.SpringUtils;
import org.junit.jupiter.api.extension.AfterEachCallback;
import org.junit.jupiter.api.extension.BeforeEachCallback;
import org.junit.jupiter.api.extension.ExtensionContext;
import org.springframework.cache.CacheManager;
import org.springframework.context.ApplicationContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.junit.jupiter.SpringExtension;

import javax.sql.DataSource;
import java.sql.Connection;

/** 每个用例前恢复数据库、Redis 与缓存，用例后清理线程级登录态。 */
public final class BlackboxStateExtension implements BeforeEachCallback, AfterEachCallback {

    @Override
    public void beforeEach(ExtensionContext extension) throws Exception {
        ApplicationContext context = SpringExtension.getApplicationContext(extension);
        new SpringUtils().setApplicationContext(context);
        context.getBean(InMemoryRedisson.class).reset();
        context.getBean(MailServerStub.class).reset();
        context.getBean(DatabaseFaults.class).reset();
        try (Connection connection = context.getBean(DataSource.class).getConnection()) {
            FrozenSchema.restore(connection);
        }
        CacheManager caches = context.getBean(CacheManager.class);
        caches.getCacheNames().forEach(name -> caches.getCache(name).clear());
        context.getBean(cc.infoq.system.service.SysOssConfigService.class).init();
    }

    @Override
    public void afterEach(ExtensionContext context) {
        SecurityContextHolder.clearContext();
    }
}
