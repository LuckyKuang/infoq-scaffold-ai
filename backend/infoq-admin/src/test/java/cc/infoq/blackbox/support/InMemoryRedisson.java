package cc.infoq.blackbox.support;

import io.netty.buffer.ByteBuf;
import org.redisson.api.BatchResult;
import org.redisson.api.RAtomicLong;
import org.redisson.api.RAtomicLongAsync;
import org.redisson.api.RBatch;
import org.redisson.api.RBucket;
import org.redisson.api.RBucketAsync;
import org.redisson.api.RBuckets;
import org.redisson.api.RFuture;
import org.redisson.api.RIdGenerator;
import org.redisson.api.RKeys;
import org.redisson.api.RList;
import org.redisson.api.RListAsync;
import org.redisson.api.RLocalCachedMap;
import org.redisson.api.RLock;
import org.redisson.api.RMap;
import org.redisson.api.RMapAsync;
import org.redisson.api.RMapCache;
import org.redisson.api.RRateLimiter;
import org.redisson.api.RSet;
import org.redisson.api.RSetAsync;
import org.redisson.api.RTopic;
import org.redisson.api.RateType;
import org.redisson.api.RedissonClient;
import org.redisson.api.listener.MessageListener;
import org.redisson.client.RedisException;
import org.redisson.client.codec.Codec;
import org.redisson.client.handler.State;
import org.redisson.misc.CompletableFutureWrapper;

import java.io.IOException;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * 单元测试使用的内存 Redisson。
 *
 * <p>与逐个 stub 的 Mockito mock 不同，它真正保存数据、执行 TTL，并让每个值经过真实 {@link Codec}
 * 编解码往返，因此“写入后能否读到”“是否过期”“能否序列化”都由行为决定，而不是由测试预设返回值决定。
 * 未实现的 Redisson 方法会直接抛出 {@link UnsupportedOperationException}，避免静默返回默认值造成假绿。
 */
public final class InMemoryRedisson {

    private static final long NO_EXPIRE = -1L;
    private static final long NO_KEY = -2L;

    private final Map<String, Entry> store = new ConcurrentHashMap<>();
    private final Map<String, LockState> locks = new ConcurrentHashMap<>();
    private final Map<String, List<Subscription>> subscriptions = new ConcurrentHashMap<>();
    private final Codec codec;
    private final RedissonClient client;
    private volatile long clockOffsetMillis;
    private volatile RuntimeException failure;
    private volatile String failingKeyPrefix;
    private volatile String heldLockPrefix;
    private volatile String expiredLockPrefix;

    public InMemoryRedisson(Codec codec) {
        this.codec = Objects.requireNonNull(codec, "codec");
        this.client = proxy(new ClientApi(), null, RedissonClient.class);
    }

    public RedissonClient client() {
        return client;
    }

    /** 清空全部数据、锁、订阅之外的状态，并恢复时钟与故障注入。订阅属于应用生命周期，不随用例清理。 */
    public void reset() {
        store.clear();
        locks.clear();
        clockOffsetMillis = 0L;
        recover();
    }

    /** 推进 Redis 侧时钟，用于验证 TTL，不需要真实等待。 */
    public void advance(Duration duration) {
        clockOffsetMillis += duration.toMillis();
    }

    /** 模拟 Redis 不可用：后续所有命令都会失败，直到 {@link #recover()}。 */
    public void failAllCommands() {
        failure = new RedisException("in-memory redis is unavailable");
    }

    /** 只让指定前缀的键失败，用于模拟流程中途依赖中断。 */
    public void failKeys(String prefix) {
        failingKeyPrefix = prefix;
    }

    /** 模拟其他节点持有指定前缀的锁：获取锁一律等待超时。 */
    public void holdLocks(String prefix) {
        heldLockPrefix = prefix;
    }

    /** 模拟锁在业务执行期间已超过租期，被 Redis 自动释放。 */
    public void expireLocks(String prefix) {
        expiredLockPrefix = prefix;
    }

    public void recover() {
        expiredLockPrefix = null;
        failure = null;
        failingKeyPrefix = null;
        heldLockPrefix = null;
    }

    public Set<String> keys() {
        return store.keySet().stream().filter(key -> live(key) != null)
            .collect(java.util.stream.Collectors.toCollection(java.util.TreeSet::new));
    }

    /** 当前仍被持有的分布式锁；业务结束后必须为空，否则同一对象要等锁过期才能再次操作。 */
    public List<String> heldLocks() {
        return locks.entrySet().stream().filter(entry -> entry.getValue().lock.isLocked()).map(Map.Entry::getKey).sorted().toList();
    }

