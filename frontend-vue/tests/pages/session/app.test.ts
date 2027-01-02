import { useUserStore } from '@/store/modules/user';
import { CLIENT_ID, currentPath, router, serveSession, startApp, TOKEN } from '../../support/app';
import { backend, fail, offline, ok, page } from '../../support/backend';
import { connections, navigations } from '../../support/browser';
import { confirm, dismiss, messages, settle } from '../../support/screen';

const menus = [
  {
    name: 'System',
    path: '/system',
    component: 'Layout',
    hidden: false,
    redirect: 'noRedirect',
    alwaysShow: true,
    meta: { title: '系统管理', icon: 'system' },
    children: [{ name: 'Post', path: 'post', component: 'system/post/index', hidden: false, meta: { title: '岗位管理', icon: 'post' } }]
  }
];
const session = { menus };
const sessionEvent = `infoq-browser-session:vue:${CLIENT_ID}`;
const otherTab = async (newValue: string | null, key = sessionEvent) => {
  window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  await settle();
};
const restores = () => backend.calls('POST /auth/browser-session').length;

describe('会话与路由守卫', () => {
  beforeEach(() => {
    serveSession(session);
    backend
      .on('GET /auth/code', ok({ captchaEnabled: false, registerEnabled: true, mailEnabled: true, forgotPasswordEnabled: true }))
      .on('GET /auth/oauth/providers', ok([]))
      .on('POST /auth/login', ok({ access_token: TOKEN }))
      .on('GET /system/message/list', page([]))
      .on('GET /system/message/unread-count', ok(0))
      .on('GET /system/post/list', page([]))
      .on('GET /system/post/deptTree', ok([]));
  });

  it('没有会话时转到登录页，登录后回到原来的页面并加载菜单', async () => {
    serveSession(null);
    const screen = await startApp('/system/post?status=0');

    expect(router.currentRoute.value.path).toBe('/login');
    expect(router.currentRoute.value.query).toEqual({ redirect: '/system/post?status=0' });
    expect(messages()).toEqual([]);
    serveSession(session);
    await screen.fill({ 用户名: 'admin', 密码: 'admin123' });
    await screen.click('登录');

    expect(currentPath()).toBe('/system/post?status=0');
    expect(screen.text()).toContain('岗位管理');
    expect(screen.has('新增')).toBe(true);
    expect(backend.last('GET /system/post/list').headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it.each([
    ['dark', true],
    ['light', false]
  ])('登录页使用保存的外观：%s', async (saved, dark) => {
    localStorage.setItem('useDarkKey', saved);
    serveSession(null);

    await startApp('/login');

    expect(document.documentElement.classList.contains('dark')).toBe(dark);
  });

  it('已有会话时直接恢复并进入动态菜单页面', async () => {
    const screen = await startApp('/system/post');

    expect(backend.last('POST /auth/browser-session').headers).toMatchObject({
      'x-xsrf-token': 'csrf-token',
      'x-infoq-browser-session': 'vue',
      clientid: CLIENT_ID
    });
    expect(restores()).toBe(1);
    expect(currentPath()).toBe('/system/post');
    expect(screen.text()).toContain('系统管理');
  });

  it('开启动态标题后显示页面名称，发送请求不会改回系统名称', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ dynamicTitle: true }));
    const screen = await startApp('/system/post');

    await screen.click('搜索');

    expect(document.title).toBe('岗位管理 - InfoQ Admin');
  });

  it('未开启动态标题时始终显示系统名称', async () => {
    await startApp('/system/post');

    expect(document.title).toBe('InfoQ Admin');
  });

  it('再次跳转时不重复恢复会话和加载菜单', async () => {
    await startApp('/system/post');

    await router.push('/index');
    await settle();

    expect(currentPath()).toBe('/index');
    expect([restores(), backend.calls('GET /system/menu/getRouters').length]).toEqual([1, 1]);
  });

  it('已登录时访问登录页转到首页', async () => {
    await startApp('/login');

    expect(currentPath()).toBe('/index');
  });

  it.each(['/register', '/forgot-password'])('没有登录时 %s 直接打开，不恢复会话', async (path) => {
    await startApp(path);

    expect(currentPath()).toBe(path);
    expect(restores()).toBe(0);
  });

  it('已登录时也可以打开公开页面', async () => {
    await startApp('/index');

    await router.push('/forgot-password');
    await settle();

    expect(currentPath()).toBe('/forgot-password');
  });

  it.each(['/oauth/callback?error=denied', '/oauth/callback/?error=denied'])('第三方登录回调 %s 不恢复旧会话', async (path) => {
    const screen = await startApp(path);

    expect(screen.text()).toContain('第三方登录失败');
    expect(restores()).toBe(0);
  });

  it('保存的界面尺寸无效时使用默认尺寸', async () => {
    localStorage.setItem('size', 'huge');
    serveSession(null);

    const screen = await startApp('/forgot-password');

    expect(screen.find('.el-button.secondary-btn').className).toContain('el-button--large');
    expect(document.querySelector('.el-button--huge')).toBeNull();
  });

  it('菜单中没有的地址显示 404', async () => {
    const screen = await startApp('/system/unknown');

    expect(screen.text()).toContain('404');
  });

  describe('会话恢复失败', () => {
    it.each([
      ['服务不可用', fail('不可用', 503), '浏览器会话请求失败（HTTP 503）'],
      ['网络中断', offline, 'Network Error'],
      ['应答属于其他客户端', ok({ access_token: TOKEN, client_id: 'other', expire_in: 3600 }), '浏览器会话恢复响应契约错误']
    ])('%s时说明原因并允许重试，不当作未登录', async (_name, reply, reason) => {
      backend.on('POST /auth/browser-session', reply);

      const screen = await startApp('/system/post');

      expect(screen.text()).toContain('会话恢复失败');
      expect(screen.text()).toContain(reason);
      expect(messages()).toEqual([reason]);
      await screen.click('重试');
      expect(navigations).toEqual(['reload']);
    });

    it('菜单加载失败时同样停止，并清除已获得的令牌', async () => {
      backend.on('GET /system/menu/getRouters', fail('菜单加载失败'));

      const screen = await startApp('/system/post');

      expect(screen.text()).toContain('菜单加载失败');
      expect(useUserStore().token).toBe('');
    });

    it('失败后不会自动重试', async () => {
      backend.on('POST /auth/browser-session', fail('不可用', 503));
      await startApp('/system/post');

      await router.push('/index');
      await settle();

      expect(restores()).toBe(1);
    });
  });

  /** 页面顶部的进度条。 */
  const progress = () => document.querySelector('#nprogress .bar');

  it.each([
    ['进入页面', () => ok([])],
    ['没有会话', () => fail('未登录', 401)],
    ['菜单加载失败', () => fail('菜单加载失败')]
  ])('打开期间顶部显示进度条，%s后消失', async (_case, reply) => {
    let finish = () => {};
    backend.on('GET /system/menu/getRouters', () => new Promise((resolve) => (finish = () => resolve(reply()))));
    const opening = startApp('/index');
    await vi.waitFor(() => expect(progress()).not.toBeNull());
    expect(document.querySelector('#nprogress .spinner')).toBeNull();

    finish();
    await opening;

    await vi.waitFor(() => expect(progress()).toBeNull(), { timeout: 2000 });
  });

  it('恢复过程中显示加载状态', async () => {
    let finish = (_: unknown) => {};
    backend.on('GET /system/menu/getRouters', () => new Promise((resolve) => (finish = resolve)));
    const opening = startApp('/index');

    await vi.waitFor(() => expect(document.querySelector('[aria-label="正在恢复会话"]')).not.toBeNull());
    finish(ok([]));
    await opening;
    await settle();

    expect(currentPath()).toBe('/index');
    expect(document.querySelector('[aria-label="正在恢复会话"]')).toBeNull();
  });

  describe('使用中会话失效', () => {
    it('只提示一次，清除登录状态并带上当前地址转到登录页', async () => {
      const screen = await startApp('/system/post?status=0');
      serveSession(null);
      backend.on('GET /system/post/list', fail('未登录', 401)).on('GET /system/post/deptTree', fail('未登录', 401));

      await screen.click('搜索');

      expect(messages()).toEqual(['登录状态已过期，请重新登录']);
      expect(router.currentRoute.value.path).toBe('/login');
      expect(router.currentRoute.value.query).toEqual({ redirect: '/system/post?status=0' });
      expect(router.hasRoute('Post')).toBe(false);
      expect(useUserStore().permissions).toEqual([]);
    });
  });

  it('恢复过程中令牌失效时转到登录页，不提示过期', async () => {
    backend.on('GET /system/user/getInfo', fail('未登录', 401));

    await startApp('/system/post');

    expect(router.currentRoute.value.path).toBe('/login');
    expect(messages()).toEqual([]);
  });

  it('读取用户信息失败时停止并说明原因', async () => {
    backend.on('GET /system/user/getInfo', fail('用户信息不可用'));

    const screen = await startApp('/system/post');

    expect(screen.text()).toContain('会话恢复失败');
    expect(screen.text()).toContain('用户信息不可用');
  });

  describe('其他标签页', () => {
    it.each([
      ['退出登录', 'logout', 'anonymous'],
      ['切换账号', 'changed', 'unknown']
    ])('%s时清除本页登录状态并刷新', async (_name, action, state) => {
      await startApp('/index');

      await otherTab(JSON.stringify({ action }));

      expect(useUserStore().token).toBe('');
      expect(useUserStore().bootstrapState).toBe(state);
      expect(navigations).toEqual(['reload']);
    });

    it('退出后在刷新前提示会话已结束', async () => {
      const screen = await startApp('/index');

      await otherTab(JSON.stringify({ action: 'logout' }));

      expect(screen.text()).toContain('会话已结束');
      await screen.click('重新登录');
      expect(navigations).toEqual(['reload', 'reload']);
    });

    it.each([
      ['其他键', JSON.stringify({ action: 'logout' }), 'language'],
      ['删除事件', null, sessionEvent],
      ['无法解析的内容', '{', sessionEvent],
      ['未知动作', JSON.stringify({ action: 'other' }), sessionEvent]
    ])('忽略%s', async (_name, value, key) => {
      await startApp('/index');

      await otherTab(value, key);

      expect(useUserStore().token).toBe(TOKEN);
      expect(navigations).toEqual([]);
    });
  });

  describe('退出登录', () => {
    it('确认后删除服务端会话、关闭标签页并转到登录页', async () => {
      const screen = await startApp('/system/post');
      serveSession(null);

      await screen.chooseFrom('打开用户菜单', '退出登录');
      await confirm();

      expect(backend.last('DELETE /auth/browser-session').headers).toMatchObject({ 'x-xsrf-token': 'csrf-token' });
      expect(router.currentRoute.value.path).toBe('/login');
      expect(router.currentRoute.value.query).toEqual({ redirect: '/system/post' });
      expect(useUserStore().token).toBe('');
      expect(messages()).toEqual([]);
    });

    it('取消时保持登录', async () => {
      const screen = await startApp('/system/post');

      await screen.chooseFrom('打开用户菜单', '退出登录');
      await dismiss();

      expect(currentPath()).toBe('/system/post');
      expect(backend.calls('DELETE /auth/browser-session')).toHaveLength(0);
    });

    it('服务端没有确认时说明情况，本地仍然退出', async () => {
      const screen = await startApp('/system/post');
      serveSession(null);
      backend.on('DELETE /auth/browser-session', fail('不可用', 503));

      await screen.chooseFrom('打开用户菜单', '退出登录');
      await confirm();

      expect(messages()).toEqual(['本地会话已清除，服务端注销未确认，请重试退出或联系管理员']);
      expect(router.currentRoute.value.path).toBe('/login');
    });
  });

  it('测试环境关闭实时推送时不建立连接', async () => {
    await startApp('/index');

    expect(connections).toEqual([]);
  });
});
