import modal from '@/plugins/modal';
import { usePermissionStore } from '@/store/modules/permission';
import { currentPath, router } from '../../support/app';
import { navigations } from '../../support/browser';
import { loadingClosed, settle, type Screen } from '../../support/screen';
import { crumbs, directory, menu, menus, openShell, pressText, sidebar, tabs } from '../../support/shell';

const saved = () => JSON.parse(localStorage.getItem('layout-setting')!);
const wrapper = () => document.querySelector('.app-wrapper')!;
const openSettings = async (at = '/system/post') => {
  const screen = await openShell(at);
  await screen.click('打开用户菜单');
  await screen.click('布局设置');
  return screen;
};
const item = (name: string) => {
  const found = [...document.querySelectorAll('.drawer-item')].find((element) => element.querySelector('span')!.textContent === name);
  return found!.querySelector<HTMLElement>('.el-switch')!;
};
const toggle = async (name: string) => {
  item(name).click();
  await settle();
};
const isOn = (name: string) => item(name).classList.contains('is-checked');
const pickTheme = (screen: Screen, name: 'dark' | 'light') => screen.press(`img[alt="${name}"]`);
/** 设置中打勾的侧栏颜色。 */
const pickedTheme = () =>
  [...document.querySelectorAll('.setting-drawer-block-checbox-item')]
    .filter((element) => element.querySelector('[aria-label="图标: check"]'))
    .map((element) => element.querySelector('img')!.alt);
const sideColors = () => [
  (sidebar.element() as HTMLElement).style.backgroundColor,
  sidebar.element()!.querySelector<HTMLElement>('.el-menu')!.style.getPropertyValue('--el-menu-text-color')
];
const sideTheme = () => ['theme-dark', 'theme-light'].find((name) => sidebar.element()!.querySelector(`.${name}`));