    /** 与 Redis PTTL 语义一致：-2 表示 key 不存在，-1 表示永不过期。 */
    public long ttlMillis(String key) {
        Entry entry = live(key);
        if (entry == null) {
            return NO_KEY;
        }
        return entry.expireAt == NO_EXPIRE ? NO_EXPIRE : entry.expireAt - now();
    }

    private long now() {
        return System.currentTimeMillis() + clockOffsetMillis;
    }

    private Entry live(String key) {
        Entry entry = store.get(key);
        if (entry != null && entry.expireAt != NO_EXPIRE && entry.expireAt <= now()) {
            store.remove(key, entry);
            return null;
        }
        return entry;
    }

    private byte[] encode(Object value) {
        try {
            ByteBuf buffer = codec.getValueEncoder().encode(value);
            try {
                byte[] bytes = new byte[buffer.readableBytes()];
                buffer.readBytes(bytes);
                return bytes;
            } finally {
                buffer.release();
            }
        } catch (IOException e) {
            throw new IllegalStateException("redis value is not serializable: " + value.getClass(), e);
        }
    }

    private Object decode(byte[] bytes) {
        if (bytes == null) {
            return null;
        }
        ByteBuf buffer = io.netty.buffer.Unpooled.wrappedBuffer(bytes);
        try {
            return codec.getValueDecoder().decode(buffer, new State());
        } catch (IOException e) {
            throw new IllegalStateException("redis value is not deserializable", e);
        } finally {
            buffer.release();
        }
    }

    @SuppressWarnings("unchecked")
    private <T> T proxy(Object target, List<Runnable> batch, Class<?>... types) {
        return (T) Proxy.newProxyInstance(InMemoryRedisson.class.getClassLoader(), types,
            (self, method, args) -> dispatch(self, target, batch, method, args == null ? new Object[0] : args));
    }

    private Object dispatch(Object self, Object target, List<Runnable> batch, Method method, Object[] args) throws Throwable {
        if (method.getDeclaringClass() == Object.class) {
            return switch (method.getName()) {
                case "equals" -> self == args[0];
                case "hashCode" -> System.identityHashCode(self);
                default -> "InMemoryRedisson[" + target.getClass().getSimpleName() + "]";
            };
        }
        boolean async = RFuture.class.isAssignableFrom(method.getReturnType());
        String name = async && method.getName().endsWith("Async")
            ? method.getName().substring(0, method.getName().length() - "Async".length()) : method.getName();
        Method implementation = find(target.getClass(), name, args);
        if (implementation == null) {
            throw new UnsupportedOperationException("InMemoryRedisson does not implement " + method);
        }
        Callable<Object> command = () -> {
            if (failure != null && !(target instanceof ClientApi)) {
                throw failure;
            }
            if (failingKeyPrefix != null && target instanceof KeyApi key && key.getName().startsWith(failingKeyPrefix)) {
                throw new RedisException("in-memory redis rejects " + failingKeyPrefix);
            }
            return invoke(implementation, target, args);
        };
        if (!async) {
            return command.call();
        }
        CompletableFuture<Object> future = new CompletableFuture<>();
        Runnable execution = () -> {
            try {
                future.complete(command.call());
            } catch (Exception e) {
                future.completeExceptionally(e);
            }
        };
        if (batch == null) {
            execution.run();
        } else {
            batch.add(execution);
        }
        return new CompletableFutureWrapper<>(future);
    }

    private static Object invoke(Method implementation, Object target, Object[] args) throws Exception {
        try {
            return implementation.invoke(target, args);
        } catch (InvocationTargetException e) {
            if (e.getCause() instanceof Exception cause) {
                throw cause;
            }
            throw e;
        }
    }

    private static Method find(Class<?> type, String name, Object[] args) {
        for (Method candidate : type.getMethods()) {
            if (candidate.getDeclaringClass() == Object.class || !candidate.getName().equals(name)
                || candidate.getParameterCount() != args.length) {
                continue;
            }
            boolean matches = true;
            for (int i = 0; i < args.length && matches; i++) {
                Class<?> parameter = java.lang.invoke.MethodType.methodType(candidate.getParameterTypes()[i]).wrap().returnType();
                matches = args[i] == null || parameter.isInstance(args[i]);
            }
            if (matches) {
                candidate.setAccessible(true);
                return candidate;
            }
        }
        return null;
    }

