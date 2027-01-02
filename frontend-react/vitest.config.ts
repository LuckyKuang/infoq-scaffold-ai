import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { pageMutants } from './tests/tools/page-mutants';

const common = {
  environment: 'jsdom',
  globals: true,
  mockReset: true,
  clearMocks: true,
  restoreMocks: true,
  css: false
} as const;
const resolve = { alias: { '@': path.resolve(import.meta.dirname, './src') } };

export default defineConfig({
  test: {
    // 接口失败和会话失效已由请求层处理，校验不通过由表单展示；其他未处理异常一律视为失败
    onUnhandledError(error) {
      const { notified, status, errorFields } = error as { notified?: boolean; status?: number; errorFields?: unknown };
      return !notified && status !== 401 && !errorFields;
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      reportsDirectory: './coverage',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/types/**/*.d.ts'],
      thresholds: {
        lines: 45,
        functions: 38,
        branches: 44,
        statements: 46
      }
    },
    projects: [
      {
        resolve,
        plugins: [react()],
        test: {
          ...common,
          name: 'unit',
          setupFiles: ['./tests/setup.ts'],
          // Ant Design-heavy jsdom cases become flaky under worker contention.
          maxWorkers: 1,
          include: ['tests/**/*.test.{ts,tsx}'],
          exclude: ['node_modules', 'dist', 'coverage', 'tests/pages/session/**']
        }
      },
      {
        resolve,
        plugins: [pageMutants(), react()],
        test: {
          ...common,
          name: 'pages',
          setupFiles: ['./tests/support/setup.ts'],
          // 每个文件首次打开整个应用时需要编译全部页面
          testTimeout: 20_000,
          include: ['tests/pages/session/**/*.test.{ts,tsx}']
        }
      }
    ]
  }
});
