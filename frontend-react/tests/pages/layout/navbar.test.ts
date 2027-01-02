import exitFullscreen from '@/assets/icons/svg/exit-fullscreen.svg?raw';
import fullscreen from '@/assets/icons/svg/fullscreen.svg?raw';
import { currentPath } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import { navigations } from '../../support/browser';
import { messages, type Screen, settle } from '../../support/screen';
import { directory, menu, openShell, pressText } from '../../support/shell';

const notice = (messageId: number, readTime: string | null = null) => ({
  messageId,
  title: `通知${messageId}`,
  createTime: '2027-01-01 08:00:00',
  readTime
});

describe('菜单搜索', () => {
  const type = (screen: Screen, word: string) => screen.dialog().input('搜索', word);
  const search = async (word: string, menus?: unknown[]) => {
    const screen = await openShell('/index', menus ? { menus } : {});
    await screen.click('搜索');
    await type(screen, word);
    return screen;
  };
  const OPTION = '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option';
  const suggestions = () => [...document.querySelectorAll(OPTION)].map((item) => item.textContent!.trim());
  const choose = (title: string) => pressText(OPTION, title);

  it('按名称查找可以进入的页面，显示完整路径；目录和隐藏的页面不显示', async () => {
    const screen = await search(' 管理 ');
    expect(suggestions()).toEqual(['系统管理/角色管理', '系统管理/岗位管理', '系统管理/日志管理/登录日志']);

    await type(screen, '分配');
    expect(suggestions()).toEqual([]);
  });

  it('英文名称不区分大小写', async () => {
    await search('SERVER', [menu('', '/', 'Layout', '', { meta: null, children: [menu('S', 'server', 'monitor/server/index', 'Server Status')] })]);

    expect(suggestions()).toEqual(['Server Status']);
  });

  it('选择后进入该页面并关闭搜索，再次打开时清空上次的内容', async () => {
    const screen = await search('登录日志');

    await choose('系统管理/日志管理/登录日志');
    expect(currentPath()).toBe('/system/log/loginInfo');
    expect(screen.hasDialog()).toBe(false);

    await screen.click('搜索');
    expect((screen.dialog().find('input') as HTMLInputElement).value).toBe('');
  });

  it('点击空白处关闭搜索', async () => {
    const screen = await search('登录日志');

    await screen.pressOutside();

    expect(screen.hasDialog()).toBe(false);
  });

  it('带路由参数的页面同样附加参数', async () => {
    const post = menu('Post', 'post', 'system/post/index', '岗位管理', { query: '{"status":"0"}' });
    await search('岗位', [directory('System', '/system', '系统管理', [post])]);

    await choose('系统管理/岗位管理');

    expect(currentPath()).toBe('/system/post?status=0');
  });

  it.each([
    ['关于', '/about'],
    ['首页', '/index']
  ])('可以找到一级页面“%s”', async (title, path) => {
    await search(title);

    await choose(title);

    expect(currentPath()).toBe(path);
  });

  it('外部链接在新窗口打开', async () => {
    await search('官方');

    await choose('项目官方网站');

    expect(navigations).toEqual(['https://example.com']);
    expect(currentPath()).toBe('/index');
  });

  it('打开后可以直接输入', async () => {
    const screen = await openShell();

    await screen.click('搜索');

    await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector('[placeholder="搜索"]')));
  });
});

describe('按钮提示', () => {
  const hints = () =>
    [...document.querySelectorAll('.ant-tooltip:not(.ant-tooltip-hidden)')].map((hint) => hint.textContent).filter((text) => text !== '');

  it.each(['搜索', '消息', '布局大小'])('鼠标停在“%s”上时显示名称，点开后不再遮挡内容', async (name) => {
    const screen = await openShell();

    await screen.hover(name);
    await vi.waitFor(() => expect(hints()).toEqual([name]));

    await screen.click(name);
    await vi.waitFor(() => expect(hints()).toEqual([]));
  });
});

