import { open } from '../../support/app';
import { backend, endpointOf, endpoints } from '../../support/backend';

const modules = import.meta.glob<Record<string, unknown>>('../../../src/api/**/*.ts', { eager: true });
const functions = Object.entries(modules).flatMap(([file, module]) =>
  Object.entries({ ...module, ...(module.default as object) })
    .filter((entry): entry is [string, (...args: unknown[]) => Promise<unknown>] => typeof entry[1] === 'function')
    .map(([name, call]) => ({ name: `${file.replace(/.*\/api\//, '').replace(/(\/index)?\.ts$/, '')} ${name}`, call }))
);

// 浏览器会话接口需要先取得防伪令牌，在 session/browser-session.test.ts 中检查
const requests = functions.filter(({ name }) => !/BrowserSession/.test(name));

it.each(requests)('$name 调用的接口在后端存在', async ({ name, call }) => {
  await open({ render: () => null });
  for (const method of ['GET', 'POST', 'PUT', 'DELETE']) backend.on(`${method} /.*`);
  backend.guardedBy(endpoints.map((endpoint) => endpoint.permission));
  backend.forget();

  await call(
    ...Array.from({ length: Math.max(call.length, 1) }, () => (name.endsWith('deleteMessages') ? ['1'] : name.endsWith(' register') ? {} : '1'))
  );

  const calls = backend.calls();
  expect(calls).toHaveLength(1);
  expect(endpointOf(calls[0].method, calls[0].path), `${calls[0].method} ${calls[0].path}`).toBeDefined();
});