describe('布局设置', () => {
  it('显示当前设置', async () => {
    await openSettings();

    const names = ['深色模式', '开启 TopNav', '开启 Tags-Views', '显示页签图标', '固定 Header', '显示 Logo', '动态标题'];
    expect(names.filter(isOn)).toEqual(['开启 Tags-Views', '显示 Logo']);
  });

  it('修改后立即生效', async () => {
    await openSettings();

    await toggle('显示页签图标');
    expect(tabs.find('岗位管理').querySelector('svg.svg-icon')).not.toBeNull();
    await toggle('开启 Tags-Views');
    expect(tabs.all()).toEqual([]);
    expect(item('显示页签图标').classList.contains('is-disabled')).toBe(true);
    await toggle('固定 Header');
    expect(wrapper().querySelector('.fixed-header')).not.toBeNull();
    await toggle('显示 Logo');
    expect(wrapper().querySelector('.sidebar-logo')).toBeNull();
    await toggle('动态标题');
    expect(document.title).toBe('岗位管理 - InfoQ Admin');
    await toggle('动态标题');
    expect(document.title).toBe('InfoQ Admin');
  });

  it('保存后再次打开时保持', async () => {
    const screen = await openSettings();
    for (const name of ['开启 TopNav', '显示页签图标', '固定 Header', '显示 Logo', '动态标题']) await toggle(name);
    await pickTheme(screen, 'light');

    await screen.dialog().click('保存配置');

    expect(document.querySelector('.el-loading-text')!.textContent).toBe('正在保存到本地，请稍候...');
    expect(saved()).toEqual({
      topNav: true,
      tagsView: true,
      tagsIcon: true,
      fixedHeader: true,
      sidebarLogo: false,
      dynamicTitle: true,
      sideTheme: 'theme-light',
      theme: '#1F6FD0'
    });
    await loadingClosed();
    document.documentElement.style.removeProperty('--el-color-primary');
    await openShell('/system/post');
    expect(sideTheme()).toBe('theme-light');
    expect(document.documentElement.style.getPropertyValue('--el-color-primary')).toBe('#1F6FD0');
    expect(wrapper().querySelector('.fixed-header')).not.toBeNull();
    expect(wrapper().querySelector('.sidebar-logo')).toBeNull();
  });

  it('保存的设置缺失或无效时使用默认值', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ topNav: 'yes', tagsView: null, sideTheme: 'theme-blue', theme: 'red' }));

    const screen = await openSettings();

    expect([isOn('开启 TopNav'), isOn('开启 Tags-Views'), isOn('显示 Logo')]).toEqual([false, true, true]);
    await screen.dialog().click('保存配置');
    expect(saved()).toMatchObject({ topNav: false, tagsView: true, sideTheme: 'theme-dark', theme: '#1F6FD0' });
  });

  it('选择侧栏颜色后打勾，背景和文字颜色随之改变', async () => {
    const screen = await openSettings();
    expect([pickedTheme(), ...sideColors()]).toEqual([['dark'], 'var(--menuBg)', 'var(--menuColor)']);

    await pickTheme(screen, 'light');

    expect([pickedTheme(), ...sideColors()]).toEqual([['light'], 'rgb(255, 255, 255)', 'rgba(0, 0, 0, 0.7)']);
  });

  it('没有保存的修改在再次打开后恢复', async () => {
    await openSettings();
    await toggle('固定 Header');

    await openShell('/system/post');

    expect(wrapper().querySelector('.fixed-header')).toBeNull();
  });

  it('重置后清除保存的设置并刷新页面', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ topNav: false, fixedHeader: true }));
    // 全屏提示全局只有一个，上一个用例的提示可能还在关闭，因此不从界面读取
    const loading = vi.spyOn(modal, 'loading');
    const screen = await openSettings();

    await screen.dialog().click('重置配置');

    expect(localStorage.getItem('layout-setting')).toBeNull();
    expect(loading).toHaveBeenCalledWith('正在清除设置缓存并刷新，请稍候...');
    await vi.waitFor(() => expect(navigations).toEqual(['reload']), { timeout: 2000 });
  });

  it('选择主题颜色后应用到界面，不能清空', async () => {
    const screen = await openSettings();

    await screen.dialog().press('.el-color-picker__trigger');
    expect(document.querySelector('[class*="footer__link-btn"]')).toBeNull();
    const red = document.querySelectorAll<HTMLElement>('.el-color-predefine__color-selector')[1];
    red.click();
    await settle();
    await pressText('[class*="footer__btn"]', '确定');

    expect(document.documentElement.style.getPropertyValue('--el-color-primary').toLowerCase()).toBe('#ff4500');
    await screen.dialog().click('保存配置');
    expect(saved().theme.toLowerCase()).toBe('#ff4500');
  });

  it.each(['', '不是颜色'])('颜色输入框的内容为“%s”时保留原来的主题颜色', async (text) => {
    const screen = await openSettings();
    await screen.dialog().press('.el-color-picker__trigger');
    const input = document.querySelector<HTMLInputElement>('.el-color-picker-panel__footer input')!;
    const before = input.value;
    expect(before).toMatch(/^#/);

    input.value = text;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
    await settle();
    await pressText('[class*="footer__btn"]', '确定');
    await screen.dialog().click('保存配置');

    expect(saved().theme.toLowerCase()).toBe(before.toLowerCase());
  });

  describe('深色模式', () => {
    const dark = () => document.documentElement.classList.contains('dark');
    afterEach(() => document.documentElement.classList.remove('dark'));

    it('侧栏使用深色，关闭后恢复用户选择的颜色', async () => {
      const screen = await openSettings();
      await pickTheme(screen, 'light');
      expect([sideTheme(), dark()]).toEqual(['theme-light', false]);

      await toggle('深色模式');
      expect([sideTheme(), dark()]).toEqual(['theme-dark', true]);
      await pickTheme(screen, 'light');
      expect(sideTheme()).toBe('theme-dark');

      await toggle('深色模式');
      expect([sideTheme(), dark()]).toEqual(['theme-light', false]);
      await pickTheme(screen, 'dark');
      expect(sideTheme()).toBe('theme-dark');
    });

    it('再次打开后仍使用深色，保存的侧栏颜色不变', async () => {
      localStorage.setItem('layout-setting', JSON.stringify({ sideTheme: 'theme-light' }));
      localStorage.setItem('useDarkKey', 'dark');

      const screen = await openSettings();
      expect([sideTheme(), dark()]).toEqual(['theme-dark', true]);
      await screen.dialog().click('保存配置');

      expect(saved().sideTheme).toBe('theme-light');
    });
  });
});

