package cc.infoq.blackbox.support;

import org.apache.ibatis.cache.CacheKey;
import org.apache.ibatis.executor.Executor;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.plugin.Interceptor;
import org.apache.ibatis.plugin.Intercepts;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.plugin.Signature;
import org.apache.ibatis.session.ResultHandler;
import org.apache.ibatis.session.RowBounds;

import java.sql.SQLException;

/** 在数据库边界模拟异常：指定语句影响 0 行、直接失败，或在执行前被其他请求抢先修改。业务代码照常执行。 */
@Intercepts({
    @Signature(type = Executor.class, method = "update", args = {MappedStatement.class, Object.class}),
    @Signature(type = Executor.class, method = "query", args = {MappedStatement.class, Object.class, RowBounds.class, ResultHandler.class}),
    @Signature(type = Executor.class, method = "query", args = {MappedStatement.class, Object.class, RowBounds.class, ResultHandler.class, CacheKey.class, BoundSql.class})
})
public final class DatabaseFaults implements Interceptor {

    private volatile String ignored;
    private volatile String failing;
    private volatile String contended;
    private volatile Runnable competitor;

    /** 名称以 {@code statement} 开头的写语句不执行并返回 0 行，例如 {@code SysRoleMapper.updateById}。 */
    public void affectNothing(String statement) {
        ignored = statement;
    }

    /** 名称以 {@code statement} 开头的读写语句直接失败，例如数据库连接中断。 */
    public void fail(String statement) {
        failing = statement;
    }

    /** 指定语句执行前先完成另一个请求的修改，只触发一次。 */
    public void overtake(String statement, Runnable change) {
        competitor = change;
        contended = statement;
    }

    public void reset() {
        ignored = null;
        failing = null;
        contended = null;
    }

    @Override
    public Object intercept(Invocation invocation) throws Throwable {
        String id = ((MappedStatement) invocation.getArgs()[0]).getId();
        String name = id.substring(id.lastIndexOf('.', id.lastIndexOf('.') - 1) + 1);
        if (contended != null && name.startsWith(contended)) {
            contended = null;
            competitor.run();
        }
        if (failing != null && name.startsWith(failing)) {
            throw new SQLException("simulated failure of " + name);
        }
        return ignored != null && name.startsWith(ignored) ? 0 : invocation.proceed();
    }
}
