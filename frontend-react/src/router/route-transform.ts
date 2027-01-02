import type { AppRoute } from '@/types/router';
import modal from '@/utils/modal';
import { isHttp } from '@/utils/validate';

/** 菜单的完整地址：外部网址保持不变，以 / 开头的地址不再拼接上级。 */
export const resolveAddress = (path: string, parent = '') =>
  isHttp(path) ? path : (path.startsWith('/') ? path : `${parent}/${path}`).replace(/\/+/g, '/').replace(/(.)\/$/, '$1');

/** 把接口返回的菜单转换为使用完整地址的树。 */
export const buildMenus = (routes: AppRoute[], parent?: string): AppRoute[] =>
  routes
    .filter((route) => route.path)
    .map((route) => {
      const path = resolveAddress(route.path, parent);
      const children = route.children && buildMenus(route.children, path);
      // 一级页面在接口中包有一层地址为 / 的目录，是否隐藏记录在这一层
      return path === '/' && children?.length === 1 ? { ...children[0], hidden: route.hidden } : { ...route, path, children };
    });

const flatten = (menus: AppRoute[]): AppRoute[] => menus.flatMap((menu) => [menu, ...flatten(menu.children ?? [])]);

/** 按完整地址查找菜单；地址重复时使用第一个，与侧栏一致。 */
export const indexMenus = (menus: AppRoute[]): Record<string, AppRoute> =>
  Object.fromEntries(
    flatten(menus)
      .reverse()
      .map((menu) => [menu.path, menu])
  );

/** 从一级菜单到指定菜单经过的各级菜单；没有找到时为空。 */
export const findMenuChain = (menus: AppRoute[], path: string): AppRoute[] => {
  for (const menu of menus) {
    if (menu.path === path) return [menu];
    const chain = findMenuChain(menu.children ?? [], path);
    if (chain.length) return [menu, ...chain];
  }
  return [];
};

const repeated = (values: string[]) => new Set(values.filter((value, index) => values.indexOf(value) < index));

/** 菜单重名或地址重复时提示管理员修正；其余菜单照常使用。 */
export const reportRouteConflicts = (menus: AppRoute[]) => {
  const all = flatten(menus);
  const conflicts = [
    ...[...repeated(all.map((menu) => menu.path))].map((path) => `重复路由路径: ${path}`),
    ...[...repeated(all.flatMap((menu) => menu.name || []))].map((name) => `重复路由名称: ${name}`)
  ];
  if (conflicts.length) modal.notifyWarning({ title: '菜单路由冲突', description: conflicts.join('；') });
};
