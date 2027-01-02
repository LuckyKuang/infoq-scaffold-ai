import { useAppStore } from '@/store/modules/app';
import { currentPath } from '../../support/app';
import { backend, ok } from '../../support/backend';
import { navigations } from '../../support/browser';
import { settle } from '../../support/screen';
import { crumbs, directory, menu, menus, openShell, sidebar } from '../../support/shell';

const post = (more: object = {}) => menu('Post', 'post', 'system/post/index', '岗位管理', more);
const resize = async (width: number) => {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  window.dispatchEvent(new Event('resize'));
  await settle();
};
const collapsed = () => document.querySelector('.layout-shell')!.classList.contains('hideSidebar');

describe('左侧菜单', () => {
  it('按层级显示菜单，隐藏的详情页不显示，没有设置首页菜单时自动添加', async () => {
    await openShell();

    expect(await sidebar.tree()).toEqual([
      '首页',
      ['系统管理', '角色管理', '岗位管理', ['日志管理', '登录日志']],
      ['系统监控', '服务监控'],
      '项目官方网站',
      '帮助',
      '关于'
    ]);
  });

  it('后端已设置首页菜单时不重复添加', async () => {
    const home = menu('', '/', 'Layout', '', { meta: null, children: [menu('Index', 'index', 'index', '工作台')] });

    await openShell('/index', { menus: [home, menus[1]] });

    expect(await sidebar.tree()).toEqual(['工作台', ['系统监控', '服务监控']]);
    expect(crumbs()).toEqual(['工作台']);
  });

  it('隐藏的目录和一级页面不显示，仍可通过地址打开', async () => {
    const hiddenPage = menu('', '/', 'Layout', '', { meta: null, hidden: true, children: [menu('Post', 'post', 'system/post/index', '岗位管理')] });
    const hiddenDirectory = {
      ...directory('Monitor', '/monitor', '系统监控', [menu('Server', 'server', 'monitor/server/index', '服务监控')]),
      hidden: true
    };

    const screen = await openShell('/post', { menus: [hiddenPage, hiddenDirectory, menus[4]] });

    expect(await sidebar.tree()).toEqual(['首页', '关于']);
    expect(screen.has('新增')).toBe(true);
  });

  it.each([
    [['系统管理', '岗位管理'], '/system/post'],
    [['系统管理', '日志管理', '登录日志'], '/system/log/loginInfo'],
    [['关于'], '/about'],
    [['帮助'], '/help/example/com'],
    [['首页'], '/index']
  ])('点击 %j 进入 %s，并突出显示', async (path, address) => {
    await openShell('/monitor/server');

    await sidebar.open(...path);

    expect(currentPath()).toBe(address);
    expect(sidebar.active()).toBe(path.at(-1));
  });

  it('打开页面时展开它所在的各级目录，可以手动收起', async () => {
    await openShell('/system/log/loginInfo');
    expect(sidebar.opened()).toEqual(['系统管理', '日志管理']);

    document.querySelector<HTMLElement>('.sidebar-menu .ant-menu-submenu-open .ant-menu-submenu-open > .ant-menu-submenu-title')!.click();
    await settle();

    expect(sidebar.opened()).toEqual(['系统管理']);
  });

  it('打开详情页时突出显示它所属的菜单', async () => {
    await openShell('/system/role-auth/user/1');

    expect(sidebar.active()).toBe('角色管理');
    expect(sidebar.opened()).toEqual(['系统管理']);
  });

  it('一级和目录中的外部链接都在新窗口打开', async () => {
    const docs = menu('Docs', 'https://docs.example.com', 'Layout', '在线文档');
    await openShell('/index', { menus: [menus[2], directory('System', '/system', '系统管理', [docs, post()])] });

    await sidebar.open('项目官方网站');
    await sidebar.open('系统管理', '在线文档');

    expect(navigations).toEqual(['https://example.com', 'https://docs.example.com']);
    expect(currentPath()).toBe('/index');
    expect((await sidebar.tree()).at(-1)).toEqual(['系统管理', '在线文档', '岗位管理']);
  });

  it('打开带路由参数的菜单时附加参数', async () => {
    await openShell('/index', { menus: [directory('System', '/system', '系统管理', [post({ query: '{"status":"0"}' })])] });

    await sidebar.open('系统管理', '岗位管理');

    expect(currentPath()).toBe('/system/post?status=0');
  });

  it('某个菜单的路由参数格式错误时，所有菜单仍可使用', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const role = menu('Role', 'role', 'system/role/index', '角色管理');
    await openShell('/index', { menus: [directory('System', '/system', '系统管理', [post({ query: '{id:1}' }), role])] });

    await sidebar.open('系统管理', '岗位管理');

    expect(currentPath()).toBe('/system/post');
    expect(error).toHaveBeenCalledWith('菜单的路由参数不是 JSON：{id:1}');
  });

  it('地址重复的菜单只显示第一个', async () => {
    await openShell('/index', {
      menus: [directory('System', '/system', '系统管理', [post(), { ...post(), name: 'Copy', meta: { title: '岗位副本' } }])]
    });

    expect(await sidebar.tree()).toEqual(['首页', ['系统管理', '岗位管理']]);
  });

  it('目录中的页面全部隐藏时显示目录自身；没有地址的菜单忽略', async () => {
    const empty = directory('Empty', '/empty', '空目录', [post({ hidden: true }), menu('None', '', 'system/role/index', '没有地址')]);

    await openShell('/index', { menus: [empty] });

    expect(await sidebar.tree()).toEqual(['首页', '空目录']);
  });

  it('显示菜单图标', async () => {
    await openShell();

    expect(sidebar.find('项目官方网站').querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('guide');
  });

  describe('收起和展开', () => {
    it('点击按钮收起，刷新浏览器后保持', async () => {
      const screen = await openShell();
      expect([collapsed(), screen.find('.sidebar-title').textContent]).toEqual([false, 'InfoQ Admin']);

      await screen.click('收起侧栏');
      expect([collapsed(), screen.find('.sidebar-title')]).toEqual([true, undefined]);
      expect(screen.find('.sidebar-logo')).toBeDefined();

      const reopened = await openShell();
      expect(collapsed()).toBe(true);
      await reopened.click('展开侧栏');
      expect(collapsed()).toBe(false);
      await openShell();
      expect(collapsed()).toBe(false);
    });
  });

  it('收起再展开侧栏后，原来展开的目录保持展开', async () => {
    const screen = await openShell('/system/log/loginInfo');
    await sidebar.tree();
    const opened = sidebar.opened();
    expect(opened).toEqual(['系统管理', '日志管理', '系统监控']);

    await screen.click('收起侧栏');
    await screen.click('展开侧栏');

    expect(sidebar.opened()).toEqual(opened);
  });

  describe('窗口较窄时', () => {
    const width = window.innerWidth;
    afterEach(() => resize(width));
    const mask = () => document.querySelector('.layout-sider-mask');
    const isMobile = () => document.querySelector('.layout-shell')!.classList.contains('mobile');

    it('自动收起侧栏，展开后可以选择菜单，选择后或点击空白处收起', async () => {
      const screen = await openShell();
      await resize(991);
      expect([isMobile(), collapsed(), mask()]).toEqual([true, true, null]);
      // 空间不足，只保留用户菜单
      expect([screen.has('搜索'), screen.has('打开用户菜单')]).toEqual([false, true]);

      await screen.click('展开侧栏');
      expect(sidebar.element()!.style.width).toBe('216px');
      await screen.press('.layout-sider-mask');
      expect([collapsed(), mask()]).toEqual([true, null]);

      await screen.click('展开侧栏');
      await sidebar.open('关于');
      expect([currentPath(), collapsed()]).toEqual(['/about', true]);

      await resize(992);
      expect([isMobile(), collapsed(), screen.has('搜索')]).toEqual([false, false, true]);
    });

    it('展开后调整窗口大小不会自动收起；回到宽屏时恢复原来的选择', async () => {
      const screen = await openShell();
      await screen.click('收起侧栏');
      await resize(600);
      await screen.click('展开侧栏');

      await resize(500);
      expect(collapsed()).toBe(false);

      await resize(1200);
      expect(collapsed()).toBe(true);
      expect(useAppStore.getState().device).toBe('desktop');
    });

    it('打开侧栏时，当前页面所在的目录已经展开', async () => {
      await resize(600);
      const screen = await openShell('/system/log/loginInfo');

      await screen.click('展开侧栏');

      expect(sidebar.opened()).toEqual(['系统管理', '日志管理']);
    });

    it('离开主界面后不再响应窗口变化', async () => {
      const remove = vi.spyOn(window, 'removeEventListener');
      backend.on('GET /auth/code', ok({ captchaEnabled: false })).on('GET /auth/oauth/providers', ok([]));
      const screen = await openShell();

      await screen.chooseFrom('打开用户菜单', '退出登录');

      expect(remove).toHaveBeenCalledWith('resize', expect.any(Function));
    });
  });
});

describe('面包屑', () => {
  it.each([
    ['/index', ['首页']],
    ['/system/post', ['首页', '系统管理', '岗位管理']],
    ['/system/log/loginInfo', ['首页', '系统管理', '日志管理', '登录日志']],
    ['/system/role-auth/user/1', ['首页', '系统管理', '角色管理', '分配用户']],
    ['/about', ['首页', '关于']],
    ['/message-center', ['首页', '消息中心']],
    ['/nowhere', ['首页']]
  ])('%s 显示 %j', async (path, levels) => {
    await openShell(path);

    expect(crumbs()).toEqual(levels);
  });
});
