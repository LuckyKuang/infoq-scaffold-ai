import { matchPath } from 'react-router-dom';
import { create } from 'zustand';
import { getRouters } from '@/api/menu';
import { buildMenus, indexMenus, reportRouteConflicts, resolveAddress } from '@/router/route-transform';
import type { AppRoute } from '@/types/router';

const HOME: AppRoute = { path: '/index', component: 'index', meta: { title: '首页', icon: 'dashboard' } };
/** 不由后端菜单提供、也不显示在菜单中的页面。 */
const FIXED_PAGES: AppRoute[] = [
  { path: '/user/profile', component: 'system/user/profile/index', hidden: true, meta: { title: '个人中心', icon: 'user' } },
  { path: '/message-center', hidden: true, meta: { title: '消息中心', icon: 'message' } }
];

type PermissionState = {
  /** 侧栏、顶部导航、搜索和面包屑共用的菜单树，地址均为完整地址。 */
  menus: AppRoute[];
  /** 完整地址到菜单的对照，包含目录、隐藏的详情页和固定页面。 */
  pages: Record<string, AppRoute>;
  /** isCurrent 返回 false 时，说明等待期间会话已失效，丢弃收到的菜单。 */
  generateRoutes: (isCurrent: () => boolean) => Promise<void>;
  /** 当前地址对应的菜单；详情页的地址带有编号，按规则匹配。 */
  getPage: (address: string) => AppRoute | undefined;
};

export const usePermissionStore = create<PermissionState>((set, get) => ({
  menus: [],
  pages: {},
  generateRoutes: async (isCurrent) => {
    const { data } = await getRouters();
    if (!isCurrent()) return;
    if (!Array.isArray(data)) throw new Error('路由响应 data 必须是数组');
    const menus = buildMenus(data);
    reportRouteConflicts(menus);
    if (!indexMenus(menus)[HOME.path]) menus.unshift(HOME);
    set({ menus, pages: indexMenus([...menus, ...FIXED_PAGES]) });
  },
  getPage: (address) => {
    const { pages } = get();
    const path = resolveAddress(address);
    return pages[path] ?? Object.values(pages).find((page) => matchPath(page.path, path));
  }
}));
