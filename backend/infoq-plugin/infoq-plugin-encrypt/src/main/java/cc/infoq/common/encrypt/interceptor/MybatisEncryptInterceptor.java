package cc.infoq.common.encrypt.interceptor;

import cc.infoq.common.encrypt.annotation.EncryptField;
import cc.infoq.common.encrypt.core.EncryptContext;
import cc.infoq.common.encrypt.core.EncryptorManager;
import cc.infoq.common.encrypt.enumd.AlgorithmType;
import cc.infoq.common.encrypt.enumd.EncodeType;
import cc.infoq.common.encrypt.properties.EncryptorProperties;
import cc.infoq.common.utils.StringUtils;
import cn.hutool.core.util.ReflectUtil;
import lombok.AllArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.ibatis.executor.parameter.ParameterHandler;
import org.apache.ibatis.plugin.Interceptor;
import org.apache.ibatis.plugin.Intercepts;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.plugin.Plugin;
import org.apache.ibatis.plugin.Signature;

import java.lang.reflect.Field;
import java.sql.PreparedStatement;
import java.util.*;

/**
 * 入参加密拦截器
 *
 * @author Pontus
 */
@Slf4j
@Intercepts({@Signature(
    type = ParameterHandler.class,
    method = "setParameters",
    args = {PreparedStatement.class})
})
@AllArgsConstructor
public class MybatisEncryptInterceptor implements Interceptor {

    private final EncryptorManager encryptorManager;
    private final EncryptorProperties defaultProperties;

    /**
     * 只在写入 SQL 参数期间把字段换成密文，结束后还原，调用方拿到的对象始终是明文
     */
    @Override
    public Object intercept(Invocation invocation) throws Throwable {
        List<Runnable> restores = new ArrayList<>();
        try {
            encryptHandler(((ParameterHandler) invocation.getTarget()).getParameterObject(), restores,
                Collections.newSetFromMap(new IdentityHashMap<>()));
            return invocation.proceed();
        } finally {
            restores.forEach(Runnable::run);
        }
    }

    @Override
    public Object plugin(Object target) {
        return Plugin.wrap(target, this);
    }

    /**
     * 加密对象
     *
     * @param sourceObject 待加密对象
     * @param restores     还原明文的动作
     * @param visited      已处理对象，同一对象会以多个参数名出现
     */
    private void encryptHandler(Object sourceObject, List<Runnable> restores, Set<Object> visited) {
        if (sourceObject == null || !visited.add(sourceObject)) {
            return;
        }
        if (sourceObject instanceof Map<?, ?> map) {
            map.values().forEach(value -> encryptHandler(value, restores, visited));
            return;
        }
        if (sourceObject instanceof Collection<?> values) {
            values.forEach(value -> encryptHandler(value, restores, visited));
            return;
        }
        Set<Field> fields = encryptorManager.getFieldCache(sourceObject.getClass());
        if (fields == null) {
            return;
        }
        for (Field field : fields) {
            String plain = (String) ReflectUtil.getFieldValue(sourceObject, field);
            if (plain != null) {
                // 加密失败直接抛出，绝不能把明文写入数据库
                ReflectUtil.setFieldValue(sourceObject, field, encryptField(plain, field));
                restores.add(() -> ReflectUtil.setFieldValue(sourceObject, field, plain));
            }
        }
    }

    /**
     * 字段值进行加密。通过字段的批注注册新的加密算法
     *
     * @param value 待加密的值
     * @param field 待加密字段
     * @return 加密后结果
     */
    private String encryptField(String value, Field field) {
        EncryptField encryptField = field.getAnnotation(EncryptField.class);
        EncryptContext encryptContext = new EncryptContext();
        encryptContext.setAlgorithm(encryptField.algorithm() == AlgorithmType.DEFAULT ? defaultProperties.getAlgorithm() : encryptField.algorithm());
        encryptContext.setEncode(encryptField.encode() == EncodeType.DEFAULT ? defaultProperties.getEncode() : encryptField.encode());
        encryptContext.setPassword(StringUtils.isBlank(encryptField.password()) ? defaultProperties.getPassword() : encryptField.password());
        encryptContext.setPrivateKey(StringUtils.isBlank(encryptField.privateKey()) ? defaultProperties.getPrivateKey() : encryptField.privateKey());
        encryptContext.setPublicKey(StringUtils.isBlank(encryptField.publicKey()) ? defaultProperties.getPublicKey() : encryptField.publicKey());
        return this.encryptorManager.encrypt(value, encryptContext);
    }


    @Override
    public void setProperties(Properties properties) {
    }
}
