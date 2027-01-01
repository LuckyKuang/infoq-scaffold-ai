package cc.infoq.common.mybatis.handler;

import cc.infoq.common.domain.ApiResult;
import cc.infoq.common.security.auth.SecurityAuthenticationException;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.mybatis.spring.MyBatisSystemException;
import org.springframework.dao.DuplicateKeyException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@Tag("dev")
class MybatisExceptionHandlerTest {

    private final MybatisExceptionHandler handler = new MybatisExceptionHandler();

    @Test
    @DisplayName("handleDuplicateKeyException: should map duplicate key to conflict result")
    void handleDuplicateKeyExceptionShouldMapToConflictResult() {
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getRequestURI()).thenReturn("/sys/user/add");

        ApiResult<Void> result = handler.handleDuplicateKeyException(
            new DuplicateKeyException("duplicate"), request);

        assertEquals(409, result.getCode());
        assertEquals("数据库中已存在该记录，请联系管理员确认", result.getMsg());
    }

    @Test
    @DisplayName("handleCannotFindDataSourceException: should map datasource missing message")
    void handleCannotFindDataSourceExceptionShouldMapDatasourceMissingMessage() {
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getRequestURI()).thenReturn("/sys/user/list");

        ApiResult<Void> result = handler.handleCannotFindDataSourceException(
            new MyBatisSystemException("CannotFindDataSourceException: missing", new RuntimeException("missing")),
            request);

        assertEquals(ApiResult.FAIL, result.getCode());
        assertEquals("未找到数据源，请联系管理员确认", result.getMsg());
    }

    @Test
    @DisplayName("handleCannotFindDataSourceException: should map security authentication cause")
    void handleCannotFindDataSourceExceptionShouldMapSecurityAuthenticationCause() {
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getRequestURI()).thenReturn("/sys/menu/list");

        ApiResult<Void> result = handler.handleCannotFindDataSourceException(
            new MyBatisSystemException("data permission auth failure",
                new SecurityAuthenticationException("Spring Security authentication is missing")),
            request);

        assertEquals(401, result.getCode());
        assertEquals("认证失败，无法访问系统资源", result.getMsg());
    }

    @Test
    @DisplayName("handleCannotFindDataSourceException: should not map legacy auth text")
    void handleCannotFindDataSourceExceptionShouldNotMapLegacyAuthText() {
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getRequestURI()).thenReturn("/sys/menu/list");

        ApiResult<Void> result = handler.handleCannotFindDataSourceException(
            new MyBatisSystemException("LegacyAuthException: token invalid", new RuntimeException("token invalid")),
            request);

        assertEquals(ApiResult.FAIL, result.getCode());
        assertEquals("数据保存或读取失败，请检查提交内容或联系管理员", result.getMsg());
    }

    @Test
    @DisplayName("handleSecurityAuthenticationException: should map direct security exception")
    void handleSecurityAuthenticationExceptionShouldMapDirectSecurityException() {
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getRequestURI()).thenReturn("/sys/menu/list");

        ApiResult<Void> result = handler.handleSecurityAuthenticationException(
            new SecurityAuthenticationException("Spring Security authentication is missing"), request);

        assertEquals(401, result.getCode());
        assertEquals("认证失败，无法访问系统资源", result.getMsg());
    }

    @Test
    @DisplayName("data access failures: should never return SQL, table structure or parameter values to the client")
    void dataAccessFailuresShouldNotExposeDatabaseDetails() {
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getRequestURI()).thenReturn("/sys/dept/list");
        String detail = "### SQL: update sys_user set password=? ### Cause: Data too long for column 'nick_name'";

        for (ApiResult<Void> result : java.util.List.of(
            handler.handleCannotFindDataSourceException(new MyBatisSystemException(detail, new RuntimeException("cause")), request),
            handler.handleDataAccessException(new org.springframework.dao.DataIntegrityViolationException(detail), request))) {
            assertEquals(ApiResult.FAIL, result.getCode());
            assertEquals("数据保存或读取失败，请检查提交内容或联系管理员", result.getMsg());
        }
    }
}
