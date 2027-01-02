import { currentPath } from '../../support/app';
import { backend } from '../../support/backend';
import { Screen, settle } from '../../support/screen';
import { directory, menu, openShell, sidebar, tabs } from '../../support/shell';

const body = new Screen(() => document.body);
/** 在浏览器中前往另一个地址，例如前进、后退。 */
const go = async (...paths: string[]) => {
  for (const path of paths) {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    await settle();
  }
};
const openAll = async () => {
  const screen = await openShell();
  await go('/system/role', '/system/post', '/monitor/server');
  return screen;
};

describe('标签页', () => {
  it('每个打开的页面有一个标签页，首页始终在最前且不能关闭', async () => {
    await openAll();
    await go('/system/post');

    expect(tabs.all()).toEqual(['首页', '角色管理', '岗位管理', '服务监控']);
    expect(tabs.active()).toBe('岗位管理');
    expect(tabs.closeIcon('首页')).toBeNull();
  });

  it('直接打开其他页面时也显示首页', async () => {
    await openShell('/system/post');

    expect(tabs.all()).toEqual(['首页', '岗位管理']);
  });

  it('地址末尾多一个斜杠时仍是同一个页面', async () => {
    await openShell('/system/post');

    await go('/system/post/');

    expect([tabs.all(), tabs.active()]).toEqual([['首页', '岗位管理'], '岗位管理']);
  });

  it('同一详情页的不同记录使用各自的标签页', async () => {
    await openShell();

    await go('/system/role-auth/user/1', '/system/role-auth/user/2', '/system/role-auth/user/1');

    expect(tabs.all()).toEqual(['首页', '分配用户', '分配用户']);
    expect(backend.last('GET /system/role/authUser/allocatedList').query.roleId).toBe('1');
  });

  it('不存在的页面和自动跳转的目录不增加标签页', async () => {
    await openShell();

    await go('/nowhere', '/system/log');

    expect(tabs.all()).toEqual(['首页', '登录日志']);
  });

  it('个人中心和消息中心同样有标签页', async () => {
    backend.on('GET /system/user/profile');
    await openShell('/message-center');

    expect(tabs.all()).toEqual(['首页', '消息中心']);
  });

  it('点击标签页回到该页面最后访问的地址', async () => {
    await openShell('/system/post?from=a');
    await go('/system/post?from=b', '/index');

    await tabs.select('岗位管理');

    expect(currentPath()).toBe('/system/post?from=b');
    expect(tabs.all()).toEqual(['首页', '岗位管理']);
  });

  it('开启图标后显示菜单图标，没有图标的页面不显示', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ tagsIcon: true }));
    await openShell();
    await go('/system/role', '/system/role-auth/user/1');

    expect(['首页', '角色管理', '分配用户'].map((title) => tabs.find(title).querySelector('.ant-dropdown-trigger [role="img"]') !== null)).toEqual([
      true,
      true,
      false
    ]);
  });

  it('关闭标签页功能时不显示', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ tagsView: false }));

    await openShell('/system/post');

    expect(tabs.all()).toEqual([]);
  });

  describe('关闭', () => {
    it.each([
      ['图标', tabs.close],
      ['右键菜单', (title: string) => tabs.choose(title, '关闭当前')]
    ])('用%s关闭正在查看的页面时转到最后一个，关闭其他页面时留在原处', async (_way, close) => {
      await openAll();
      await go('/system/post?status=0', '/monitor/server');

      await close('角色管理');
      expect([tabs.all(), currentPath()]).toEqual([['首页', '岗位管理', '服务监控'], '/monitor/server']);

      await close('服务监控');
      expect([tabs.all(), currentPath()]).toEqual([['首页', '岗位管理'], '/system/post?status=0']);
    });

    it.each([
      ['岗位管理', '关闭左侧', ['首页', '岗位管理', '服务监控'], '/monitor/server'],
      ['岗位管理', '关闭右侧', ['首页', '角色管理', '岗位管理'], '/system/post'],
      ['岗位管理', '关闭其他', ['首页', '岗位管理'], '/system/post'],
      ['服务监控', '关闭其他', ['首页', '服务监控'], '/monitor/server'],
      ['首页', '关闭其他', ['首页'], '/index'],
      ['岗位管理', '全部关闭', ['首页'], '/index'],
      ['首页', '关闭右侧', ['首页'], '/index']
    ])('正在查看“服务监控”时，对“%s”选择“%s”', async (title, action, remaining, path) => {
      await openAll();

      await tabs.choose(title, action);

      expect([tabs.all(), currentPath(), tabs.active()]).toEqual([remaining, path, remaining.at(-1)]);
      expect(body.menuItems()).toEqual([]);
    });

    it('在首页对其他标签页选择“关闭其他”时，转到该标签页最后访问的地址', async () => {
      await openAll();
      await go('/system/post?status=0', '/index');

      await tabs.choose('岗位管理', '关闭其他');

      expect([tabs.all(), currentPath()]).toEqual([['首页', '岗位管理'], '/system/post?status=0']);
    });

    it('正在查看左侧页面时关闭左侧，转到选择的标签页', async () => {
      await openAll();
      await go('/system/role');

      await tabs.choose('岗位管理', '关闭左侧');

      expect([tabs.all(), currentPath()]).toEqual([['首页', '岗位管理', '服务监控'], '/system/post']);
    });

    it('在首页时全部关闭，停留在首页', async () => {
      await openAll();
      await go('/index?a=1');

      await tabs.choose('岗位管理', '全部关闭');

      expect([tabs.all(), currentPath()]).toEqual([['首页'], '/index?a=1']);
    });

    it('正在查看的页面没有标签页时，关闭其他标签页不影响它', async () => {
      await openAll();
      await go('/nowhere');

      await tabs.close('岗位管理');

      expect([tabs.all(), currentPath()]).toEqual([['首页', '角色管理', '服务监控'], '/nowhere']);
    });
  });

  it.each([
    ['首页', ['关闭右侧']],
    ['角色管理', ['关闭当前', '关闭右侧']],
    ['岗位管理', ['关闭当前', '关闭左侧', '关闭右侧']],
    ['服务监控', ['关闭当前', '关闭左侧']]
  ])('“%s”的右键菜单只显示有效的操作', async (title, extra) => {
    await openAll();

    expect((await tabs.menu(title)).sort()).toEqual(['刷新页面', '关闭其他', '全部关闭', ...extra].sort());
  });

  describe('页面缓存', () => {
    const typed = '研发';
    const edit = async () => {
      const screen = await openShell('/system/post');
      await screen.fill({ 岗位编码: typed });
      return screen;
    };

    it('切换标签页后保留已填写的内容，不重新查询', async () => {
      const screen = await edit();
      await go('/system/role');
      backend.forget();

      await tabs.select('岗位管理');

      expect(screen.field('岗位编码').value()).toBe(typed);
      expect(backend.calls()).toEqual([]);
    });

    it('关闭后马上再次打开时重新加载', async () => {
      const screen = await edit();
      await go('/system/role');

      await tabs.close('岗位管理');
      await go('/system/post');

      expect(screen.field('岗位编码').value()).toBe('');
    });

    it('刷新时只重新加载该页面，保留地址中的参数和其他标签页的内容', async () => {
      const screen = await openShell('/system/post?status=0');
      await screen.fill({ 岗位编码: typed });
      await go('/system/role');
      await screen.fill({ 角色名称: '审计员' });
      backend.forget();

      await tabs.choose('角色管理', '刷新页面');
      expect(screen.field('角色名称').value()).toBe('');
      expect(backend.calls('GET /system/role/list')).toHaveLength(1);
      expect(backend.calls('GET /system/post/list')).toEqual([]);

      await tabs.select('岗位管理');
      expect(currentPath()).toBe('/system/post?status=0');
      expect(screen.field('岗位编码').value()).toBe(typed);
    });

    it('刷新其他标签页时转到该页面并重新加载', async () => {
      const screen = await edit();
      await go('/index');

      await tabs.choose('岗位管理', '刷新页面');

      expect([currentPath(), tabs.active(), tabs.all()]).toEqual(['/system/post', '岗位管理', ['首页', '岗位管理']]);
      expect(screen.field('岗位编码').value()).toBe('');
    });

    it('菜单设置为不缓存时，每次进入都重新加载，其他页面的内容不受影响', async () => {
      const post = menu('Post', 'post', 'system/post/index', '岗位管理', { meta: { title: '岗位管理', icon: 'post', noCache: true } });
      const role = menu('Role', 'role', 'system/role/index', '角色管理');
      const screen = await openShell('/system/role', { menus: [directory('System', '/system', '系统管理', [post, role])] });
      await screen.fill({ 角色名称: '审计员' });
      await go('/system/post');
      await screen.fill({ 岗位编码: typed });

      await go('/system/role');
      expect(screen.field('角色名称').value()).toBe('审计员');
      await go('/system/post');

      expect(screen.field('岗位编码').value()).toBe('');
    });

    it('缓存的详情页关闭后再次打开时重新加载，其他记录的缓存不受影响', async () => {
      const detail = menu('AuthUser', 'role-auth/user/:roleId', 'system/role/authUser', '分配用户', { hidden: true });
      const screen = await openShell('/system/role-auth/user/1', { menus: [directory('System', '/system', '系统管理', [detail])] });
      await screen.fill({ 用户名称: 'first' });
      await go('/system/role-auth/user/2');
      await screen.fill({ 用户名称: 'second' });

      // 两个标签页同名，关闭的是第一个
      await tabs.close('分配用户');
      await go('/index', '/system/role-auth/user/2');
      expect(screen.field('用户名称').value()).toBe('second');

      await go('/system/role-auth/user/1');
      expect(screen.field('用户名称').value()).toBe('');
    });
  });

  describe('内嵌网页', () => {
    const frames = () => [...document.querySelectorAll('iframe')];
    const isShown = () => (frames()[0].parentElement!.parentElement as HTMLElement).style.display !== 'none';

    it('切换标签页后不重新加载，关闭后释放', async () => {
      await openShell('/help/example/com');
      const [frame] = frames();
      expect(frame.src).toBe('https://help.example.com/');
      expect(tabs.all()).toEqual(['首页', '帮助']);

      await go('/system/post');
      expect(isShown()).toBe(false);
      await tabs.select('帮助');
      expect([frames(), isShown()]).toEqual([[frame], true]);

      await tabs.close('帮助');
      expect(currentPath()).toBe('/system/post');
      expect(frames()).toEqual([]);
    });

    it('加载完成前显示占位内容', async () => {
      const screen = await openShell('/help/example/com');
      const [frame] = frames();
      const loaded = () => !screen.find('.ant-skeleton') && frame.style.display === 'block';

      frame.dispatchEvent(new Event('load'));
      await settle();
      expect(loaded()).toBe(true);

      await tabs.choose('帮助', '刷新页面');
      expect(frames()).toHaveLength(1);
      expect(frames()[0]).not.toBe(frame);
    });

    it.each([
      ['https://help.example.com', 'https://help.example.com/?id=1&name=%E7%94%B2%26%E4%B9%99'],
      ['https://help.example.com/a?lang=zh', 'https://help.example.com/a?lang=zh&id=1&name=%E7%94%B2%26%E4%B9%99']
    ])('把菜单的路由参数附加到 %s', async (link, url) => {
      const query = JSON.stringify({ id: '1', name: '甲&乙' });
      const child = menu('Help', 'help/example/com', 'InnerLink', '帮助', { query, meta: { title: '帮助', icon: 'guide', link } });
      const help = menu('', '/', 'Layout', '帮助', { children: [child] });
      await openShell('/index', { menus: [help] });

      await sidebar.open('帮助');

      expect(frames().map((frame) => frame.src)).toEqual([url]);
    });
  });
});
