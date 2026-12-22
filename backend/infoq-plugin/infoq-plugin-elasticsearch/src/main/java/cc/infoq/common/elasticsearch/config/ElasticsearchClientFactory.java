package cc.infoq.common.elasticsearch.config;

import co.elastic.clients.json.jackson.Jackson3JsonpMapper;
import co.elastic.clients.transport.rest5_client.Rest5ClientTransport;
import co.elastic.clients.transport.rest5_client.low_level.Rest5Client;
import co.elastic.clients.transport.rest5_client.low_level.Rest5ClientBuilder;
import org.apache.hc.client5.http.auth.AuthScope;
import org.apache.hc.client5.http.auth.CredentialsProvider;
import org.apache.hc.client5.http.auth.UsernamePasswordCredentials;
import org.apache.hc.client5.http.impl.auth.BasicCredentialsProvider;
import org.apache.hc.core5.util.Timeout;

import java.net.URI;
import java.util.List;

final class ElasticsearchClientFactory {

    private ElasticsearchClientFactory() {
    }

    static ElasticsearchClientResources create(ElasticsearchProperties properties) {
        List<URI> hosts = properties.getUris().stream()
            .filter(uri -> uri != null && !uri.isBlank())
            .map(URI::create)
            .toList();
        Rest5ClientBuilder builder = Rest5Client.builder(hosts);
        builder.setConnectionConfigCallback(config -> config
            .setConnectTimeout(Timeout.of(properties.getConnectTimeout()))
            .setSocketTimeout(Timeout.of(properties.getRequestTimeout())));
        builder.setRequestConfigCallback(config -> config
            .setConnectionRequestTimeout(Timeout.of(properties.getRequestTimeout()))
            .setResponseTimeout(Timeout.of(properties.getRequestTimeout())));
        if (hasText(properties.getUsername())) {
            builder.setHttpClientConfigCallback(httpClient -> httpClient
                .setDefaultCredentialsProvider(credentials(properties)));
        }
        Rest5ClientTransport transport = new Rest5ClientTransport(builder.build(), new Jackson3JsonpMapper());
        return new ElasticsearchClientResources(transport);
    }

    private static CredentialsProvider credentials(ElasticsearchProperties properties) {
        BasicCredentialsProvider provider = new BasicCredentialsProvider();
        provider.setCredentials(new AuthScope(null, null, -1, null, null),
            new UsernamePasswordCredentials(properties.getUsername(), properties.getPassword().toCharArray()));
        return provider;
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }
}