describe('通知', () => {
  const badge = () => document.querySelector('.layout-header .ant-badge-count')?.getAttribute('title') ?? '';
  const serve = (rows: unknown[], unread: number) =>
    backend.on('GET /system/message/list', page(rows)).on('GET /system/message/unread-count', ok(unread));
  const items = () => [...document.querySelectorAll('.layout-notice-panel [role="button"]')].map((item) => item.textContent);
  const press = async (index: number, init?: KeyboardEventInit) => {
    const item = document.querySelectorAll<HTMLElement>('.layout-notice-panel [role="button"]')[index];
    const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
    if (init) item.dispatchEvent(event);
    else item.click();
    await settle();
    return event;
  };

  it('进入主界面时就显示未读数量，没有未读时不显示', async () => {
    await openShell('/index', { unread: 3 });
    expect(badge()).toBe('3');

    await openShell('/index');
    expect(badge()).toBe('');
  });

  it('每次打开时只查询一次最新通知', async () => {
    const screen = await openShell();
    backend.forget();

    await screen.click('消息');

    expect(backend.calls('GET /system/message/list')).toHaveLength(1);
    expect(screen.text()).toContain('消息为空');

    await screen.click('消息');
    expect(backend.calls('GET /system/message/list')).toHaveLength(1);
  });

  it('最多显示最新的 10 条', async () => {
    const screen = await openShell();
    serve(
      Array.from({ length: 12 }, (_, index) => notice(index + 1)),
      12
    );

    await screen.click('消息');

    expect(items()).toHaveLength(10);
  });

  it.each([
    ['点击', undefined],
    ['回车键', { key: 'Enter' }],
    ['空格键', { key: ' ' }]
  ])('%s通知标记为已读', async (_way, key) => {
    const screen = await openShell();
    serve([notice(1), notice(2, '2027-01-01 09:00:00')], 1);
    await screen.click('消息');
    expect(items()).toEqual(['通知12027-01-01 08:00:00未读', '通知22027-01-01 08:00:00已读']);
    expect(screen.findAll('.layout-notice-panel .ant-tag-error').map((tag) => tag.textContent)).toEqual(['未读']);
    backend.on('POST /system/message/:id/read', () => {
      serve([notice(1, '2027-01-01 10:00:00')], 0);
      return ok();
    });

    await press(0, { key: 'Tab' });
    expect(backend.calls('POST /system/message/:id/read')).toEqual([]);
    await press(0, key);

    expect(backend.last('POST /system/message/:id/read').params.id).toBe('1');
    expect(items()[0]).toContain('已读');
    expect(badge()).toBe('');
  });

  it('用空格键标记已读时页面不滚动，其他按键不受影响', async () => {
    const screen = await openShell();
    serve([notice(1)], 1);
    await screen.click('消息');
    backend.on('POST /system/message/:id/read');

    expect((await press(0, { key: ' ' })).defaultPrevented).toBe(true);
    expect((await press(0, { key: 'Tab' })).defaultPrevented).toBe(false);
  });

  it('可以全部标记为已读', async () => {
    const screen = await openShell();
    serve([notice(1)], 1);
    await screen.click('消息');
    backend.on('POST /system/message/read-all');

    await screen.click('全部已读');

    expect(backend.calls('POST /system/message/read-all')).toHaveLength(1);
  });

  it('可以进入消息中心查看全部，并关闭通知面板', async () => {
    const screen = await openShell();
    await screen.click('消息');

    await screen.click('全部消息');

    expect(currentPath()).toBe('/message-center');
    expect(screen.find('.layout-notice-panel')).toBeUndefined();
  });
});

