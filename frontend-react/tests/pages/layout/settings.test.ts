import { currentPath } from '../../support/app';
import { navigations } from '../../support/browser';
import { messages, type Screen, settle } from '../../support/screen';
import { crumbs, directory, menu, menus, openShell, pressText, sidebar, tabs } from '../../support/shell';

const saved = () => JSON.parse(localStorage.getItem('layout-setting')!);
const shell = () => document.querySelector('.layout-shell')!;
const openSettings = async (at = '/system/post') => {
  const screen = await openShell(at);
  await screen.chooseFrom('打开用户菜单', '布局设置');
  return screen;
};
const control = (name: string) => {
  const label = [...document.querySelectorAll('.ant-drawer span')].find((element) => element.textContent === name);
  return label!.parentElement!.querySelector<HTMLButtonElement>('[role="switch"]')!;
};
const toggle = async (name: string) => {
  control(name).click();
  await settle();
};
const isOn = (name: string) => control(name).getAttribute('aria-checked') === 'true';
const pickTheme = (screen: Screen, name: '深色侧栏' | '浅色侧栏') => screen.press(`[role="button"]:has(img[alt="${name}"])`);
/** 设置中打勾的侧栏颜色。 */
const pickedTheme = () => document.querySelector('.ant-drawer [role="button"]:has(.anticon-check) img')!.getAttribute('alt');
const sideTheme = () => ['theme-dark', 'theme-light'].filter((name) => shell().classList.contains(name));
const names = ['深色模式', '开启 TopNav', '开启 Tags-Views', '显示页签图标', '固定 Header', '显示 Logo', '动态标题'];

describe('布局设置', () => {
  it('显示默认设置', async () => {
    await openSettings();

    expect(names.filter(isOn)).toEqual(['开启 Tags-Views', '显示 Logo']);
    expect([pickedTheme(), sideTheme()]).toEqual(['深色侧栏', ['theme-dark']]);
  });

  it('修改后立即生效', async () => {
    await openSettings();
    expect(document.title).toBe('InfoQ Admin');

    await toggle('显示页签图标');
    expect(tabs.find('岗位管理').querySelector('.ant-dropdown-trigger [role="img"]')).not.toBeNull();
    await toggle('开启 Tags-Views');
    expect(tabs.all()).toEqual([]);
    expect(control('显示页签图标').disabled).toBe(true);
    await toggle('固定 Header');
    expect(shell().querySelector('.fixed-header')).not.toBeNull();
    await toggle('显示 Logo');
    expect(shell().querySelector('.sidebar-logo')).toBeNull();
    await toggle('动态标题');
    expect(document.title).toBe('岗位管理 - InfoQ Admin');
  });

  it('刷新浏览器后保持全部设置', async () => {
    const screen = await openSettings();
    for (const name of names) await toggle(name);
    await pickTheme(screen, '浅色侧栏');

    await screen.dialog().click('保存配置');
    expect(messages()).toEqual(['配置已保存到本地']);
    await openSettings();

    expect(names.filter(isOn)).toEqual(['深色模式', '开启 TopNav', '固定 Header', '动态标题']);
    expect(pickedTheme()).toBe('浅色侧栏');
  });

  it.each([
    ['缺失或类型不符', JSON.stringify({ topNav: 'yes', tagsView: null, theme: 'red' })],
    ['损坏', '{'],
    ['为空', 'null']
  ])('保存的设置%s时使用默认值', async (_case, value) => {
    localStorage.setItem('layout-setting', value);

    await openSettings();

    expect(names.filter(isOn)).toEqual(['开启 Tags-Views', '显示 Logo']);
    expect(document.documentElement.style.getPropertyValue('--current-color')).toBe('#1F6FD0');
  });

  it('重置后恢复默认设置', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ topNav: true, fixedHeader: true, sideTheme: 'theme-light', theme: '#FF4500' }));
    const screen = await openSettings();
    expect(names.filter(isOn)).toContain('固定 Header');

    await screen.dialog().click('重置配置');

    expect(names.filter(isOn)).toEqual(['开启 Tags-Views', '显示 Logo']);
    expect(messages()).toEqual(['已恢复默认布局配置']);
    expect(saved()).toMatchObject({ topNav: false, sideTheme: 'theme-dark', theme: '#1F6FD0' });
  });

  it('选择主题颜色后应用到界面并保存', async () => {
    const screen = await openSettings();

    await screen.dialog().press('.ant-color-picker-trigger');
    await pressTitle('#ff4500');

    expect(document.documentElement.style.getPropertyValue('--current-color')).toBe('#FF4500');
    expect(saved().theme).toBe('#FF4500');
  });

  it.each(['Enter', ' '])('可以用键盘（%j）选择侧栏颜色', async (key) => {
    const screen = await openSettings();
    const option = screen.dialog().find('[role="button"]:has(img[alt="浅色侧栏"])');
    const press = async (name: string) => {
      option.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
      await settle();
    };

    await press('Tab');
    expect(sideTheme()).toEqual(['theme-dark']);
    await press(key);

    expect([pickedTheme(), sideTheme()]).toEqual(['浅色侧栏', ['theme-light']]);
  });

  it('深色模式下侧栏使用深色，关闭后恢复用户选择的颜色', async () => {
    const dark = () => document.documentElement.classList.contains('dark');
    const screen = await openSettings();
    await pickTheme(screen, '浅色侧栏');
    expect([sideTheme(), dark()]).toEqual([['theme-light'], false]);

    await toggle('深色模式');
    expect([sideTheme(), dark()]).toEqual([['theme-dark'], true]);

    await toggle('深色模式');
    expect([sideTheme(), dark()]).toEqual([['theme-light'], false]);
  });

  it('点击空白处关闭设置', async () => {
    const screen = await openSettings();

    await screen.press('.ant-drawer-mask');

    expect(screen.hasDialog()).toBe(false);
  });
});

