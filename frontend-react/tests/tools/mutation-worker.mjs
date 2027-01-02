/** 由 run-page-mutations.mjs 启动：在同一个 Vitest 实例中依次检查每处改动。 */
import path from 'node:path';
import { createVitest } from 'vitest/node';

const vitest = await createVitest('test', { watch: false, project: 'pages', maxWorkers: 1, bail: 1, reporters: [{}] });
const specifications = await vitest.globTestSpecifications();

/** 返回第一个失败原因（第一行是用例名称），全部通过时返回空字符串；无法判断时返回 undefined。 */
const run = async (files) => {
  const { testModules: all, unhandledErrors } = await vitest.runTestSpecifications(files, false);
  // 返回值还包含以前运行过的其他文件
  const testModules = all.filter((item) => files.some((file) => file.moduleId === item.moduleId));
  for (const file of testModules) {
    const [test] = file.children.allTests('failed');
    if (test) return `${test.fullName}\n${test.result().errors[0].message}`;
    if (file.errors().length) return file.errors()[0].message;
  }
  if (testModules.length !== files.length) throw new Error('部分测试文件没有运行');
  // 上一次检查遗留的异步错误可能在这时才报告，不能当作结论
  return unhandledErrors.length ? undefined : '';
};

/** only 是要单独运行的用例名称；不传时运行文件中的全部用例。 */
const check = async ({ tests, mutant, only }) => {
  if (only) {
    const names = only.map((name) => name.replaceAll(' > ', ' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    vitest.setGlobalTestNamePattern(new RegExp(`^(${names.join('|')})$`));
  } else {
    vitest.resetGlobalTestNamePattern();
  }
  const changed = [process.env.PAGE_MUTANT, mutant].filter(Boolean).map((item) => path.resolve(item.split('#')[0]));
  process.env.PAGE_MUTANT = mutant;
  changed.forEach((file) => vitest.invalidateFile(file));
  const wanted = tests.map((file) => path.resolve(file));
  const files = specifications.filter((item) => wanted.includes(item.moduleId));
  if (files.length !== tests.length) throw new Error(`没有找到测试文件：${tests.join('、')}`);
  // 逐个运行，发现后不再运行其余文件
  for (const file of files) {
    let reason;
    for (let attempt = 0; reason === undefined && attempt < 3; attempt++) reason = await run([file]);
    // 连续三次没有失败用例却有未处理的错误，说明错误由这处改动引起
    if (reason !== '') return reason ?? '未处理的错误';
  }
  return '';
};

// 检查工具自身出错时必须上报，否则主进程会一直等待
process.on('message', (task) =>
  check(task).then(
    (reason) => process.send({ reason }),
    (error) => process.send({ error: error.stack })
  )
);
process.on('disconnect', () => process.exit());
