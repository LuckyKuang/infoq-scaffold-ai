import NProgress from 'nprogress';
import { afterAll, afterEach, beforeEach, vi } from 'vitest';
import { installBrowser, stubBrowser } from './browser';

installBrowser();

const { backend } = await import('./backend');
const { closeApp, warnings } = await import('./app');

// 改坏检查只需要知道有没有用例失败，首个失败后跳过其余用例
if (process.env.PAGE_MUTANT) {
  let failed = false;
  beforeEach(({ skip }) => void (failed && skip()));
  afterEach(({ task }) => void (failed ||= task.result?.state === 'fail'));
}

/** Ant Design 的 AutoComplete 读取自定义输入框的 ref，React 19 会提示，与项目代码无关。 */
const THIRD_PARTY = 'Accessing element.ref was removed in React 19';

/** React、Ant Design 和 jsdom 都通过控制台报告用法错误。 */
const record = (...args: unknown[]) => {
  const [format, ...values] = args.map((item) => (item instanceof Error ? item.message : String(item)));
  const text = values.reduce((message, value) => message.replace(/%[sodO]/, value), format);
  if (text.startsWith(THIRD_PARTY)) return;
  // 页面出错时由 ErrorBoundary 记录，用例会直接看到错误页
  warnings.push(text.split('\n')[0].slice(0, 300));
};

/** 顶部进度条用定时器播放动画。测试中不需要动画；环境销毁前等已排队的步骤执行完，否则它们会访问已不存在的页面。 */
NProgress.configure({ speed: 0 });
afterAll(async () => {
  NProgress.done();
  // 定时器按先后顺序触发，等待的步数不少于进度条排队的步数即可
  for (let step = 0; step < 20; step++) await new Promise((resolve) => setTimeout(resolve, 0));
});

let day = 0;
beforeEach(() => {
  // 只固定日期：导出文件名等结果可预期，各用例的提交也不会被 500 毫秒内重复提交的保护误伤
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 1 + day++, 8) });
  vi.spyOn(console, 'error').mockImplementation(record);
  vi.spyOn(console, 'warn').mockImplementation(record);
  stubBrowser();
  backend.install();
});

afterEach(async () => {
  await closeApp();
  const problems = [...backend.unexpected().map((request) => `不应发出的请求：${request}`), ...warnings.map((warning) => `控制台警告：${warning}`)];
  backend.reset();
  warnings.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (problems.length) throw new Error(problems.join('\n'));
});