    private static final class Entry {
        private final Object value;
        private volatile long expireAt = NO_EXPIRE;

        private Entry(Object value) {
            this.value = value;
        }
    }

    private record TimedValue(byte[] bytes, long expireAt) {
    }

    private record Subscription(int id, Class<?> type, MessageListener<Object> listener) {
    }

    private static final class LockState {
        private final ReentrantLock lock = new ReentrantLock();
    }

    public final class ClientApi {
        public Object getBucket(String name) {
            return proxy(new BucketApi(name), null, RBucket.class);
        }

        public Object getBuckets() {
            return proxy(new BucketsApi(), null, RBuckets.class);
        }

        public Object getSet(String name) {
            return proxy(new SetApi(name), null, RSet.class);
        }

        public Object getList(String name) {
            return proxy(new ListApi(name), null, RList.class);
        }

        public Object getMap(String name) {
            return proxy(new MapApi(name), null, RMap.class);
        }

        public Object getMapCache(String name) {
            return proxy(new MapApi(name), null, RMapCache.class);
        }

        public Object getLocalCachedMap(org.redisson.api.options.LocalCachedMapOptions<?, ?> options) {
            return proxy(new MapApi(((org.redisson.api.options.LocalCachedMapParams<?, ?>) options).getName()), null, RLocalCachedMap.class);
        }

        public Object getAtomicLong(String name) {
            return proxy(new AtomicLongApi(name), null, RAtomicLong.class);
        }

        public Object getIdGenerator(String name) {
            return proxy(new IdGeneratorApi(name), null, RIdGenerator.class);
        }

        public Object getRateLimiter(String name) {
            return proxy(new RateLimiterApi(name), null, RRateLimiter.class);
        }

        public Object getLock(String name) {
            return proxy(new LockApi(name), null, RLock.class);
        }

        public Object getTopic(String name) {
            return proxy(new TopicApi(name), null, RTopic.class);
        }

        public Object getKeys() {
            return proxy(new KeysApi(), null, RKeys.class);
        }

        public Object createBatch() {
            return proxy(new BatchApi(), null, RBatch.class);
        }

        public String getId() {
            return "in-memory-redisson";
        }

        public void shutdown() {
            store.clear();
        }
    }

    public final class BatchApi {
        private final List<Runnable> commands = new ArrayList<>();

        public Object getBucket(String name) {
            return proxy(new BucketApi(name), commands, RBucketAsync.class);
        }

        public Object getSet(String name) {
            return proxy(new SetApi(name), commands, RSetAsync.class);
        }

        public Object getMap(String name) {
            return proxy(new MapApi(name), commands, RMapAsync.class);
        }

        public Object getList(String name) {
            return proxy(new ListApi(name), commands, RListAsync.class);
        }

        public Object getAtomicLong(String name) {
            return proxy(new AtomicLongApi(name), commands, RAtomicLongAsync.class);
        }

        public Object execute() {
            List<Runnable> pending = List.copyOf(commands);
            commands.clear();
            pending.forEach(Runnable::run);
            return new BatchResult<>(List.of(), 0);
        }
    }

    public abstract class KeyApi {
        protected final String name;

        protected KeyApi(String name) {
            this.name = name;
        }

        public String getName() {
            return name;
        }

        public boolean isExists() {
            return live(name) != null;
        }

        public boolean delete() {
            boolean existed = live(name) != null;
            store.remove(name);
            return existed;
        }

        public boolean expire(Duration duration) {
            Entry entry = live(name);
            if (entry == null) {
                return false;
            }
            entry.expireAt = now() + duration.toMillis();
            return true;
        }

        public boolean expireIfGreater(Duration duration) {
            Entry entry = live(name);
            long target = now() + duration.toMillis();
            if (entry == null || entry.expireAt == NO_EXPIRE || entry.expireAt >= target) {
                return false;
            }
            entry.expireAt = target;
            return true;
        }

        public boolean expireIfNotSet(Duration duration) {
            Entry entry = live(name);
            if (entry == null || entry.expireAt != NO_EXPIRE) {
                return false;
            }
            entry.expireAt = now() + duration.toMillis();
            return true;
        }

        public boolean clearExpire() {
            Entry entry = live(name);
            if (entry == null || entry.expireAt == NO_EXPIRE) {
                return false;
            }
            entry.expireAt = NO_EXPIRE;
            return true;
        }

        public long remainTimeToLive() {
            return ttlMillis(name);
        }

