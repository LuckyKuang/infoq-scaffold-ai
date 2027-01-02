import { useTagsViewStore } from '@/store/modules/tagsView';
import tab from '@/plugins/tab';
import { currentPath, router } from '../../support/app';
import { backend, ok, page } from '../../support/backend';
import { settle } from '../../support/screen';
import { menu, menus, directory, openShell, tabs } from '../../support/shell';

const go = async (...paths: string[]) => {
  for (const path of paths) {
    await router.push(path);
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
    await tabs.middleClick('首页');
    expect(tabs.all()).toHaveLength(4);
  });

  it('直接打开其他页面时也显示首页', async () => {
    await openShell('/system/post');

    expect(tabs.all()).toEqual(['首页', '岗位管理']);
  });

  it('同一详情页的不同记录使用各自的标签页', async () => {
    await openShell();

    await go('/system/role-auth/user/1', '/system/role-auth/user/2', '/system/role-auth/user/1');

    expect(tabs.all()).toEqual(['首页', '分配用户', '分配用户']);
  });

  it('不存在的页面不增加标签页', async () => {
    await openShell();

    await go('/nowhere', '/index');

    expect(tabs.all()).toEqual(['首页']);
  });

  it('点击标签页回到该页面最后访问的地址', async () => {
    await openShell('/system/post?from=a');
    await go('/system/post?from=b', '/index');

    await tabs.select('岗位管理');

    expect(currentPath()).toBe('/system/post?from=b');
    expect(tabs.all()).toEqual(['首页', '岗位管理']);
  });

  it('地址中指定标题时，标签页显示该标题', async () => {
    await openShell();

    await tab.openPage('/system/post', '研发部岗位', { deptId: '3' });
    await settle();

    expect(tabs.active()).toBe('研发部岗位');
    expect(currentPath()).toContain('deptId=3');
  });

  it('只突出显示正在查看的标签页', async () => {
    await openAll();

    expect([...document.querySelectorAll('.tags-view-item.active')].map((tag) => tag.textContent)).toEqual(['服务监控']);
    // 颜色由样式决定；行内背景会与文字同色，看不清标题
    expect(tabs.all().filter((title) => tabs.find(title).style.backgroundColor !== '')).toEqual([]);
  });

  it('开启图标后显示菜单图标，没有图标的页面不显示', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ tagsIcon: true }));
    await openShell();
    await go('/system/role', '/system/role-auth/user/1');

    const icon = (title: string) => tabs.find(title).querySelector('use')?.getAttribute('xlink:href') ?? null;
    expect(['首页', '角色管理', '分配用户'].map(icon)).toEqual(['#icon-dashboard', '#icon-peoples', null]);
  });

  it('关闭标签页功能时不显示', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ tagsView: false }));

    await openShell('/system/post');

    expect(tabs.all()).toEqual([]);
  });

  describe('关闭', () => {
    it.each([
      ['图标', tabs.close],
      ['鼠标中键', tabs.middleClick],
      ['右键菜单', (title: string) => tabs.choose(title, '关闭当前')]
    ])('用%s关闭正在查看的页面时转到最后一个，关闭其他页面时留在原处', async (_way, close) => {
      await openAll();

      await close('角色管理');
      expect([tabs.all(), currentPath()]).toEqual([['首页', '岗位管理', '服务监控'], '/monitor/server']);

      await close('服务监控');
      expect([tabs.all(), currentPath()]).toEqual([['首页', '岗位管理'], '/system/post']);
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
      expect(tabs.menuItems()).toEqual([]);
    });

    it('在首页对其他标签页选择“关闭其他”时，转到该标签页', async () => {
      await openAll();
      await go('/index');

      await tabs.choose('岗位管理', '关闭其他');

      expect([tabs.all(), currentPath(), tabs.active()]).toEqual([['首页', '岗位管理'], '/system/post', '岗位管理']);
    });

    it('正在查看左侧页面时关闭左侧，转到最后一个', async () => {
      await openAll();
      await go('/system/role');

      await tabs.choose('岗位管理', '关闭左侧');

      expect([tabs.all(), currentPath()]).toEqual([['首页', '岗位管理', '服务监控'], '/monitor/server']);
    });

    it('在首页时全部关闭，停留在首页', async () => {
      await openAll();
      await go('/index?a=1');

      await tabs.choose('岗位管理', '全部关闭');

      expect([tabs.all(), currentPath()]).toEqual([['首页'], '/index?a=1']);
    });

    it('所在页面没有标签页时，关闭左侧或右侧不影响已打开的标签页', async () => {
      await openAll();
      await go('/nowhere');

      await tab.closeLeftPage();
      await tab.closeRightPage();

      expect(tabs.all()).toEqual(['首页', '角色管理', '岗位管理', '服务监控']);
    });

    it('没有其他标签页时转到首页', async () => {
      localStorage.setItem('layout-setting', JSON.stringify({ tagsView: false }));
      await openShell('/system/post');

      await tab.closePage();
      await settle();

      expect(currentPath()).toBe('/index');
    });
  });

  describe('右键菜单', () => {
    const always = ['刷新页面', '关闭其他', '全部关闭'];

    it.each([
      ['首页', ['关闭右侧']],
      ['角色管理', ['关闭当前', '关闭右侧']],
      ['岗位管理', ['关闭当前', '关闭左侧', '关闭右侧']],
      ['服务监控', ['关闭当前', '关闭左侧']]
    ])('“%s”只显示有效的操作', async (title, extra) => {
      await openAll();

      expect((await tabs.menu(title)).sort()).toEqual([...always, ...extra].sort());
    });

    it('点击其他位置或滚动标签页时关闭', async () => {
      const screen = await openAll();

      await tabs.menu('岗位管理');
      await screen.press('.app-main');
      expect(tabs.menuItems()).toEqual([]);

      await tabs.menu('岗位管理');
      document.querySelector('.tags-view-wrapper .el-scrollbar__wrap')!.dispatchEvent(new Event('scroll'));
      await settle();
      expect(tabs.menuItems()).toEqual([]);
    });

    it('显示在鼠标旁边，靠近右边界时不超出', async () => {
      await openAll();
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1000);
      const position = () => {
        const { left, top } = document.querySelector<HTMLElement>('.contextmenu')!.style;
        return [left, top];
      };

      await tabs.menu('岗位管理', 300);
      expect(position()).toEqual(['315px', '60px']);
      await tabs.menu('岗位管理', 990);
      expect(position()).toEqual(['895px', '60px']);
    });

    it('离开主界面后不再响应点击', async () => {
      const remove = vi.spyOn(document.body, 'removeEventListener');
      await openAll();

      await router.replace('/register-blank');
      await settle();

      expect(remove).toHaveBeenCalledWith('click', expect.any(Function));
      expect(tabs.all()).toEqual([]);
    });
  });

  describe('页面缓存', () => {
    const typed = '研发';
    const edit = async () => {
      const screen = await openShell('/system/post');
      await screen.fill({ 岗位编码: typed });
      return screen;
    };

    it('切换标签页后保留已填写的内容', async () => {
      const screen = await edit();
      await go('/system/role');

      await tabs.select('岗位管理');

      expect(screen.field('岗位编码').value()).toBe(typed);
    });

    it('关闭后再次打开时重新加载', async () => {
      const screen = await edit();
      await go('/system/role');

      await tabs.close('岗位管理');
      await go('/system/post');

      expect(screen.field('岗位编码').value()).toBe('');
    });

    it('刷新时重新加载，保留地址中的参数', async () => {
      const screen = await openShell('/system/post?status=0');
      await screen.fill({ 岗位编码: typed });
      backend.forget();

      await tabs.choose('岗位管理', '刷新页面');

      expect(currentPath()).toBe('/system/post?status=0');
      expect(screen.field('岗位编码').value()).toBe('');
      expect(backend.calls('GET /system/post/list')).toHaveLength(1);
    });

    it('刷新其他标签页时转到该页面', async () => {
      await edit();
      await go('/index');

      await tabs.choose('岗位管理', '刷新页面');

      expect(currentPath()).toBe('/system/post');
      expect(tabs.all()).toEqual(['首页', '岗位管理']);
    });

    it('菜单设置为不缓存时，每次进入都重新加载', async () => {
      const plain = [
        directory('System', '/system', '系统管理', [
          menu('Post', 'post', 'system/post/index', '岗位管理', { meta: { title: '岗位管理', icon: 'post', noCache: true } })
        ])
      ];
      const screen = await openShell('/system/post', { menus: plain });
      await screen.fill({ 岗位编码: typed });

      await go('/index', '/system/post');

      expect(screen.field('岗位编码').value()).toBe('');
    });

    it('缓存的详情页关闭后再次打开时重新加载，其他记录的缓存不受影响', async () => {
      const cached = [
        directory('System', '/system', '系统管理', [menu('AuthUser', 'role-auth/user/:roleId', 'system/role/authUser', '分配用户', { hidden: true })])
      ];
      const screen = await openShell('/system/role-auth/user/1', { menus: cached });
      await screen.fill({ 用户名称: 'first' });
      await go('/system/role-auth/user/2');
      await screen.fill({ 用户名称: 'second' });

      await tab.closePage(useTagsViewStore().getVisitedViews()[1]);
      await go('/index', '/system/role-auth/user/2');
      expect(screen.field('用户名称').value()).toBe('second');

      await tab.closePage();
      await go('/system/role-auth/user/2');
      expect(screen.field('用户名称').value()).toBe('');
    });
  });

  describe('内嵌网页', () => {
    const frames = () => [...document.querySelectorAll('iframe')];
    const shown = () =>
      frames()
        .filter((frame) => frame.parentElement!.style.display !== 'none')
        .map((frame) => frame.src);

    it('切换标签页后不重新加载，关闭后释放', async () => {
      await openShell('/help/example/com');
      const [frame] = frames();
      expect(shown()).toEqual(['https://help.example.com/']);
      expect(tabs.all()).toEqual(['首页', '帮助']);

      await go('/system/post');
      expect(shown()).toEqual([]);
      await tabs.select('帮助');
      expect(frames()).toEqual([frame]);
      expect(shown()).toHaveLength(1);

      await tabs.close('帮助');
      expect(currentPath()).toBe('/system/post');
      expect(frames()).toEqual([]);
    });

    it('刷新时重新加载', async () => {
      await openShell('/help/example/com');
      const [frame] = frames();

      await tabs.choose('帮助', '刷新页面');

      expect(currentPath()).toBe('/help/example/com');
      expect(frames()).toHaveLength(1);
      expect(frames()[0]).not.toBe(frame);
    });

    it('在其他页面刷新它时转到该网页并重新加载；刷新其他页面时不影响它', async () => {
      await openShell('/help/example/com');
      const [frame] = frames();
      await go('/system/post');

      await tabs.choose('岗位管理', '刷新页面');
      expect(frames()).toEqual([frame]);

      await tabs.choose('帮助', '刷新页面');
      expect(currentPath()).toBe('/help/example/com');
      expect(frames()[0]).not.toBe(frame);
    });

    it.each([
      ['https://help.example.com', 'https://help.example.com/?id=1&name=%E7%94%B2%26%E4%B9%99'],
      ['https://help.example.com/a?lang=zh', 'https://help.example.com/a?lang=zh&id=1&name=%E7%94%B2%26%E4%B9%99']
    ])('把路由参数附加到 %s', async (link, url) => {
      const [page] = menus[3].children!;
      const help = { ...menus[3], children: [{ ...page, meta: { ...page.meta, link } }] };

      await openShell(`/help/example/com?${new URLSearchParams({ id: '1', name: '甲&乙' })}`, { menus: [help] });

      expect(shown()).toEqual([url]);
    });
  });

  describe('标签页较多时', () => {
    const WIDTH = 350;
    const TAB = 100;
    let scroller: HTMLElement;
    /** 每个标签页宽 100，可见区域宽 350。 */
    const layOut = async () => {
      const many = Array.from({ length: 6 }, (_, index) => menu(`P${index}`, `p${index}`, 'system/post/index', `页面${index}`));
      await openShell('/index', { menus: [directory('System', '/system', '系统管理', many)] });
      const isTab = (element: HTMLElement) => element.matches('.tags-view-item');
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return isTab(this) ? TAB : WIDTH;
      });
      vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
        return isTab(this) ? [...this.parentElement!.children].indexOf(this) * TAB : 0;
      });
      vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(7 * TAB);
      await go(...many.map((item) => `/system/${item.path}`));
      scroller = document.querySelector('.tags-view-wrapper .el-scrollbar__wrap')!;
    };

    it('滚动到当前标签页，并露出它两侧的标签页', async () => {
      await layOut();
      expect(scroller.scrollLeft).toBe(7 * TAB - WIDTH);

      // 左侧相邻的标签页从 100 开始，留 4 的间隔
      await tabs.select('页面1');
      expect(scroller.scrollLeft).toBe(96);
      // 两侧都已可见时不滚动
      await go('/system/p1?a=1');
      expect(scroller.scrollLeft).toBe(96);
      // 右侧相邻的标签页到 600 结束
      await tabs.select('页面3');
      expect(scroller.scrollLeft).toBe(604 - WIDTH);

      await tabs.select('首页');
      expect(scroller.scrollLeft).toBe(0);
    });

    it('滚轮横向滚动', async () => {
      await layOut();
      await tabs.select('首页');

      scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: 5, bubbles: true, cancelable: true }));
      expect(scroller.scrollLeft).toBe(-50);
      scroller.dispatchEvent(Object.assign(new WheelEvent('wheel', { bubbles: true, cancelable: true }), { wheelDelta: 120 }));
      expect(scroller.scrollLeft).toBe(-20);
    });
  });

  it('页面修改标签页信息后立即显示', async () => {
    await openShell('/system/post');
    const [, view] = useTagsViewStore().getVisitedViews();

    tab.updatePage({ ...view, title: '岗位（3）' } as never);
    await settle();

    expect(tabs.active()).toBe('岗位（3）');
  });

  it('保存后关闭当前页并打开指定页面', async () => {
    await openShell('/system/role-auth/user/1');
    backend.on('GET /system/role/list', page([])).on('GET /system/role/1', ok());

    await tab.closeOpenPage({ path: '/system/role' });
    await settle();

    expect([tabs.all(), currentPath()]).toEqual([['首页', '角色管理'], '/system/role']);
  });
});
