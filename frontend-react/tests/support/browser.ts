import { afterEach, vi } from 'vitest';

/** jsdom 没有实现或没有布局结果的浏览器能力，以及对下载、跳转和长连接的记录。 */
export const navigations: string[] = [];
export const downloads: { name: string; blob: Blob }[] = [];
export const connections: FakeConnection[] = [];

/** Node 与 jsdom 都提供 localStorage，实现不一致；统一使用内存实现。 */
const createMemoryStorage = () => {
  const state = new Map<string, string>();
  return {
    getItem: (key: string) => (state.has(key) ? state.get(key)! : null),
    setItem: (key: string, value: string) => void state.set(key, String(value)),
    removeItem: (key: string) => void state.delete(key),
    clear: () => state.clear()
  };
};

class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

/** SSE 和 WebSocket 连接；测试通过 push 模拟服务端消息。 */
class FakeConnection extends EventTarget {
  static OPEN = 1;
  static CLOSED = 2;
  readyState = 1;
  closed = false;
  sent: string[] = [];
  onopen?: () => void;
  onerror?: (event: Event) => void;
  onmessage?: (event: MessageEvent) => void;
  onclose?: (event: { code: number }) => void;
  constructor(readonly url: string | URL) {
    super();
    connections.push(this);
    queueMicrotask(() => this.onopen?.());
  }
  send(data: string) {
    this.sent.push(data);
  }
  push(data: unknown) {
    const event = new MessageEvent('message', { data: typeof data === 'string' ? data : JSON.stringify(data) });
    this.onmessage?.(event);
    this.dispatchEvent(event);
  }
  close() {
    this.closed = true;
  }
}

const recordedLocation = (location: Location) =>
  // jsdom 的 location 方法不可改写，因此代理一个空对象
  new Proxy({} as Location, {
    get(_target, key) {
      if (key === 'assign' || key === 'replace') return (url: string) => navigations.push(url);
      if (key === 'reload') return () => navigations.push('reload');
      const value = Reflect.get(location, key, location);
      return typeof value === 'function' ? value.bind(location) : value;
    },
    set: (_target, key, value) => Reflect.set(location, key, value, location)
  });

const realLocation = window.location;
const frames = new Set<number>();
const blobs = new Map<string, Blob>();

export const installBrowser = () => {
  for (const name of ['localStorage', 'sessionStorage']) {
    Object.defineProperty(window, name, { value: createMemoryStorage(), configurable: true });
  }
  Object.assign(globalThis, { ResizeObserver: Observer, IntersectionObserver: Observer });
  // 动画帧不需要等待屏幕刷新
  window.requestAnimationFrame = (callback) => {
    const id = window.setTimeout(() => {
      frames.delete(id);
      callback(performance.now());
    });
    frames.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  // jsdom 不绘图；图表内容通过图表实例的配置检查
  const brush = new Proxy({} as Record<PropertyKey, unknown>, {
    get: (drawn, key) => (key === 'measureText' ? (text: string) => ({ width: text.length * 8 }) : (drawn[key] ?? (() => ({ addColorStop() {} }))))
  });
  HTMLCanvasElement.prototype.getContext = (() => brush) as never;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  window.scrollTo = () => {};
  const match = (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {}
  });
  window.matchMedia = match as never;
  URL.createObjectURL = (blob: Blob) => {
    const url = `blob:test/${blobs.size}`;
    blobs.set(url, blob);
    return url;
  };
  URL.revokeObjectURL = () => {};
  // jsdom 不支持读取伪元素的样式；其余样式只有行内声明
  const computed = window.getComputedStyle.bind(window);
  window.getComputedStyle = (element) => computed(element);
  const dispatch = HTMLAnchorElement.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent = function (event: Event) {
    if (!this.download) return dispatch.call(this, event);
    downloads.push({ name: this.download, blob: blobs.get(this.href)! });
    return true;
  };
};

export const stubBrowser = () => {
  vi.stubGlobal('location', recordedLocation(realLocation));
  vi.stubGlobal('open', (url: string) => void navigations.push(url));
  vi.stubGlobal('EventSource', FakeConnection);
  vi.stubGlobal('WebSocket', FakeConnection);
};

afterEach(() => {
  // 滚动等动画不延续到下一个用例
  frames.forEach((id) => window.clearTimeout(id));
  frames.clear();
  navigations.length = downloads.length = connections.length = 0;
  blobs.clear();
  localStorage.clear();
  sessionStorage.clear();
});
