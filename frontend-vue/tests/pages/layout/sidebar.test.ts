import { useAppStore } from '@/store/modules/app';
import { currentPath, router } from '../../support/app';
import { settle } from '../../support/screen';
import { crumbs, directory, menu, menus, openShell, pressText, sidebar } from '../../support/shell';

const post = (more: object = {}) => menu('Post', 'post', 'system/post/index', '岗位管理', more);
const resize = async (width: number) => {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  window.dispatchEvent(new Event('resize'));
  await settle();
};
/** 侧栏是否已收起。 */
const collapsed = () => document.querySelector('.app-wrapper')!.classList.contains('hideSidebar');

describe('左侧菜单', () => {
  it('按层级显示菜单，隐藏的详情页不显示', async () => {
    await openShell();

    expect(sidebar.tree()).toEqual([
      '首页',
      ['系统管理', '角色管理', '岗位管理', ['日志管理', '登录日志']],
      ['系统监控', '服务监控'],
      '项目官方网站',
      '帮助',
      '关于'
    ]);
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

  it('打开详情页时突出显示它所属的菜单', async () => {
    await openShell('/system/role-auth/user/1');

    expect(sidebar.active()).toBe('角色管理');
  });

  it('外部链接在新窗口打开', async () => {
    await openShell();

    const link = sidebar.find('项目官方网站').closest('a')!;
    expect([link.getAttribute('href'), link.target, link.rel]).toEqual(['https://example.com', '_blank', 'noopener']);
  });

  it('目录中的外部链接同样在新窗口打开', async () => {
    const site = { ...menus[2] };
    await openShell('/index', { menus: [directory('System', '/system', '系统管理', [site, post()])] });

    expect(sidebar.find('项目官方网站').closest('a')!.getAttribute('href')).toBe('https://example.com');
  });

  it('超过 5 个字的名称可以悬停查看完整内容', async () => {
    await openShell();
    const title = (name: string) => sidebar.find(name).querySelector('.menu-title')!.getAttribute('title');

    expect([title('项目官方网站'), title('岗位管理')]).toEqual(['项目官方网站', '']);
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

    expect(sidebar.tree()).toEqual(['首页', ['系统管理', '岗位管理', '角色管理']]);
    await sidebar.open('系统管理', '岗位管理');

    expect(currentPath()).toBe('/system/post');
    expect(error).toHaveBeenCalledWith('菜单的路由参数不是 JSON：{id:1}');
  });

  it('只有一个可见页面的目录直接显示该页面；全部隐藏时显示目录自身', async () => {
    const single = {
      ...directory('Single', '/single', '单页目录', [post(), menu('Hidden', 'hidden', 'system/role/index', '隐藏', { hidden: true })]),
      alwaysShow: false
    };
    const empty = {
      ...directory('Empty', '/empty', '空目录', [menu('None', 'none', 'system/role/index', '隐藏', { hidden: true })]),
      alwaysShow: false
    };
    const nested = {
      ...directory('Nested', '/nested', '多级目录', [directory('Inner', 'inner', '内层', [menu('Role', 'role', 'system/role/index', '角色')])]),
      alwaysShow: false
    };

    await openShell('/index', { menus: [single, empty, nested] });

    expect(sidebar.tree()).toEqual(['首页', '岗位管理', '空目录', ['多级目录', ['内层', '角色']]]);
  });

  it('页面没有设置图标时使用目录的图标', async () => {
    const single = { ...directory('Single', '/single', '单页目录', [post({ meta: { title: '岗位管理', icon: '' } })]), alwaysShow: false };

    await openShell('/index', { menus: [single] });

    expect(sidebar.find('岗位管理').querySelector('use')!.getAttribute('xlink:href')).toBe('#icon-system');
  });

  it('菜单数据中的“登录日志”图标能显示', async () => {
    await openShell('/index', {
      menus: [directory('Log', '/log', '日志', [post({ meta: { title: '登录日志', icon: 'loginInfo' } }), post({ path: 'b', name: 'B' })])]
    });

    expect(sidebar.find('登录日志').querySelector('use')!.getAttribute('xlink:href')).toBe('#icon-logininfor');
  });

  describe('收起和展开', () => {
    it('点击按钮收起，刷新页面后保持', async () => {
      const screen = await openShell();
      expect(collapsed()).toBe(false);
      expect(screen.text()).toContain('InfoQ');

      await screen.click('收起侧栏');
      expect(collapsed()).toBe(true);
      expect(document.querySelector('.sidebar-title')).toBeNull();
      expect(document.querySelector('.sidebar-logo')).not.toBeNull();

      const reopened = await openShell();
      expect(collapsed()).toBe(true);
      await reopened.click('展开侧栏');
      expect(collapsed()).toBe(false);
      expect(document.querySelector('.sidebar-title')!.textContent!.trim()).not.toBe('');
      await openShell();
      expect(collapsed()).toBe(false);
    });

    it('侧栏隐藏时按钮不起作用', async () => {
      const screen = await openShell();
      useAppStore().toggleSideBarHide(true);
      await settle();

      await screen.click('收起侧栏');

      expect(sidebar.element()).toBeNull();
      expect(useAppStore().sidebar.opened).toBe(true);
    });
  });

  describe('窗口较窄时', () => {
    const width = window.innerWidth;
    afterEach(() => resize(width));
    const mask = () => document.querySelector('.drawer-bg');

    it('自动收起侧栏，展开后点击空白处收起', async () => {
      const screen = await openShell();

      await resize(992);
      expect(document.querySelector('.app-wrapper')!.classList.contains('mobile')).toBe(true);
      expect(mask()).toBeNull();
      // 空间不足，只保留用户菜单
      expect(screen.has('搜索菜单')).toBe(false);
      expect(screen.has('打开用户菜单')).toBe(true);

      await screen.click('展开侧栏');
      expect(mask()).not.toBeNull();
      await screen.press('.drawer-bg');
      expect(mask()).toBeNull();

      await resize(993);
      expect(document.querySelector('.app-wrapper')!.classList.contains('mobile')).toBe(false);
      expect(screen.has('搜索菜单')).toBe(true);
    });

    it.each([
      [['系统管理', '岗位管理'], '/system/post'],
      // 再次选择当前页面也收起
      [['首页'], '/index']
    ])('选择菜单 %j 后收起侧栏，露出页面', async (path, address) => {
      const screen = await openShell();
      await resize(390);
      await screen.click('展开侧栏');

      await sidebar.open(...path);

      expect(currentPath()).toBe(address);
      expect([collapsed(), mask()]).toEqual([true, null]);
    });

    it('展开目录时不收起', async () => {
      const screen = await openShell();
      await resize(390);
      await screen.click('展开侧栏');

      await sidebar.toggle('系统管理');

      expect([collapsed(), mask() === null]).toEqual([false, false]);
    });
  });
});

describe('面包屑', () => {
  it.each([
    ['/index', ['首页']],
    ['/system/post', ['首页>', '系统管理', '岗位管理']],
    ['/system/log/loginInfo', ['首页>', '系统管理', '日志管理', '登录日志']],
    ['/system/role-auth/user/1', ['首页>', '系统管理', '分配用户']],
    ['/about', ['首页>', '关于']],
    ['/help/example/com', ['首页>', '帮助']],
    ['/message-center', ['首页>', '消息中心']]
  ])('%s 显示 %j', async (path, levels) => {
    await openShell();

    await router.push(path);
    await settle();

    expect(crumbs()).toEqual(levels);
  });

  it('点击首页返回', async () => {
    await openShell('/system/post');

    await pressText('.app-breadcrumb a', '首页');

    expect(currentPath()).toBe('/index');
  });

  it('可以点击自动跳转的目录，进入它的第一个页面', async () => {
    const pages = [post(), menu('Role', 'role', 'system/role/index', '角色管理')];
    const docs = { ...menu('Docs', 'docs', '', '文档'), component: undefined, children: pages };
    await openShell('/system/docs/role', { menus: [directory('System', '/system', '系统管理', [docs])] });
    expect(crumbs()).toEqual(['首页>', '系统管理', '文档>', '角色管理']);

    await pressText('.app-breadcrumb a', '文档');

    expect(currentPath()).toBe('/system/docs/post');
  });

  it('菜单设置为不在面包屑中显示时跳过', async () => {
    const hidden = post({ meta: { title: '岗位管理', icon: 'post', breadcrumb: false } });

    await openShell('/system/post', { menus: [directory('System', '/system', '系统管理', [hidden])] });

    expect(crumbs()).toEqual(['首页>', '系统管理']);
  });
});
