import { config } from '@vue/test-utils';
import { ElMessage, ElMessageBox, ElNotification } from 'element-plus/es';
import { afterEach, beforeEach, vi } from 'vitest';
import { installBrowser, stubBrowser } from './browser';

installBrowser();
// 使用真实的过渡组件：对话框在离开动画结束后才通知页面已关闭。jsdom 没有样式，动画时长为零
config.global.stubs = { transition: false, 'transition-group': true };
// 只关闭校验库向控制台打印的重复信息，校验结果不受影响
Object.assign(globalThis, { ASYNC_VALIDATOR_NO_WARNING: 1 });

const { backend } = await import('./backend');
const { closeApp, warnings } = await import('./app');

// 改坏检查只需要知道有没有用例失败，首个失败后跳过其余用例
if (process.env.PAGE_MUTANT) {
  let failed = false;
  beforeEach(({ skip }) => void (failed && skip()));
  afterEach(({ task }) => void (failed ||= task.result?.state === 'fail'));
}

let day = 0;
beforeEach(() => {
  // 只固定日期：导出文件名等结果可预期，各用例的提交也不会被 500 毫秒内重复提交的保护误伤
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 1 + day++, 8) });
  stubBrowser();
  backend.install();
});

afterEach(() => {
  closeApp();
  ElMessage.closeAll();
  ElNotification.closeAll();
  ElMessageBox.close();
  document.body.innerHTML = '';
  const problems = [...backend.unexpected().map((request) => `不应发出的请求：${request}`), ...warnings.map((warning) => `Vue 警告：${warning}`)];
  backend.reset();
  warnings.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (problems.length) throw new Error(problems.join('\n'));
});
