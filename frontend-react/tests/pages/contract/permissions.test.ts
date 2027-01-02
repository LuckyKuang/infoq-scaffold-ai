import { readdirSync, readFileSync } from 'node:fs';
import { endpoints } from '../../support/backend';

/** 只控制页面显示、没有对应接口的权限：日志内容已随列表返回。 */
const DISPLAY_ONLY = ['monitor:operLog:query'];

it('页面使用的权限标识在后端都存在', () => {
  const known = new Set(endpoints.map((endpoint) => endpoint.permission));
  const used = readdirSync('src/pages', { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx'))
    .flatMap((file) => [...readFileSync(`src/pages/${file}`, 'utf8').matchAll(/'(\w+:\w+:\w+)'/g)].map(([, permission]) => permission));

  expect(used.length).toBeGreaterThan(100);
  expect([...new Set(used)].filter((permission) => !known.has(permission))).toEqual(DISPLAY_ONLY);
});
