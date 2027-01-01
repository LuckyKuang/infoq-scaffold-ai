package cc.infoq.common.redis.aspectj;

import cc.infoq.common.domain.ApiResult;
import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.redis.annotation.RepeatSubmit;
import cc.infoq.common.redis.utils.RedisUtils;
import cc.infoq.common.utils.SpringUtils;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.mockito.MockedStatic;
import org.mockito.Mockito;
import org.redisson.api.RedissonClient;
import org.springframework.aop.aspectj.annotation.AspectJProxyFactory;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 防重复提交：成功后拦截同一人的相同请求，失败后允许立即重试，不同的人和内容互不影响。 */
@Tag("dev")
class RepeatSubmitRulesTest {

    public static class Orders {
        private Object answer = ApiResult.ok();

        @RepeatSubmit(message = "请勿重复提交")
        public Object submit(Object... content) {
            if (answer instanceof RuntimeException failure) {
                throw failure;
            }
            return answer;
        }

        @RepeatSubmit(message = "请勿重复提交")
        public Object upload(MultipartFile file, String remark, String kind) {
            return answer;
        }

        @RepeatSubmit(message = "请勿重复提交")
        public Object empty() {
            return answer;
        }
    }

    private final Set<String> keys = new HashSet<>();
    private final Orders target = new Orders();
    private final RepeatSubmitAspect aspect = new RepeatSubmitAspect();
    private MockedStatic<RedisUtils> redis;
    private Orders orders;

    @BeforeEach
    void start() {
        GenericApplicationContext context = new GenericApplicationContext();
        context.registerBean(ObjectMapper.class, () -> new ObjectMapper());
        context.registerBean(RedissonClient.class, () -> Mockito.mock(RedissonClient.class));
        context.refresh();
        new SpringUtils().setApplicationContext(context);
        redis = Mockito.mockStatic(RedisUtils.class);
        redis.when(() -> RedisUtils.setObjectIfAbsent(ArgumentMatchers.anyString(), ArgumentMatchers.any(), ArgumentMatchers.any()))
            .thenAnswer(call -> keys.add(call.getArgument(0)));
        redis.when(() -> RedisUtils.deleteObject(ArgumentMatchers.anyString())).thenAnswer(call -> keys.remove(call.<String>getArgument(0)));
        AspectJProxyFactory factory = new AspectJProxyFactory(target);
        factory.setProxyTargetClass(true);
        factory.addAspect(aspect);
        orders = factory.getProxy();
        from("token-a");
    }

    @AfterEach
    void stop() {
        redis.close();
        RequestContextHolder.resetRequestAttributes();
    }

    private static MockHttpServletRequest from(String token) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/orders");
        if (token != null) {
            request.addHeader("Authorization", token);
        }
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        return request;
    }

    private void refused(Object... content) {
        assertEquals("请勿重复提交", assertThrows(ServiceException.class, () -> orders.submit(content)).getMessage());
    }

    @Test
    @DisplayName("success: the same person cannot repeat the same content, everything else is allowed")
    void successBlocksRepeats() {
        orders.submit("book", 1);
        refused("book", 1);
        refused("book", 1);
        assertDoesNotThrow(() -> orders.submit("book", 2));
        from("token-b");
        assertDoesNotThrow(() -> orders.submit("book", 1));
        from("Bearer token-a");
        refused("book", 1);
        from(null).setParameter("Authorization", "token-a");
        refused("book", 1);

        orders.empty();
        assertThrows(ServiceException.class, orders::empty);
    }

    @Test
    @DisplayName("failure: rejected and crashed requests can be retried at once")
    void failuresCanBeRetried() {
        target.answer = ApiResult.fail("库存不足");
        orders.submit("book");
        orders.submit("book");
        target.answer = new IllegalStateException("数据库断开");
        assertThrows(IllegalStateException.class, () -> orders.submit("book"));
        assertThrows(IllegalStateException.class, () -> orders.submit("book"));
        target.answer = ApiResult.ok();
        orders.submit("book");
        refused("book");
    }

    @Test
    @DisplayName("cleanup: a plain result must not leave its key for a later request on the same thread")
    void plainResultsLeaveNothingBehind() throws Exception {
        target.answer = "file";
        orders.submit("export");
        refused("export");
        assertEquals(1, keys.size());
        aspect.doAfterThrowing(null, null, new IllegalStateException("later failure"));
        assertEquals(1, keys.size(), "后来的失败不能解除前一个请求的拦截");
    }

    @Test
    @DisplayName("anonymous: visitors are told apart by client, address and browser")
    void anonymousVisitors() {
        from(null).addHeader("clientid", "web");
        orders.submit("sms");
        refused("sms");
        MockHttpServletRequest otherAddress = from(null);
        otherAddress.addHeader("clientid", "web");
        otherAddress.setRemoteAddr("10.0.0.9");
        assertDoesNotThrow(() -> orders.submit("sms"));
        from(null).addHeader("clientid", "app");
        assertDoesNotThrow(() -> orders.submit("sms"));
        MockHttpServletRequest otherBrowser = from(null);
        otherBrowser.addHeader("clientid", "web");
        otherBrowser.addHeader("User-Agent", "other");
        assertDoesNotThrow(() -> orders.submit("sms"));
    }

    @Test
    @DisplayName("uploads: files are left out of the comparison wherever they appear")
    void uploads() {
        MockMultipartFile file = new MockMultipartFile("f", new byte[]{1});
        assertTrue(aspect.isFilterObject(file));
        assertTrue(aspect.isFilterObject(Arrays.asList(null, file)));
        assertTrue(aspect.isFilterObject(Map.of("name", file)));
        assertFalse(aspect.isFilterObject(List.of()));
        assertFalse(aspect.isFilterObject(Map.of()));
        assertFalse(aspect.isFilterObject(Map.of("name", "a")));
        assertFalse(aspect.isFilterObject(new String[]{"a"}));
        orders.upload(file, null, "avatar");
        assertEquals("请勿重复提交", assertThrows(ServiceException.class, () -> orders.upload(file, null, "avatar")).getMessage());
        assertDoesNotThrow(() -> orders.upload(file, null, "cover"));
    }
}
