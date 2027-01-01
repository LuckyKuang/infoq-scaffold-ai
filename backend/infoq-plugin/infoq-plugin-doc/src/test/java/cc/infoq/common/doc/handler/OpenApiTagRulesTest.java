package cc.infoq.common.doc.handler;

import io.swagger.v3.core.jackson.TypeNameResolver;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.Paths;
import io.swagger.v3.oas.models.servers.Server;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.mockito.Mockito;
import org.springdoc.core.properties.SpringDocConfigProperties;
import org.springdoc.core.providers.JavadocProvider;
import org.springdoc.core.service.SecurityService;
import org.springdoc.core.utils.PropertyResolverUtils;
import org.springframework.web.method.HandlerMethod;

import java.util.List;
import java.util.Locale;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;

/** 接口文档分组：优先用类注释首行，没有注释来源时用类名，同一分组只出现一次。 */
@Tag("dev")
class OpenApiTagRulesTest {

    static class UserInfoController {
        public void list() {
        }

        public void detail() {
        }
    }

    private final SecurityService security = Mockito.mock(SecurityService.class);
    private final SpringDocConfigProperties properties = new SpringDocConfigProperties();

    private OpenApiHandler handler(OpenAPI document, JavadocProvider comments) {
        PropertyResolverUtils resolver = Mockito.mock(PropertyResolverUtils.class);
        Mockito.when(resolver.resolve(ArgumentMatchers.anyString(), ArgumentMatchers.any())).thenAnswer(call -> call.getArgument(0));
        return new OpenApiHandler(Optional.ofNullable(document), security, properties, resolver, Optional.empty(), Optional.empty(), Optional.ofNullable(comments));
    }

    private static HandlerMethod method(String name) throws Exception {
        return new HandlerMethod(new UserInfoController(), UserInfoController.class.getMethod(name));
    }

    @Test
    @DisplayName("tags: the first comment line names the group once for all its endpoints")
    void commentGroups() throws Exception {
        JavadocProvider comments = Mockito.mock(JavadocProvider.class);
        Mockito.when(comments.getClassJavadoc(UserInfoController.class)).thenReturn("用户管理\n包含查询与修改");
        OpenAPI document = new OpenAPI();
        OpenApiHandler handler = handler(document, comments);
        for (String name : List.of("list", "detail")) {
            assertEquals(List.of("用户管理"), handler.buildTags(method(name), new Operation(), document, Locale.CHINA).getTags());
        }
        assertEquals(1, document.getTags().size());
        assertEquals("用户管理\n包含查询与修改", document.getTags().getFirst().getDescription());

        Mockito.when(comments.getClassJavadoc(UserInfoController.class)).thenReturn(" ");
        assertNull(handler.buildTags(method("list"), new Operation(), document, Locale.CHINA).getTags());
        assertEquals(List.of("user-info-controller"), handler(document, null).buildTags(method("list"), new Operation(), document, Locale.CHINA).getTags());
    }

    @Test
    @DisplayName("security: declared requirements are passed on and absent ones leave the endpoint untouched")
    void securityRequirements() throws Exception {
        OpenAPI document = new OpenAPI();
        OpenApiHandler handler = handler(document, null);
        Operation operation = new Operation();
        HandlerMethod method = method("list");
        Mockito.when(security.getSecurityRequirements(method)).thenReturn(null);
        assertNull(handler.buildTags(method, operation, document, Locale.CHINA).getSecurity());
        SecurityRequirement[] declared = {Mockito.mock(SecurityRequirement.class)};
        Mockito.when(security.getSecurityRequirements(method)).thenReturn(declared);
        handler.buildTags(method, operation, document, Locale.CHINA);
        Mockito.verify(security).buildSecurityRequirement(declared, operation);
    }

    @Test
    @DisplayName("document: a configured document keeps its content and a bare one is completed")
    void documentSetup() {
        OpenAPI bare = new OpenAPI();
        handler(bare, null);
        assertNotNull(bare.getComponents());
        assertNotNull(bare.getPaths());

        Components components = new Components();
        Paths paths = new Paths();
        OpenAPI configured = new OpenAPI().components(components).paths(paths).servers(List.of(new Server().url("https://api.example.com")));
        boolean before = TypeNameResolver.std.getUseFqn();
        properties.setUseFqn(true);
        try {
            handler(configured, null);
            assertSame(components, configured.getComponents());
            assertSame(paths, configured.getPaths());
            assertEquals(true, TypeNameResolver.std.getUseFqn());
        } finally {
            TypeNameResolver.std.setUseFqn(before);
        }
        handler(null, null);
    }
}