/** 点击预设颜色。 */
const pressTitle = async (color: string) => {
  const [red, green, blue] = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
  const blocks = [...document.querySelectorAll<HTMLElement>('.ant-color-picker-presets-color .ant-color-picker-color-block-inner')];
  const block = blocks.find((item) => item.style.background.replace(/\s/g, '') === `rgb(${red},${green},${blue})`);
  (block!.closest('.ant-color-picker-presets-color') as HTMLElement).click();
  await settle();
};

describe('顶部导航', () => {
  const ITEM = '.layout-header .ant-menu-horizontal > .ant-menu-item';
  const top = () => [...document.querySelectorAll(ITEM)].map((element) => element.textContent!.trim());
  const activeTop = () => document.querySelector(`${ITEM}-selected`)?.textContent!.trim();
  const select = (title: string) => pressText(ITEM, title);
  const openTopNav = (at: string, options = {}) => {
    localStorage.setItem('layout-setting', JSON.stringify({ topNav: true }));
    return openShell(at, options);
  };
  const shownSidebar = async () => (sidebar.element() ? sidebar.tree() : null);
  const system = ['角色管理', '岗位管理', ['日志管理', '登录日志']];

  it('一级菜单显示在顶部，左侧显示当前目录的下级菜单', async () => {
    await openTopNav('/system/post');

    expect(top()).toEqual(['首页', '系统管理', '系统监控', '项目官方网站', '帮助', '关于']);
    expect([activeTop(), await shownSidebar(), sidebar.active()]).toEqual(['系统管理', system, '岗位管理']);
  });

  it('选择目录后左侧切换为它的下级菜单，可以继续进入页面', async () => {
    await openTopNav('/system/post');

    await select('系统监控');
    expect([await shownSidebar(), activeTop(), currentPath()]).toEqual([['服务监控'], '系统监控', '/system/post']);

    await sidebar.open('服务监控');
    expect([currentPath(), activeTop(), sidebar.active()]).toEqual(['/monitor/server', '系统监控', '服务监控']);
  });

  it('选择目录后从其他入口进入页面时，重新跟随当前页面', async () => {
    await openTopNav('/monitor/server');
    await select('系统管理');
    await tabs.select('首页');

    await tabs.select('服务监控');

    expect([activeTop(), await shownSidebar()]).toEqual(['系统监控', ['服务监控']]);
  });

  it('选择没有下级的页面时直接进入，并隐藏左侧菜单和收起按钮', async () => {
    const screen = await openTopNav('/system/post');

    await select('关于');

    expect([currentPath(), await shownSidebar(), activeTop()]).toEqual(['/about', null, '关于']);
    expect(screen.has('收起侧栏')).toBe(false);
    await select('系统管理');
    expect(await shownSidebar()).toEqual(system);
  });

  it('可以打开内嵌网页和外部链接', async () => {
    await openTopNav('/system/post');

    await select('帮助');
    expect(currentPath()).toBe('/help/example/com');

    await select('项目官方网站');
    expect([navigations, currentPath()]).toEqual([['https://example.com'], '/help/example/com']);
  });

  it('打开详情页时跟随它所属的菜单', async () => {
    await openTopNav('/system/role-auth/user/1');

    expect([activeTop(), sidebar.active()]).toEqual(['系统管理', '角色管理']);
  });

  it('超过 8 个时其余的收进更多菜单，同样可以选择；隐藏的菜单不显示', async () => {
    const many = Array.from({ length: 9 }, (_, index) =>
      directory(`D${index}`, `/d${index}`, `目录${index}`, [menu(`P${index}`, 'post', 'system/post/index', `页面${index}`)])
    );
    const hidden = { ...directory('Hidden', '/hidden', '隐藏目录', [menu('H', 'post', 'system/post/index', '隐藏')]), hidden: true };
    const screen = await openTopNav('/index', { menus: [hidden, ...many] });
    expect(top()).toEqual(['首页', ...many.slice(0, 7).map((item) => item.meta.title)]);

    await screen.click('更多菜单');
    expect(screen.menuItems()).toEqual(['目录7', '目录8']);
    await screen.choose('目录8');

    expect(await shownSidebar()).toEqual(['页面8']);
  });

  it('不超过 8 个时没有更多菜单', async () => {
    const many = Array.from({ length: 7 }, (_, index) => ({ ...menus[1], name: `M${index}`, path: `/m${index}` }));

    const screen = await openTopNav('/index', { menus: many });

    expect(top()).toHaveLength(8);
    expect(screen.has('更多菜单')).toBe(false);
  });

  it('关闭顶部导航后恢复完整的左侧菜单', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ topNav: true }));
    await openSettings('/about');
    expect(await shownSidebar()).toBeNull();

    await toggle('开启 TopNav');

    expect(await shownSidebar()).toHaveLength(6);
    expect(crumbs()).toEqual(['首页', '关于']);
  });
});