        protected void write(Object value, Duration ttl) {
            Entry entry = new Entry(value);
            if (ttl != null) {
                entry.expireAt = now() + ttl.toMillis();
            }
            store.put(name, entry);
        }

        @SuppressWarnings("unchecked")
        protected <T> T data(java.util.function.Supplier<T> initial) {
            Entry entry = live(name);
            if (entry == null) {
                if (initial == null) {
                    return null;
                }
                entry = new Entry(initial.get());
                store.put(name, entry);
            }
            return (T) entry.value;
        }

        protected void dropWhenEmpty(boolean empty) {
            // 与 Redis 一致：集合类型的最后一个元素被删除后 key 随之消失
            if (empty) {
                store.remove(name);
            }
        }
    }

    public final class BucketApi extends KeyApi {
        private BucketApi(String name) {
            super(name);
        }

        public Object get() {
            return decode(this.<byte[]>data(null));
        }

        public void set(Object value) {
            set(value, (Duration) null);
        }

        public void set(Object value, Duration ttl) {
            if (value == null) {
                delete();
                return;
            }
            write(encode(value), ttl);
        }

        public void setAndKeepTTL(Object value) {
            Entry previous = live(name);
            write(encode(value), null);
            if (previous != null) {
                live(name).expireAt = previous.expireAt;
            }
        }

        public boolean setIfAbsent(Object value, Duration ttl) {
            synchronized (store) {
                if (live(name) != null) {
                    return false;
                }
                write(encode(value), ttl);
                return true;
            }
        }

        public boolean setIfExists(Object value, Duration ttl) {
            synchronized (store) {
                if (live(name) == null) {
                    return false;
                }
                write(encode(value), ttl);
                return true;
            }
        }

        public Object getAndDelete() {
            synchronized (store) {
                Object value = get();
                delete();
                return value;
            }
        }
    }

    public final class BucketsApi {
        public Map<String, Object> get(String... names) {
            Map<String, Object> result = new LinkedHashMap<>();
            for (String key : names) {
                Object value = new BucketApi(key).get();
                if (value != null) {
                    result.put(key, value);
                }
            }
            return result;
        }
    }

    public final class SetApi extends KeyApi {
        private SetApi(String name) {
            super(name);
        }

        private Set<String> elements(boolean create) {
            return this.<Set<String>>data(create ? () -> java.util.Collections.synchronizedSet(new LinkedHashSet<>()) : null);
        }

        public boolean add(Object value) {
            return elements(true).add(text(value));
        }

        public boolean addAll(Collection<?> values) {
            boolean changed = false;
            for (Object value : values) {
                changed |= add(value);
            }
            return changed;
        }

        public boolean removeAll(java.util.Collection<?> values) {
            boolean changed = false;
            for (Object value : values) {
                changed |= remove(value);
            }
            return changed;
        }

        public boolean remove(Object value) {
            Set<String> elements = elements(false);
            boolean removed = elements != null && elements.remove(text(value));
            dropWhenEmpty(elements != null && elements.isEmpty());
            return removed;
        }

        public boolean contains(Object value) {
            Set<String> elements = elements(false);
            return elements != null && elements.contains(text(value));
        }

        public Set<Object> readAll() {
            Set<String> elements = elements(false);
            Set<Object> result = new LinkedHashSet<>();
            if (elements != null) {
                List.copyOf(elements).forEach(element -> result.add(decode(element.getBytes(java.nio.charset.StandardCharsets.UTF_8))));
            }
            return result;
        }

        public int size() {
            return readAll().size();
        }

        public boolean isEmpty() {
            return readAll().isEmpty();
        }

        public Iterator<Object> iterator() {
            return readAll().iterator();
        }

        private String text(Object value) {
            return new String(encode(value), java.nio.charset.StandardCharsets.UTF_8);
        }
    }

    public final class ListApi extends KeyApi {
        private ListApi(String name) {
            super(name);
        }

        public boolean add(Object value) {
            return this.<List<byte[]>>data(() -> java.util.Collections.synchronizedList(new ArrayList<>())).add(encode(value));
        }

        public boolean addAll(Collection<?> values) {
            values.forEach(this::add);
            return !values.isEmpty();
        }

        public List<Object> readAll() {
            List<byte[]> values = data(null);
            return values == null ? List.of() : List.copyOf(values).stream().map(InMemoryRedisson.this::decode).toList();
        }

