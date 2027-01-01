package cc.infoq.common.mybatis.handler;

import cc.infoq.common.domain.model.LoginUser;
import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.mybatis.core.domain.BaseEntity;
import cc.infoq.common.security.auth.CurrentUserService;
import cc.infoq.common.security.auth.LoginUserContext;
import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.apache.ibatis.reflection.SystemMetaObject;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.util.Date;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** 创建人、更新时间等公共字段：取不到操作人时拒绝写入，不留下来源不明的数据。 */
@Tag("dev")
class AutoFillRulesTest {

    @TableName("plain_record")
    static class PlainRecord {
        @TableId
        private Long id;
        @TableField(fill = FieldFill.INSERT)
        private Date createTime;
        @TableField(fill = FieldFill.INSERT_UPDATE)
        private Date updateTime;
    }

    private final CurrentUserService users = Mockito.mock(CurrentUserService.class);
    private final InjectionMetaObjectHandler handler = new InjectionMetaObjectHandler();

    @BeforeEach
    void start() {
        LoginUserContext.setCurrentUserService(users);
    }

    @AfterEach
    void stop() {
        LoginUserContext.setCurrentUserService(null);
    }

    @Test
    @DisplayName("operator: writing without a known operator should be refused")
    void missingOperator() {
        BaseEntity created = new BaseEntity();
        assertEquals("自动注入异常 => 当前登录用户缺失", refused(() -> handler.insertFill(SystemMetaObject.forObject(created))));
        Mockito.when(users.getLoginUser()).thenReturn(new LoginUser());
        assertEquals("自动注入异常 => 当前登录用户缺失", refused(() -> handler.insertFill(SystemMetaObject.forObject(created))));
        assertNull(created.getCreateBy());
        Mockito.when(users.getUserId()).thenReturn(null);
        assertEquals("自动注入异常 => 当前登录用户ID缺失", refused(() -> handler.updateFill(SystemMetaObject.forObject(created))));
        assertNull(created.getUpdateBy());
    }

    @Test
    @DisplayName("plain records: times should be filled once on insert and given values kept")
    void plainRecords() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), PlainRecord.class);
        PlainRecord created = new PlainRecord();
        handler.insertFill(SystemMetaObject.forObject(created));
        assertNotNull(created.createTime);
        assertEquals(created.createTime, created.updateTime);

        PlainRecord imported = new PlainRecord();
        Date given = new Date(1000);
        imported.createTime = given;
        handler.insertFill(SystemMetaObject.forObject(imported));
        assertSame(given, imported.createTime);

        PlainRecord updated = new PlainRecord();
        handler.updateFill(SystemMetaObject.forObject(updated));
        assertNotNull(updated.updateTime);
        assertNull(updated.createTime);
        Mockito.verifyNoInteractions(users);
    }

    private static String refused(org.junit.jupiter.api.function.Executable action) {
        ServiceException failure = assertThrows(ServiceException.class, action);
        assertEquals(401, failure.getCode());
        return failure.getMessage();
    }
}
