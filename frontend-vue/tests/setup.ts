/** 不需要界面的用例：提供可控的本地存储，用例之间互不影响。 */
const createMemoryStorage = () => {
  const state = new Map<string, string>();
  return {
    getItem: (key: string) => state.get(key) ?? null,
    setItem: (key: string, value: string) => void state.set(key, String(value)),
    removeItem: (key: string) => void state.delete(key),
    clear: () => state.clear()
  };
};

for (const name of ['localStorage', 'sessionStorage']) {
  Object.defineProperty(window, name, { value: createMemoryStorage(), configurable: true });
}

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