        public List<Object> range(int from, int to) {
            List<Object> values = readAll();
            int size = values.size();
            int start = Math.max(0, from < 0 ? size + from : from);
            int end = Math.min(size - 1, to < 0 ? size + to : to);
            return start > end ? List.of() : values.subList(start, end + 1);
        }

        public int size() {
            return readAll().size();
        }
    }

    public final class MapApi extends KeyApi {
        private MapApi(String name) {
            super(name);
        }

        private Map<Object, TimedValue> values(boolean create) {
            Map<Object, TimedValue> values = this.<Map<Object, TimedValue>>data(create ? ConcurrentHashMap::new : null);
            if (values == null) {
                return Map.of();
            }
            values.values().removeIf(value -> value.expireAt() != NO_EXPIRE && value.expireAt() <= now());
            return values;
        }

        public Object get(Object key) {
            TimedValue value = values(false).get(key);
            return value == null ? null : decode(value.bytes());
        }

        public Object put(Object key, Object value) {
            return put(key, value, 0L, TimeUnit.MILLISECONDS);
        }

        public Object put(Object key, Object value, long ttl, TimeUnit unit) {
            Object previous = get(key);
            values(true).put(key, new TimedValue(encode(value), ttl > 0 ? now() + unit.toMillis(ttl) : NO_EXPIRE));
            return previous;
        }

        public Object getWithTTLOnly(Object key) {
            return get(key);
        }

        public Object putIfAbsent(Object key, Object value, long ttl, TimeUnit unit, long idle, TimeUnit idleUnit) {
            Object previous = get(key);
            if (previous == null) {
                fastPut(key, value, ttl, unit, idle, idleUnit);
            }
            return previous;
        }

        public Object put(Object key, Object value, long ttl, TimeUnit unit, long idle, TimeUnit idleUnit) {
            Object previous = get(key);
            fastPut(key, value, ttl, unit, idle, idleUnit);
            return previous;
        }

        public boolean fastPut(Object key, Object value) {
            return put(key, value) == null;
        }

        public boolean fastPut(Object key, Object value, long ttl, TimeUnit unit, long idle, TimeUnit idleUnit) {
            long effective = ttl > 0 ? unit.toMillis(ttl) : idleUnit.toMillis(idle);
            return put(key, value, effective, TimeUnit.MILLISECONDS) == null;
        }

        public void putAll(Map<?, ?> entries) {
            entries.forEach(this::put);
        }

        public Object putIfAbsent(Object key, Object value) {
            Object previous = get(key);
            if (previous == null) {
                put(key, value);
            }
            return previous;
        }

        public Object remove(Object key) {
            Object previous = get(key);
            fastRemove(key);
            return previous;
        }

        public long fastRemove(Object... keys) {
            Map<Object, TimedValue> values = values(false);
            long removed = values.isEmpty() ? 0 : Arrays.stream(keys).filter(key -> values.remove(key) != null).count();
            dropWhenEmpty(live(name) != null && values.isEmpty());
            return removed;
        }

        public Map<Object, Object> getAll(Set<?> keys) {
            Map<Object, Object> result = new LinkedHashMap<>();
            for (Object key : keys) {
                Object value = get(key);
                if (value != null) {
                    result.put(key, value);
                }
            }
            return result;
        }

        public Map<Object, Object> readAllMap() {
            return getAll(keySet());
        }

        public Set<Object> keySet() {
            return new LinkedHashSet<>(values(false).keySet());
        }

        public Set<Object> readAllKeySet() {
            return keySet();
        }

        public Collection<Object> values() {
            return readAllMap().values();
        }

        public Set<Map.Entry<Object, Object>> entrySet() {
            return readAllMap().entrySet();
        }

        public boolean containsKey(Object key) {
            return values(false).containsKey(key);
        }

        public int size() {
            return values(false).size();
        }

        public boolean isEmpty() {
            return size() == 0;
        }

        public void clear() {
            delete();
        }

        public void setMaxSize(int maxSize) {
            // 容量淘汰属于 Redis 服务端行为，不在内存实现中模拟
        }
    }

    public class AtomicLongApi extends KeyApi {
        private AtomicLongApi(String name) {
            super(name);
        }

        public long get() {
            Long value = data(null);
            return value == null ? 0L : value;
        }

        public void set(long value) {
            write(value, null);
        }

        public long addAndGet(long delta) {
            synchronized (store) {
                Entry previous = live(name);
                long value = get() + delta;
                write(value, null);
                if (previous != null) {
                    live(name).expireAt = previous.expireAt;
                }
                return value;
            }
        }

