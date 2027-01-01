package cc.infoq.common.elasticsearch.config;

import cc.infoq.common.elasticsearch.ElasticsearchOperations;
import cc.infoq.common.elasticsearch.ElasticsearchUnavailableException;
import cc.infoq.common.elasticsearch.service.ElasticsearchPluginMonitor;
import cc.infoq.common.elasticsearch.service.UnavailableElasticsearchOperations;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;

@AutoConfiguration
@ConditionalOnProperty(prefix = "infoq.elasticsearch", name = "enabled", havingValue = "true")
@EnableConfigurationProperties(ElasticsearchProperties.class)
public class ElasticsearchAutoConfiguration {

    private static final Logger log = LoggerFactory.getLogger(ElasticsearchAutoConfiguration.class);

    @Bean
    @ConditionalOnMissingBean
    ElasticsearchClientCreator elasticsearchClientCreator() {
        return ElasticsearchClientFactory::create;
    }

    @Bean(destroyMethod = "close")
    public ElasticsearchOperations elasticsearchOperations(ElasticsearchProperties properties,
                                                            ElasticsearchClientCreator clientCreator) {
        ElasticsearchPropertiesValidator.validate(properties);
        ElasticsearchPluginMonitor monitor = new ElasticsearchPluginMonitor();
        ElasticsearchClientResources resources;
        try {
            resources = clientCreator.create(properties);
        } catch (RuntimeException ex) {
            monitor.connectionFailed(ex);
            failIfRequired(properties, ex);
            return new UnavailableElasticsearchOperations(monitor);
        }
        DefaultElasticsearchOperations operations = new DefaultElasticsearchOperations(resources, monitor);
        try {
            operations.verifyConnection();
        } catch (ElasticsearchUnavailableException ex) {
            if (properties.isRequired()) {
                closeResources(resources);
            }
            failIfRequired(properties, ex);
        }
        // 可选模式下节点暂不可达也保留客户端：每次操作前会重新探测，节点恢复后自动可用
        return operations;
    }

    private void failIfRequired(ElasticsearchProperties properties, RuntimeException failure) {
        if (properties.isRequired()) {
            throw new ElasticsearchUnavailableException("Elasticsearch client initialization failed", failure);
        }
        log.warn("Elasticsearch is unavailable at startup: {}", failure.getClass().getSimpleName());
    }

    private void closeResources(ElasticsearchClientResources resources) {
        try {
            resources.close();
        } catch (RuntimeException ex) {
            log.warn("Elasticsearch client resource close failed: {}", ex.getClass().getSimpleName());
        }
    }
}
