import { describe, expect, it, vi } from 'vitest';
import type { AppRoute } from '@/types/router';
import { buildRouteComponentMap, filterAsyncRouter, reportRouteConflicts } from '@/router/route-transform';
import modal from '@/utils/modal';

describe('router/route-transform', () => {
  it('maps ParentView children when rewrite mode is enabled', () => {
    const routes: AppRoute[] = [
      {
        path: '/system',
        component: 'Layout',
        children: [
          {
            path: 'user',
            component: 'ParentView',
            children: [
              {
                path: 'index',
                component: 'system/user/index'
              }
            ]
          }
        ]
      }
    ];

    const output = filterAsyncRouter(routes, true);
    expect(output[0].children?.[0].path).toBe('user/index');
  });

  it('converts http path to InnerLink route', () => {
    const routes: AppRoute[] = [
      {
        path: 'https://infoq.cn',
        component: 'InnerLink',
        meta: {
          title: '外链'
        }
      }
    ];

    const output = filterAsyncRouter(routes);
    expect(output[0].component).toBe('InnerLink');
    expect(output[0].path.startsWith('/inner-link/')).toBe(true);
    expect(output[0].meta?.link).toBe('https://infoq.cn');
  });

  it('reports duplicate route names and paths without throwing', () => {
    const warning = vi.spyOn(modal, 'notifyWarning').mockReturnValue(undefined as never);

    reportRouteConflicts([
      { path: '/a', name: 'A' },
      { path: '/a', name: 'A-2' },
      { path: '/b', name: 'B', children: [{ path: '/b/c', name: 'A' }] }
    ]);

    expect(warning).toHaveBeenCalledExactlyOnceWith({ title: '菜单路由冲突', description: '重复路由路径: /a；重复路由名称: A' });
  });

  it('stays silent when routes are unique', () => {
    const warning = vi.spyOn(modal, 'notifyWarning').mockReturnValue(undefined as never);

    reportRouteConflicts([
      { path: '/a', name: 'A' },
      { path: '/b', name: 'B' }
    ]);

    expect(warning).not.toHaveBeenCalled();
  });

  it('builds path to component map', () => {
    const routes: AppRoute[] = [
      {
        path: '/system/user',
        component: 'system/user/index',
        meta: {
          title: '用户管理'
        }
      }
    ];

    const map = buildRouteComponentMap(routes);
    expect(map['/system/user'].component).toBe('system/user/index');
    expect(map['/system/user'].meta?.title).toBe('用户管理');
  });

  it('records first child path as redirect for component-less directory menus', () => {
    const routes: AppRoute[] = [
      {
        path: '/system',
        children: [
          {
            path: 'log',
            children: [{ path: 'operLog', component: 'monitor/operLog/index', meta: { title: '操作日志' } }]
          }
        ]
      }
    ];

    const map = buildRouteComponentMap(routes);
    expect(map['/system'].component).toBeUndefined();
    expect(map['/system'].redirect).toBe('/system/log');
    expect(map['/system/log'].redirect).toBe('/system/log/operLog');
  });

  it('records first child path as redirect for ParentView directory menus', () => {
    const routes: AppRoute[] = [
      {
        path: '/system',
        component: 'Layout',
        children: [
          {
            path: 'log',
            component: 'ParentView',
            children: [{ path: 'operLog', component: 'monitor/operLog/index', meta: { title: '操作日志' } }]
          }
        ]
      }
    ];

    const map = buildRouteComponentMap(routes);
    expect(map['/system/log'].component).toBe('ParentView');
    expect(map['/system/log'].redirect).toBe('/system/log/operLog');
  });
});
