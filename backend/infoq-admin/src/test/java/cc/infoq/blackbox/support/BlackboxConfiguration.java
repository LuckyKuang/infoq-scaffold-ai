package cc.infoq.blackbox.support;

import org.redisson.api.RedissonClient;
import org.redisson.config.Config;
import org.redisson.spring.starter.RedissonAutoConfigurationCustomizer;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.core.task.TaskExecutor;
import org.springframework.scheduling.annotation.AsyncConfigurer;

import javax.sql.DataSource;
import java.sql.Connection;
import java.util.concurrent.Executor;

/** 只替换进程外依赖：MySQL 换为 H2，Redis 换为内存实现；应用自身的 Bean 全部使用真实装配。 */
@TestConfiguration(proxyBeanMethods = false)
public class BlackboxConfiguration {

    @Bean
    InMemoryRedisson inMemoryRedisson(ObjectProvider<RedissonAutoConfigurationCustomizer> customizers) {
        Config config = new Config();
        customizers.orderedStream().forEach(customizer -> customizer.customize(config));
        return new InMemoryRedisson(config.getCodec());
    }

    @Bean
    @Primary
    RedissonClient redissonClient(InMemoryRedisson redisson) {
        return redisson.client();
    }

    @Bean
    static BeanPostProcessor installFrozenSchema() {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessAfterInitialization(Object bean, String beanName) {
                if (bean instanceof DataSource dataSource && "dataSource".equals(beanName)) {
                    try (Connection connection = dataSource.getConnection()) {
                        FrozenSchema.install(connection);
                    } catch (java.sql.SQLException e) {
                        throw new IllegalStateException("cannot install frozen schema into H2", e);
                    }
                }
                return bean;
            }
        };
    }

    @Bean
    DatabaseFaults databaseFaults() {
        return new DatabaseFaults();
    }

    @Bean(destroyMethod = "close")
    MailServerStub mailServerStub() {
        return new MailServerStub();
    }

    /** 邮件开关在每次业务调用时读取，用例可以切换；端口来自本机 SMTP 替身。 */
    @Bean
    static org.springframework.test.context.DynamicPropertyRegistrar mailProperties(MailServerStub mail) {
        return registry -> {
            registry.add("mail.enabled", mail::isEnabled);
            registry.add("mail.port", mail::port);
        };
    }

    /** 异步监听改为同步执行，断言日志、消息推送时不依赖等待时间。 */
    @Bean
    AsyncConfigurer synchronousAsyncConfigurer() {
        return new AsyncConfigurer() {
            private final TaskExecutor executor = new SyncTaskExecutor();

            @Override
            public Executor getAsyncExecutor() {
                return executor;
            }
        };
    }
}
