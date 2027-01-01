package cc.infoq.blackbox.support;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executor;

/** 异步任务默认当场执行；hold 之后先积压，release 时再执行，用来重现“请求已经结束，任务才开始”的真实顺序。 */
public final class AsyncTasks implements Executor {

    private final List<Runnable> pending = new ArrayList<>();
    private boolean held;

    @Override
    public void execute(Runnable task) {
        synchronized (this) {
            if (held) {
                pending.add(task);
                return;
            }
        }
        task.run();
    }

    public synchronized void hold() {
        held = true;
    }

    public void release() {
        List<Runnable> tasks;
        synchronized (this) {
            held = false;
            tasks = List.copyOf(pending);
            pending.clear();
        }
        tasks.forEach(Runnable::run);
    }
}
