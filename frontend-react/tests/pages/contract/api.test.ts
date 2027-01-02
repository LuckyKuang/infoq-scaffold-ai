import { open } from '../../support/app';
import { backend, endpointOf } from '../../support/backend';

const modules = import.meta.glob<Record<string, unknown>>('../../../src/api/**/*.ts', { eager: true });
const functions = Object.entries(modules).flatMap(([file, module]) =>
  Object.entries({ ...module, ...(module.default as object) })
    .filter((entry): entry is [string, (...args: unknown[]) => Promise<unknown>] => typeof entry[1] === 'function')
    .map(([name, call]) => ({ name: `${file.replace(/.*\/api\//, '').replace(/(\/index)?\.ts$/, '')} ${name}`, call }))
);

// 浏览器会话接口需要先取得防伪令牌，在 session/app.test.ts 中检查；guards 只检查应答内容
const requests = functions.filter(({ name }) => !/browserSession|guards/i.test(name));

it.each(requests)('$name 调用的接口在后端存在', async ({ name, call }) => {
  await open(() => null);
  for (const method of ['GET', 'POST', 'PUT', 'DELETE']) backend.on(`${method} /.*`);
  backend.forget();

  await call(
    ...Array.from({ length: Math.max(call.length, 1) }, () => (name.endsWith('deleteMessages') ? ['1'] : name.endsWith(' register') ? {} : '1'))
  );

  const calls = backend.calls();
  expect(calls).toHaveLength(1);
  expect(endpointOf(calls[0].method, calls[0].path), `${calls[0].method} ${calls[0].path}`).toBeDefined();
});