describe('顶部工具', () => {
  it('打开项目仓库', async () => {
    const screen = await openShell();

    await screen.click('Github');

    expect(navigations).toEqual(['https://github.com/luckykuang/infoq-scaffold-ai']);
  });

  it('切换语言后界面文字和日历随之改变，当前语言不能再选，刷新浏览器后保持', async () => {
    const weekdays = async (screen: Screen) => {
      await screen.press('.layout-content .ant-picker-range');
      const days = [...document.querySelector('.ant-picker-dropdown .ant-picker-content thead tr')!.children].map((cell) => cell.textContent);
      return days.join('');
    };
    const screen = await openShell('/system/role');
    expect(await weekdays(screen)).toBe('一二三四五六日');

    await screen.click('语言');
    expect([screen.isDisabled('中文'), screen.isDisabled('English')]).toEqual([true, false]);
    await screen.click('English');
    expect(messages()).toEqual(['Switch Language Successful!']);

    const english = await openShell('/system/role');
    expect(await weekdays(english)).toBe('SuMoTuWeThFrSa');
    await english.click('打开用户菜单');
    expect(english.menuItems()).toContain('Personal Center');

    await english.click('Language');
    expect([english.isDisabled('中文'), english.isDisabled('English')]).toEqual([false, true]);
    await english.click('中文');
    expect(messages().at(-1)).toBe('切换语言成功！');
  });

  it('调整界面尺寸并记住', async () => {
    const screen = await openShell('/system/post');
    const large = () => document.querySelector('.layout-content .ant-input-lg') !== null;
    expect(large()).toBe(false);

    await screen.click('布局大小');
    expect(['较大', '默认', '稍小'].map((name) => screen.isDisabled(name))).toEqual([false, true, false]);
    await screen.click('较大');

    expect(large()).toBe(true);
    expect(messages()).toEqual(['布局大小切换成功！']);
    await openShell('/system/post');
    expect(large()).toBe(true);
  });

  it('保存的界面尺寸无效时使用默认尺寸', async () => {
    localStorage.setItem('size', 'default');
    const screen = await openShell();

    await screen.click('布局大小');

    expect(screen.isDisabled('默认')).toBe(true);
  });

  it('进入和退出全屏，按 Esc 退出时按钮同样恢复', async () => {
    let element: Element | null = null;
    const change = (next: Element | null) => {
      element = next;
      document.dispatchEvent(new Event('fullscreenchange'));
    };
    Object.defineProperties(document, {
      fullscreenElement: { get: () => element, configurable: true },
      exitFullscreen: { value: async () => change(null), configurable: true }
    });
    Object.assign(Element.prototype, {
      async requestFullscreen(this: Element) {
        change(this);
      }
    });
    const screen = await openShell();
    const shape = (svg: string) => svg.match(/ d="([^"]+)"/)![1];
    const icon = (name: string) => shape(document.querySelector(`.layout-header button[aria-label="${name}"]`)!.innerHTML);
    expect(icon('全屏')).toBe(shape(fullscreen));

    await screen.click('全屏');
    expect(element).toBe(document.documentElement);
    expect(icon('退出全屏')).toBe(shape(exitFullscreen));
    await screen.click('退出全屏');
    expect(element).toBeNull();

    await screen.click('全屏');
    change(null);
    await settle();
    expect(screen.has('全屏')).toBe(true);
  });

  it('用户菜单显示头像，可以进入个人中心和布局设置', async () => {
    backend.on('GET /system/user/profile', ok({ user: { userId: 1, userName: 'admin' }, roleGroup: '', postGroup: '' }));
    backend.on('GET /auth/oauth/providers', ok([])).on('GET /system/user/profile/oauth/identities', ok([])).on('GET /monitor/online', page([]));
    const screen = await openShell('/index', { user: { avatar: 'https://cdn.example.com/a.png' } });
    expect((screen.find('.user-avatar img') as HTMLImageElement).src).toBe('https://cdn.example.com/a.png');

    await screen.chooseFrom('打开用户菜单', '个人中心');
    expect(currentPath()).toBe('/user/profile');

    await screen.chooseFrom('打开用户菜单', '布局设置');
    expect(screen.dialog().text()).toContain('主题风格设置');
  });

  it('退出没有完成时只由页面说明原因，不再弹出提示', async () => {
    const screen = await openShell();
    backend.on('DELETE /auth/browser-session', fail('不可用', 503));

    await screen.chooseFrom('打开用户菜单', '退出登录');

    expect(screen.text()).toContain('退出未完成');
    expect(messages()).toEqual([]);
  });
});