describe('顶部导航', () => {
  const top = () => [...document.querySelectorAll('.topmenu-container > .el-menu-item')].map((element) => element.textContent!.trim());
  const activeTop = () => document.querySelector('.topmenu-container .is-active')?.textContent?.trim();
  const select = (title: string) => pressText('.topmenu-container .el-menu-item', title);
  /** 页面宽度决定顶部能直接显示几个菜单：宽度的三分之一，每个 85。 */
  const setWidth = (count: number) => vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue({ width: count * 85 * 3 } as DOMRect);
  const openTopNav = (at: string, options = {}) => {
    localStorage.setItem('layout-setting', JSON.stringify({ topNav: true }));
    return openShell(at, options);
  };
  const shownSidebar = () => (sidebar.element() ? sidebar.tree() : null);
  const system = ['角色管理', '岗位管理', ['日志管理', '登录日志']];

  it('一级菜单显示在顶部，左侧显示当前目录的下级菜单', async () => {
    setWidth(10);
    await openTopNav('/system/post');

    expect(top()).toEqual(['系统管理', '系统监控', '项目官方网站', '帮助', '关于']);
    expect([activeTop(), shownSidebar(), sidebar.active()]).toEqual(['系统管理', system, '岗位管理']);
    expect(crumbs()).toEqual([]);
  });

  it('选择目录后左侧切换为它的下级菜单，可以继续进入页面', async () => {
    setWidth(10);
    await openTopNav('/system/post');

    await select('系统监控');
    expect(shownSidebar()).toEqual(['服务监控']);
    expect(currentPath()).toBe('/system/post');

    await sidebar.open('服务监控');
    expect([currentPath(), activeTop(), sidebar.active()]).toEqual(['/monitor/server', '系统监控', '服务监控']);

    await router.push('/system/log/loginInfo');
    await settle();
    expect([activeTop(), shownSidebar(), sidebar.active()]).toEqual(['系统管理', system, '登录日志']);
  });

  it('选择没有下级的页面时直接进入，并隐藏左侧菜单', async () => {
    setWidth(10);
    await openTopNav('/system/post');

    await select('关于');

    expect([currentPath(), shownSidebar(), activeTop()]).toEqual(['/about', null, '关于']);
    await select('系统管理');
    expect(shownSidebar()).toEqual(system);
  });

  it('从没有下级的页面转到目录中的页面时，重新显示左侧菜单', async () => {
    setWidth(10);
    await openTopNav('/about');
    expect(shownSidebar()).toBeNull();

    await router.push('/system/post');
    await settle();

    expect([activeTop(), shownSidebar()]).toEqual(['系统管理', system]);
  });

  it('显示菜单图标，没有图标的菜单只显示名称', async () => {
    setWidth(1);
    await openTopNav('/system/post', {
      menus: [
        menus[0],
        menus[1],
        directory('Docs', '/docs', '文档', [menu('PostDocs', 'post', 'system/post/index', '岗位说明')], { meta: { title: '文档', icon: '#' } })
      ]
    });
    const icons = (selector: string) => [...document.querySelectorAll(selector)].map((element) => element.querySelector('svg.svg-icon') !== null);

    expect(icons('.topmenu-container > .el-menu-item')).toEqual([true]);
    expect(icons('.el-menu--popup .el-menu-item')).toEqual([true, false]);
  });

  it('可以打开内嵌网页和外部链接', async () => {
    setWidth(10);
    await openTopNav('/system/post');

    await select('帮助');
    expect([currentPath(), shownSidebar()]).toEqual(['/help/example/com', null]);

    await select('项目官方网站');
    expect(navigations).toEqual(['https://example.com']);
    expect(currentPath()).toBe('/help/example/com');
  });

  it('进入带路由参数的页面时附加参数', async () => {
    setWidth(10);
    const about = {
      ...menus[4],
      children: [menu('About', 'about', 'monitor/online/index', '关于', { query: '{"id":"1"}' })]
    };
    await openTopNav('/system/post', { menus: [menus[0], about] });

    await select('关于');

    expect(currentPath()).toBe('/about?id=1');
  });

  it('放不下的菜单收进“更多菜单”，随窗口大小变化', async () => {
    setWidth(2);
    await openTopNav('/system/post');
    expect(top()).toEqual(['系统管理', '系统监控']);
    expect(document.querySelector('.topmenu-container')!.textContent).toContain('更多菜单');
    expect([...document.querySelectorAll('.el-menu--popup .el-menu-item')].map((element) => element.textContent!.trim())).toEqual([
      '项目官方网站',
      '帮助',
      '关于'
    ]);

    setWidth(5);
    window.dispatchEvent(new Event('resize'));
    await settle();
    expect(top()).toHaveLength(5);
    expect(document.querySelector('.topmenu-container')!.textContent).not.toContain('更多菜单');
  });

  it('首页默认显示系统管理；没有该目录时隐藏左侧菜单', async () => {
    setWidth(10);
    await openTopNav('/index');
    expect([activeTop(), shownSidebar()]).toEqual(['系统管理', system]);

    await openTopNav('/index', { menus: [menus[1]] });
    expect(shownSidebar()).toBeNull();
  });

  it('目录中的外部链接和多级目录可以从左侧进入', async () => {
    setWidth(10);
    const links = directory('Docs', '/docs', '文档', [
      menu('Site', 'https://docs.example.com', 'Layout', '在线文档', { link: 'https://docs.example.com' }),
      menu('PostDocs', 'post', 'system/post/index', '岗位说明')
    ]);
    await openTopNav('/system/post', { menus: [menus[0], links] });

    await select('文档');
    expect(shownSidebar()).toEqual(['在线文档', '岗位说明']);
    expect(sidebar.find('在线文档').closest('a')).toMatchObject({ href: 'https://docs.example.com/', target: '_blank' });

    await sidebar.open('岗位说明');
    expect(currentPath()).toBe('/docs/post');
  });

  it('隐藏的菜单不显示在顶部', async () => {
    setWidth(10);
    await openTopNav('/monitor/server', {
      menus: [menus[1], { ...directory('Hidden', '/hidden', '隐藏目录', [menu('Post', 'post', 'system/post/index', '岗位')]), hidden: true }]
    });

    expect(top()).toEqual(['系统监控']);
  });

  it('关闭顶部导航后恢复完整的左侧菜单', async () => {
    setWidth(10);
    localStorage.setItem('layout-setting', JSON.stringify({ topNav: true }));
    await openSettings('/about');
    expect(shownSidebar()).toBeNull();

    await toggle('开启 TopNav');

    expect(shownSidebar()).toHaveLength(6);
    expect(crumbs()).toEqual(['首页>', '关于']);
    expect(usePermissionStore().getSidebarRoutes()).toBe(usePermissionStore().getDefaultRoutes());
  });
});
