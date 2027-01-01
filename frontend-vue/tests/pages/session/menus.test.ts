import { dynamicRoutes } from '@/router';
import { usePermissionStore } from '@/store/modules/permission';
import { currentPath, router, serveSession, startApp } from '../../support/app';
import { backend, ok, page } from '../../support/backend';
import { messages, settle } from '../../support/screen';

const Layout = 'Layout';
const ParentView = 'ParentView';
const menu = (name: string, path: string, component: string | undefined, title: string, options: object = {}) => ({
  name,
  path,
  component,
  hidden: false,
  meta: { title, icon: 'system' },
  ...options
});
const directory = (name: string, path: string, title: string, children: unknown[], options: object = {}) =>
  menu(name, path, Layout, title, { redirect: 'noRedirect', alwaysShow: true, children, ...options });
const post = () => menu('Post', 'post', 'system/post/index', '岗位管理');

const openWith = (menus: unknown[], at: string) => {
  serveSession({ menus });
  return startApp(at);
};

describe('动态菜单与路由', () => {
  beforeEach(() => {
    backend
      .on('GET /system/message/list', page([]))
      .on('GET /system/message/unread-count', ok(0))
      .on('GET /system/post/list', page([]))
      .on('GET /system/post/deptTree', ok([]));
  });

  it('访问目录时进入第一个子菜单', async () => {
    const docs = { ...directory('Docs', '/docs', '文档', [post(), menu('Notice', 'notice', 'system/notice/index', '通知')]), component: undefined };

    await openWith([docs], '/docs');

    expect(currentPath()).toBe('/docs/post');
  });

  it('多级目录下的页面可以直接访问，访问中间目录时进入其第一个子菜单', async () => {
    const menus = [directory('System', '/system', '系统管理', [menu('Org', 'org', ParentView, '组织', { children: [post()] })])];

    const screen = await openWith(menus, '/system/org/post');
    expect(screen.has('新增')).toBe(true);
    await router.push('/system/org');
    await settle();

    expect(currentPath()).toBe('/system/org/post');
  });

  it('三级目录逐层拼接地址', async () => {
    const inner = menu('Inner', 'inner', ParentView, '内层', { children: [post()] });
    const menus = [directory('System', '/system', '系统管理', [menu('Org', 'org', ParentView, '组织', { children: [inner] })])];

    await openWith(menus, '/system/org/inner');

    expect(currentPath()).toBe('/system/org/inner/post');
  });

  it('前端没有对应页面的菜单不影响其他菜单', async () => {
    const menus = [directory('System', '/system', '系统管理', [post(), menu('Lost', 'lost', 'system/lost/index', '缺失页面')])];

    const screen = await openWith(menus, '/system/post');

    expect(screen.has('新增')).toBe(true);
    expect(screen.text()).toContain('缺失页面');
  });

  it('外部链接只显示在菜单中，不注册为页面', async () => {
    const link = menu('Site', 'https://example.com', Layout, '官网', { meta: { title: '官网', icon: 'guide', link: 'https://example.com' } });

    const screen = await openWith([link, directory('System', '/system', '系统管理', [post()])], '/index');

    expect(router.getRoutes().some((route) => route.path.includes('example.com'))).toBe(false);
    const anchor = [...document.querySelectorAll('.sidebar-container a')].find((element) => element.textContent?.includes('官网'));
    expect(anchor?.getAttribute('href')).toBe('https://example.com');
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(screen.text()).toContain('系统管理');
  });

  it('路由名称重复时提醒，否则其中一个页面会无法访问', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const menus = [directory('System', '/system', '系统管理', [post(), menu('Post', 'post2', 'system/post/index', '岗位副本')])];

    await openWith(menus, '/index');

    expect(error).toHaveBeenCalledWith('路由名称: [Post] 重复, 会造成 404');
    expect(messages()).toEqual(['路由名称重复']);
  });

  it('加载菜单期间退出登录时，晚到的菜单不再生效', async () => {
    let finish = (_: unknown) => {};
    serveSession();
    backend.on('GET /system/menu/getRouters', () => new Promise((resolve) => (finish = resolve)));
    void startApp('/index');
    await vi.waitFor(() => expect(backend.calls('GET /system/menu/getRouters')).toHaveLength(1));

    usePermissionStore().resetRoutes();
    finish(ok([directory('System', '/system', '系统管理', [post()])]));
    await settle();

    expect(router.hasRoute('Post')).toBe(false);
  });

  describe('前端按权限或角色启用的页面', () => {
    const extra = [
      { path: '/by-permission', name: 'ByPermission', permissions: ['demo:view'], component: { render: () => null } },
      { path: '/by-role', name: 'ByRole', roles: ['auditor'], component: { render: () => null } },
      { path: '/open', name: 'Open', component: { render: () => null } }
    ];
    beforeEach(() => void dynamicRoutes.push(...(extra as never[])));
    afterEach(() => void (dynamicRoutes.length = 0));

    it.each([
      [['demo:view'], ['common'], ['ByPermission']],
      [['other'], ['auditor'], ['ByRole']],
      [['other'], ['common'], []],
      [['*:*:*'], ['common'], ['ByPermission']]
    ])('权限 %j、角色 %j 可以访问 %j', async (permissions, roles, names) => {
      serveSession({ permissions, roles });

      await startApp('/index');

      expect(extra.map((route) => route.name).filter((name) => router.hasRoute(name))).toEqual(names);
    });
  });
});
