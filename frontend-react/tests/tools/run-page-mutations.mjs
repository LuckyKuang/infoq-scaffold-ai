/**
 * 逐处改坏页面并运行对应的页面测试，列出没有被发现的改动。页面源文件不会被修改。
 *
 *   pnpm run test:mutation                      全部页面，每页抽取 20 处
 *   pnpm run test:mutation system/user login    只检查路径包含这些文字的页面，检查全部改动
 *   pnpm run test:mutation src/utils/request.ts --tests=session   检查其他源文件时，写出完整路径和相关测试
 *   可选：--sample=N 每页抽取 N 处；--jobs=N 同时运行的数量；--min=90 任一页面检出率低于该值时以失败退出；--verbose 列出发现改动的用例
 */
import { fork } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONTROL, findMutants } from './page-mutants.ts';

const root = path.resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2).filter((item) => item !== '--');
const options = Object.fromEntries(args.filter((item) => item.startsWith('--')).map((item) => item.slice(2).split('=')));
const filters = args.filter((item) => !item.startsWith('--'));
const sample = Number(options.sample ?? (filters.length ? Infinity : 20));
const jobs = Number(options.jobs ?? Math.max(1, Math.floor(os.availableParallelism() * 0.6)));
const minimum = Number(options.min ?? 0);

/** 超过原始代码耗时的这个倍数仍未结束，才认为改动造成了死循环。 */
const TIMEOUT_FACTOR = 5;
const MIN_TIMEOUT = 30_000;
const STUCK = '用例没有结束';

const list = (directory, extension) =>
  fs
    .readdirSync(path.join(root, directory), { recursive: true })
    .map((file) => `${directory}/${file}`)
    .filter((file) => file.endsWith(extension))
    .sort();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

/** 测试文件直接或间接引入的页面与组件。 */
const reach = (file, seen = new Set()) => {
  for (const [, name] of read(file).matchAll(/from '(@\/[^']+|\.[^']+)'/g)) {
    const base = name.startsWith('@/') ? `src/${name.slice(2)}` : path.posix.join(path.posix.dirname(file), name);
    const target = [`${base}.tsx`, `${base}/index.tsx`].find((item) => fs.existsSync(path.join(root, item)));
    if (target && !seen.has(target)) {
      seen.add(target);
      reach(target, seen);
    }
  }
  return seen;
};

/** 常驻的测试进程：启动一次，依次运行收到的检查，返回失败原因，全部通过时为空字符串。 */
const startWorker = () => {
  const start = () => fork(path.join(import.meta.dirname, 'mutation-worker.mjs'), { cwd: root, env: { ...process.env, CI: '1', PAGE_MUTANT: '' } });
  let child = start();
  return {
    stop: () => child.kill(),
    failure: (tests, mutant = '', limit = 300_000) =>
      new Promise((resolve, reject) => {
        const finish = (settle, value) => {
          clearTimeout(timer);
          child.removeAllListeners('exit').removeAllListeners('message');
          settle(value);
        };
        // 改动可能造成死循环，用例自身的超时无法中断，只能换一个进程
        const timer = setTimeout(() => {
          const stuck = child;
          finish(mutant ? resolve : reject, mutant ? STUCK : new Error(`测试没有结束：${tests.join('、')}`));
          stuck.kill('SIGKILL');
          child = start();
        }, limit);
        child.once('exit', () => finish(reject, new Error('测试进程意外退出')));
        child.once('message', ({ reason, error }) => (error ? finish(reject, new Error(error)) : finish(resolve, reason)));
        child.send({ tests, mutant });
      })
  };
};
const workers = Array.from({ length: jobs }, startWorker);

const inParallel = async (items, work) => {
  let next = 0;
  await Promise.all(
    workers.map(async (worker) => {
      while (next < items.length) await work(items[next++], worker);
    })
  );
};

const testFiles = [...list('tests/pages', '.test.ts'), ...list('tests/pages', '.test.tsx')]
  .filter((file) => !options.tests || options.tests.split(',').some((text) => file.includes(text)))
  .map((file) => [file, reach(file)]);
