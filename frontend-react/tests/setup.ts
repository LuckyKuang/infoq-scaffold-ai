import '@testing-library/jest-dom/vitest';
import { afterAll } from 'vitest';

const createStorageMock = () => {
  let store: Record<string, string> = {};

  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    }
  };
};

Object.defineProperty(globalThis, 'localStorage', {
  value: createStorageMock(),
  writable: true
});

Object.defineProperty(globalThis, 'sessionStorage', {
  value: createStorageMock(),
  writable: true
});

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false
  })
});

const nativeGetComputedStyle = window.getComputedStyle.bind(window);
Object.defineProperty(window, 'getComputedStyle', {
  writable: true,
  value: (element: Element, pseudoElt?: string) => {
    if (pseudoElt) {
      return nativeGetComputedStyle(element);
    }
    return nativeGetComputedStyle(element);
  }
});

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

Object.defineProperty(globalThis, 'ResizeObserver', {
  value: ResizeObserverMock,
  writable: true
});

await import('@/lang');

// react-dom 的 scheduler 通过 setImmediate 执行已调度的渲染。若 jsdom 环境先于该回调
// 销毁，回调会因 window 不存在抛 ReferenceError，被 Vitest 记为 unhandled error（表现为
// "This error originated in <某个测试文件>" 的偶发失败）。在环境销毁前排空一次队列，
// 让待执行的渲染在 window 仍存在时完成，避免跨文件漂移。
afterAll(async () => {
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
});
