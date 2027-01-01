import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import AutoImport from 'unplugin-auto-import/vite';
import Components from 'unplugin-vue-components/vite';
import Icons from 'unplugin-icons/vite';
import IconsResolver from 'unplugin-icons/resolver';
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers';
import { pageMutants } from './tests/tools/page-mutants.ts';
import createSetupExtend from './vite/plugins/setup-extend.ts';
import { sharedResolve, sharedScssPreprocessorOptions } from './vite/shared.ts';

const css = { preprocessorOptions: { ...sharedScssPreprocessorOptions } };
const imports = ['vue', 'pinia', '@vueuse/core', 'vue-router'] as const;
const common = {
  environment: 'jsdom',
  globals: true,
  mockReset: true,
  clearMocks: true,
  restoreMocks: true,
  css: false
} as const;

export default defineConfig({
  test: {
    // 接口失败和会话失效已由拦截器处理，取消确认框也无需处理；其他未处理异常一律视为失败
    onUnhandledError(error) {
      const { notified, status, message } = error as { notified?: boolean; status?: number; message?: string };
      return !notified && status !== 401 && !/\bcancel$/.test(message ?? '');
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      reportsDirectory: './coverage',
      include: ['src/**/*.{ts,tsx,vue}'],
      exclude: ['src/assets/**', 'src/types/**/*.d.ts']
    },
    projects: [
      {
        css,
        resolve: sharedResolve,
        plugins: [
          vue(),
          AutoImport({
            imports: [...imports, { 'element-plus/es': ['ElMessage', 'ElMessageBox', 'ElNotification', 'ElLoading'] }],
            dts: false
          })
        ],
        test: {
          ...common,
          name: 'unit',
          setupFiles: ['./tests/setup.ts'],
          include: ['tests/**/*.test.ts'],
          exclude: ['node_modules', 'dist', 'coverage', 'tests/pages/**']
        }
      },
      {
        css,
        resolve: sharedResolve,
        // 与生产构建使用相同的自动导入，页面里用到的组件不需要也不允许在用例中替换
        plugins: [
          pageMutants(),
          vue(),
          AutoImport({ imports: [...imports], resolvers: [ElementPlusResolver({ importStyle: false })], dts: false }),
          Components({
            resolvers: [ElementPlusResolver({ importStyle: false }), IconsResolver({ enabledCollections: ['ep'] })],
            dts: false
          }),
          Icons({ compiler: 'vue3' }),
          // 页面名称用于标签页缓存和刷新
          createSetupExtend()
        ],
        test: {
          ...common,
          name: 'pages',
          setupFiles: ['./tests/support/setup.ts'],
          include: ['tests/pages/**/*.test.ts'],
          // 不内联时 async-validator 会按 CommonJS 加载，Element Plus 吞掉异常后所有表单校验都会“通过”
          server: { deps: { inline: ['element-plus'] } }
        }
      }
    ]
  }
});