        public long incrementAndGet() {
            return addAndGet(1);
        }

        public long decrementAndGet() {
            return addAndGet(-1);
        }
    }

    public final class IdGeneratorApi extends AtomicLongApi {
        private IdGeneratorApi(String name) {
            super(name);
        }

        public boolean tryInit(long value, long allocationSize) {
            if (isExists()) {
                return false;
            }
            set(value - 1);
            return true;
        }

        public long nextId() {
            return incrementAndGet();
        }
    }

    public final class RateLimiterApi extends KeyApi {
        private record Rate(long permits, Duration interval, List<Long> acquired) {
        }

        private RateLimiterApi(String name) {
            super(name);
        }

        public boolean trySetRate(RateType type, long rate, Duration interval) {
            if (isExists()) {
                return false;
            }
            write(new Rate(rate, interval, java.util.Collections.synchronizedList(new ArrayList<>())), null);
            return true;
        }

        public boolean tryAcquire() {
            synchronized (store) {
                Rate rate = requireRate();
                if (rate.acquired().size() >= rate.permits()) {
                    return false;
                }
                rate.acquired().add(now());
                return true;
            }
        }

        public long availablePermits() {
            Rate rate = requireRate();
            return rate.permits() - rate.acquired().size();
        }

        private Rate requireRate() {
            Rate rate = data(null);
            if (rate == null) {
                throw new RedisException("RateLimiter is not initialized");
            }
            rate.acquired().removeIf(time -> time <= now() - rate.interval().toMillis());
            return rate;
        }
    }

    public final class LockApi {
        private final String name;
        private final LockState state;

        private LockApi(String name) {
            this.name = name;
            this.state = locks.computeIfAbsent(name, key -> new LockState());
        }

        public String getName() {
            return name;
        }

        public boolean tryLock() {
            return !heldElsewhere() && state.lock.tryLock();
        }

        public boolean tryLock(long wait, long lease, TimeUnit unit) throws InterruptedException {
            return !heldElsewhere() && state.lock.tryLock(wait, unit);
        }

        private boolean heldElsewhere() {
            return heldLockPrefix != null && name.startsWith(heldLockPrefix);
        }

        public boolean isLocked() {
            return state.lock.isLocked();
        }

        public boolean isHeldByCurrentThread() {
            return (expiredLockPrefix == null || !name.startsWith(expiredLockPrefix)) && state.lock.isHeldByCurrentThread();
        }

        public void unlock() {
            state.lock.unlock();
        }
    }

    public final class TopicApi {
        private final String name;

        private TopicApi(String name) {
            this.name = name;
        }

        public long publish(Object message) {
            byte[] bytes = encode(message);
            List<Subscription> targets = subscriptions.getOrDefault(name, List.of());
            long delivered = 0;
            for (Subscription target : List.copyOf(targets)) {
                Object decoded = decode(bytes);
                if (target.type().isInstance(decoded)) {
                    target.listener().onMessage(name, decoded);
                    delivered++;
                }
            }
            return delivered;
        }

        @SuppressWarnings("unchecked")
        public int addListener(Class<?> type, MessageListener<?> listener) {
            List<Subscription> targets = subscriptions.computeIfAbsent(name, key -> new java.util.concurrent.CopyOnWriteArrayList<>());
            int id = targets.size() + 1;
            targets.add(new Subscription(id, type, (MessageListener<Object>) listener));
            return id;
        }

        public void removeListener(Integer... ids) {
            subscriptions.getOrDefault(name, new java.util.concurrent.CopyOnWriteArrayList<>()).removeIf(target -> List.of(ids).contains(target.id()));
        }
    }

    public final class KeysApi {
        public Stream<String> getKeysStream(org.redisson.api.options.KeysScanOptions options) {
            Pattern pattern = glob(((org.redisson.api.options.KeysScanParams) options).getPattern());
            return keys().stream().filter(key -> pattern.matcher(key).matches());
        }

        public long deleteByPattern(String value) {
            Pattern pattern = glob(value);
            return keys().stream().filter(key -> pattern.matcher(key).matches()).filter(key -> store.remove(key) != null).count();
        }

        public long countExists(String... names) {
            return Arrays.stream(names).filter(key -> live(key) != null).count();
        }

        private Pattern glob(String value) {
            return Pattern.compile(Pattern.quote(value).replace("*", "\\E.*\\Q").replace("?", "\\E.\\Q"));
        }
    }
}
