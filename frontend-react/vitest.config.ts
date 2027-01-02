import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { pageMutants } from './tests/tools/page-mutants.ts';

const common = {
  environment: 'jsdom',
  globals: true,
  mockReset: true,
  clearMocks: true,
  restoreMocks: true,
  css: false
} as const;
/** 登录、权限、用户、角色、菜单、部门、任务、邀请码和第三方登录：行和分支必须全部覆盖。 */
const core = [
  'src/api/{login,browser-session}.ts',
  'src/router/{AuthGuard,BackendRouteView}.tsx',
  'src/router/{public-routes,route-transform}.ts',
  'src/store/modules/{user,permission}.ts',
  'src/utils/{auth,auth-redirect,crypto,jsencrypt,permission,request}.ts',
  'src/pages/{login,register,forgot-password,oauth-callback}.tsx',
  'src/pages/monitor/job/**',
  'src/pages/system/{user,role,menu,dept,invite}/**'
];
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
      // main.tsx 只负责装配，由生产构建和浏览器冒烟测试检查
      exclude: ['src/main.tsx', 'src/types/**/*.d.ts'],
      // 与后端标准一致；只能提高，不能为通过而降低或增加排除项
      thresholds: {
        lines: 95,
        branches: 90,
        ...Object.fromEntries(core.map((files) => [files, { lines: 100, branches: 100 }]))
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
          exclude: ['node_modules', 'dist', 'coverage', 'tests/pages/*/*.test.{ts,tsx}']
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
          include: ['tests/pages/*/*.test.{ts,tsx}']
        }
      }
    ]
  }
});