const pages = [
  ...list('src', '.tsx').filter((file) => !filters.length || filters.some((text) => file.includes(text))),
  ...filters.filter((file) => file.endsWith('.ts'))
]
  .map((file) => ({
    file,
    tests: testFiles.filter(([, files]) => options.tests || files.has(file)).map(([name]) => name),
    // 固定顺序抽样：同一份代码每次检查相同的改动
    mutants: findMutants(read(file))
      .map((mutant, index) => ({ ...mutant, index }))
      .sort((a, b) => ((a.index * 7919) % 10007) - ((b.index * 7919) % 10007))
      .slice(0, sample)
  }))
  .filter((page) => page.mutants.length);

const stop = () => workers.forEach((worker) => worker.stop());
process.on('unhandledRejection', (error) => fail(error.message));
process.on('uncaughtException', (error) => fail(error.message));
const fail = (message) => {
  console.error(message);
  stop();
  process.exit(1);
};

// 两项前提：原始代码全部通过；页面直接报错时测试必须失败。否则检出率没有意义
const covered = pages.filter((page) => page.tests.length);
if (!covered.length) fail('没有找到对应的页面测试');
const broken = [];
const durations = new Map();
await inParallel([...new Set(covered.flatMap((page) => page.tests))], async (file, worker) => {
  // 第一次包含编译，第二次才是检查改动时的耗时
  await worker.failure([file]);
  const started = Date.now();
  const reason = await worker.failure([file]);
  durations.set(file, Date.now() - started);
  if (reason) broken.push(`${file}（${reason}）`);
});
if (broken.length) fail(`这些测试在未改动的代码上没有通过，请先修复：${broken.join('、')}`);
const unopened = [];
await inParallel(covered, async (page, worker) => {
  if (!(await worker.failure(page.tests, `${page.file}#${CONTROL}`))) unopened.push(page.file);
});
if (unopened.length) fail(`测试没有真正打开这些页面：${unopened.join('、')}`);

await inParallel(
  covered.flatMap((page) => page.mutants.map((mutant) => ({ page, mutant }))),
  async ({ page, mutant }, worker) => {
    const usual = page.tests.reduce((sum, file) => sum + durations.get(file), 0);
    mutant.reason = await worker.failure(page.tests, `${page.file}#${mutant.index}`, Math.max(MIN_TIMEOUT, usual * TIMEOUT_FACTOR));
  }
);
stop();

let total = 0;
let stuck = 0;
let detected = 0;
for (const { file, mutants } of covered) {
  const missed = mutants.filter((mutant) => !mutant.reason).sort((a, b) => a.line - b.line);
  const rate = (100 * (mutants.length - missed.length)) / mutants.length;
  total += mutants.length;
  const loops = mutants.filter((mutant) => mutant.reason === STUCK);
  stuck += loops.length;
  detected += mutants.length - missed.length;
  if (rate < minimum) process.exitCode = 1;
  console.log(`${file.replace('src/', '')}  ${mutants.length - missed.length}/${mutants.length}  ${rate.toFixed(1)}%`);
  if ('verbose' in options) {
    for (const { line, kind, reason } of mutants.filter((mutant) => mutant.reason))
      console.log(`    发现 第 ${line} 行 ${kind}: ${reason.replace(/\s+/g, ' ').slice(0, 160)}`);
  }
  for (const { line, kind, original } of loops) console.log(`    超时 第 ${line} 行 ${kind}: ${original.slice(0, 110)}`);
  for (const mutant of missed) console.log(`    未发现 第 ${mutant.line} 行 ${mutant.kind}: ${mutant.original.slice(0, 110)}`);
}
const untested = pages.filter((page) => !page.tests.length).map((page) => page.file.replace('src/', ''));
if (untested.length) console.log(`没有页面测试：${untested.join('、')}`);
console.log(`共改坏 ${total} 处，发现 ${detected} 处（其中 ${stuck} 处因用例无法结束而判定），检出率 ${((100 * detected) / total).toFixed(1)}%`);
