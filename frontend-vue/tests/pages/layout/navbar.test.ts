import { useAppStore } from '@/store/modules/app';
import { currentPath } from '../../support/app';
import { backend, ok, page } from '../../support/backend';
import { navigations } from '../../support/browser';
import { messages, settle, type Screen } from '../../support/screen';
import { directory, menu, menus, openShell, pressText } from '../../support/shell';

const notice = (messageId: number, readTime: string | null = null) => ({
  messageId,
  title: `通知${messageId}`,
  createTime: '2027-01-01 08:00:00',
  readTime
});

describe('菜单搜索', () => {
  /** 输入停顿 300 毫秒后才查找。 */
  const type = async (screen: Screen, word: string) => {
    await screen.dialog().input('搜索', word);
    await new Promise((resolve) => setTimeout(resolve, 320));
    await settle();
  };
  const search = async (word: string, options?: unknown[]) => {
    const screen = await openShell('/index', options ? { menus: options } : {});
    await screen.click('搜索菜单');
    await type(screen, word);
    return screen;
  };
  const suggestions = () => [...document.querySelectorAll('.el-autocomplete-suggestion li')].map((item) => item.textContent!.trim());
  const choose = (title: string) => pressText('.el-autocomplete-suggestion li', title);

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

  it('选择后进入该页面并关闭搜索', async () => {
    const screen = await search('登录日志');

    await choose('系统管理/日志管理/登录日志');

    expect(currentPath()).toBe('/system/log/loginInfo');
    expect(screen.hasDialog()).toBe(false);
  });

  it('带路由参数的页面同样附加参数', async () => {
    await search('岗位', [
      directory('System', '/system', '系统管理', [menu('Post', 'post', 'system/post/index', '岗位管理', { query: '{"status":"0"}' })])
    ]);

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

  it('打开后可以直接输入，输入的内容保留在搜索框中', async () => {
    const screen = await openShell();
    await screen.click('搜索菜单');
    const input = document.querySelector<HTMLInputElement>('[placeholder="搜索"]')!;
    await vi.waitFor(() => expect(document.activeElement).toBe(input));

    await type(screen, '岗位');

    expect(input.value).toBe('岗位');
  });

  it('再次打开时清空上次的内容', async () => {
    const screen = await search('岗位');
    await choose('系统管理/岗位管理');

    await screen.click('搜索菜单');

    expect((screen.dialog().find('input') as HTMLInputElement).value).toBe('');
  });
});

describe('通知', () => {
  const badge = () => document.querySelector('.right-menu .el-badge__content')?.textContent ?? '';
  const serve = (rows: unknown[], unread: number) =>
    backend.on('GET /system/message/list', page(rows)).on('GET /system/message/unread-count', ok(unread));

  it('进入主界面时就显示未读数量', async () => {
    const screen = await openShell('/index', { unread: 3 });

    expect(badge()).toBe('3');
    expect(screen.has('通知，3 条未读')).toBe(true);
  });

  it('显示未读数量，超过 99 条时显示 99+', async () => {
    const screen = await openShell();
    expect(screen.has('通知')).toBe(true);
    expect(badge()).toBe('');

    serve([notice(1)], 100);
    await screen.click('通知');

    expect(badge()).toBe('99+');
    expect(screen.has('通知，100 条未读')).toBe(true);
  });

  it('每次打开时只查询一次最新通知', async () => {
    const screen = await openShell();
    backend.forget();

    await screen.click('通知');

    expect(backend.calls('GET /system/message/list')).toHaveLength(1);
    expect(screen.text()).toContain('消息为空');
  });

  it('点击通知标记为已读，也可以全部标记', async () => {
    const screen = await openShell();
    serve([notice(1), notice(2, '2027-01-01 09:00:00')], 1);
    await screen.click('通知');
    const items = () => [...document.querySelectorAll('.content-box-item')].map((item) => item.textContent!.replace(/\s+/g, ' ').trim());
    expect(items()).toEqual(['通知12027-01-01 08:00:00未读', '通知22027-01-01 08:00:00已读']);
    backend.on('POST /system/message/:id/read', () => {
      serve([notice(1, '2027-01-01 10:00:00')], 0);
      return ok();
    });

    await pressText('.content-box-item > div > div', '通知1');
    expect(backend.last('POST /system/message/:id/read').params.id).toBe('1');
    expect(items()).toEqual(['通知12027-01-01 08:00:00已读']);
    expect(badge()).toBe('');

    backend.on('POST /system/message/read-all');
    await pressText('.head-box-btn', '全部已读');
    expect(backend.calls('POST /system/message/read-all')).toHaveLength(1);
  });

  it('可以进入消息中心查看全部，并关闭通知面板', async () => {
    const screen = await openShell();
    await screen.click('通知');

    await screen.click('全部消息');

    expect(currentPath()).toBe('/message-center');
    await vi.waitFor(() => expect(document.querySelector('.layout-navbars-breadcrumb-user-news')).toBeNull());
  });
});

describe('顶部工具', () => {
  it('打开项目仓库', async () => {
    const screen = await openShell();

    await screen.click('打开 GitHub 仓库');

    expect(navigations).toEqual(['https://github.com/luckykuang/infoq-scaffold-ai']);
  });

  it('切换语言后界面文字随之改变，当前语言不能再选', async () => {
    const screen = await openShell();

    await screen.click('切换语言，当前 中文');
    expect(screen.isDisabled('中文')).toBe(true);
    await screen.click('English');

    expect(messages()).toEqual(['Switch Language Successful!']);
    expect(localStorage.getItem('language')).toBe('en_US');
    await screen.click('打开用户菜单');
    expect(screen.text()).toContain('Personal Center');
    expect(screen.has('切换语言，当前 English')).toBe(true);

    await screen.click('切换语言，当前 English');
    expect([screen.isDisabled('English'), screen.isDisabled('中文')]).toEqual([true, false]);
    await screen.click('中文');
    expect(messages().at(-1)).toBe('切换语言成功！');
  });

  it('调整界面尺寸并记住', async () => {
    const screen = await openShell('/system/post');
    const large = () => Boolean(document.querySelector('.app-main .el-input--large'));
    expect(large()).toBe(false);

    await screen.click('调整界面字号');
    expect(screen.isDisabled('默认')).toBe(true);
    await screen.click('较大');

    expect(large()).toBe(true);
    await openShell('/system/post');
    expect(large()).toBe(true);
  });

  it('进入和退出全屏', async () => {
    let element: Element | null = null;
    const change = () => document.dispatchEvent(new Event('fullscreenchange'));
    Object.defineProperties(document, {
      webkitIsFullScreen: { get: () => Boolean(element), configurable: true },
      fullscreenElement: { get: () => element, configurable: true },
      exitFullscreen: { value: async () => ((element = null), change()), configurable: true }
    });
    Object.assign(Element.prototype, {
      async requestFullscreen(this: Element) {
        element = this;
        change();
      }
    });
    const screen = await openShell();

    await screen.click('进入全屏');
    expect(element).toBe(document.documentElement);
    await screen.click('退出全屏');
    expect(element).toBeNull();
    expect(screen.has('进入全屏')).toBe(true);
  });

  it('用户菜单可以进入个人中心和布局设置', async () => {
    const screen = await openShell('/index', { user: { avatar: 'https://cdn.example.com/a.png' } });
    expect((screen.find('.user-avatar') as HTMLImageElement).src).toBe('https://cdn.example.com/a.png');

    await screen.click('打开用户菜单');
    await screen.click('布局设置');
    expect(screen.dialog().text()).toContain('主题风格设置');
  });

  it.each([
    ['打开用户菜单', 'Enter'],
    ['打开用户菜单', ' '],
    ['调整界面字号', 'Enter'],
    ['调整界面字号', ' '],
    ['切换语言，当前 中文', 'Enter'],
    ['切换语言，当前 中文', ' ']
  ])('键盘可以展开“%s”', async (name, key) => {
    const screen = await openShell();
    const trigger = document.querySelector(`[aria-label="${name}"]`)!;

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key, code: key === ' ' ? 'Space' : key, bubbles: true, cancelable: true }));
    await settle();

    expect(screen.find('.el-dropdown-menu')).toBeDefined();
  });

  it('开启顶部导航后不显示面包屑', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ topNav: true }));

    await openShell('/system/post');

    expect(document.querySelector('.app-breadcrumb')).toBeNull();
    expect(useAppStore().sidebar.hide).toBe(false);
    expect(menus).toHaveLength(5);
  });
});
