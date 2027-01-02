import { usePermissionStore } from '@/store/modules/permission';
import { useSettingsStore } from '@/store/modules/settings';
import { useUserStore } from '@/store/modules/user';
import { CLIENT_ID, currentPath, serveSession, startApp, TOKEN } from '../../support/app';
import { backend, fail, offline, ok, page } from '../../support/backend';
import { connections, navigations } from '../../support/browser';
import { confirm, confirmation, dismiss, mainContent, messages, settle } from '../../support/screen';
import { directory, menu } from '../../support/shell';

const menus = [directory('System', '/system', '系统管理', [menu('Post', 'post', 'system/post/index', '岗位管理')])];
const session = { menus };
const sessionEvent = 'infoq:browser-session:react';
const change = (action: string, more: object = {}) => JSON.stringify({ scope: 'react', clientId: CLIENT_ID, action, ...more });
const otherTab = async (newValue: string | null, key = sessionEvent) => {
  window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  await settle();
};
const restores = () => backend.calls('POST /auth/browser-session').length;
const LOGIN = '/login?redirect=%2Fsystem%2Fpost';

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

    expect(currentPath()).toBe('/login?redirect=%2Fsystem%2Fpost%3Fstatus%3D0');
    expect(messages()).toEqual([]);
    serveSession(session);
    await screen.fill({ 用户名: 'admin', 密码: 'admin123' });
    await screen.click('登录');

    expect(currentPath()).toBe('/system/post?status=0');
    expect(screen.text()).toContain('岗位管理');
    expect(screen.has('新增')).toBe(true);
    expect(backend.last('GET /system/post/list').headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('已有会话时直接恢复并进入动态菜单页面，只恢复和加载一次', async () => {
    const screen = await startApp('/system/post');

    expect(backend.last('POST /auth/browser-session').headers).toMatchObject({
      'x-xsrf-token': 'csrf-token',
      'x-infoq-browser-session': 'react',
      clientid: CLIENT_ID
    });
    expect(currentPath()).toBe('/system/post');
    expect(screen.text()).toContain('系统管理');
    expect([restores(), backend.calls('GET /system/menu/getRouters').length]).toEqual([1, 1]);
  });

  it('开启动态标题后显示页面名称，发送请求不会改回系统名称', async () => {
    await startApp('/system/post');
    useSettingsStore.getState().update({ dynamicTitle: true });

    await mainContent().click('搜索');

    expect(document.title).toBe('岗位管理 - InfoQ Admin');
  });

  it('未开启动态标题时始终显示系统名称', async () => {
    await startApp('/system/post');

    expect(document.title).toBe('InfoQ Admin');
  });

  it.each(['/login', '/register', '/forgot-password'])('没有登录时 %s 直接打开，不恢复会话', async (path) => {
    await startApp(path);

    expect(currentPath()).toBe(path);
    expect(restores()).toBe(0);
  });

  it('第三方登录回调不恢复旧会话', async () => {
    const screen = await startApp('/oauth/callback?error=denied');

    expect(screen.text()).toContain('第三方登录失败');
    expect(restores()).toBe(0);
  });

  it('访问根地址时进入首页', async () => {
    await startApp('/');

    expect(currentPath()).toBe('/index');
  });

  it('菜单中没有的地址显示 404', async () => {
    const screen = await startApp('/system/unknown');

    expect(screen.text()).toContain('404');
  });

  describe('会话恢复失败', () => {
    it.each([
      ['服务不可用', fail('不可用', 503), '浏览器会话操作失败（503）'],
      ['网络中断', offline, '浏览器会话请求失败，请检查网络后重试'],
      ['应答属于其他客户端', ok({ access_token: TOKEN, client_id: 'other', expire_in: 3600 }), '浏览器会话恢复响应无效']
    ])('%s时说明原因并允许重试，不当作未登录', async (_name, reply, reason) => {
      backend.on('POST /auth/browser-session', reply);

      const screen = await startApp('/system/post');

      expect(screen.text()).toContain('会话初始化失败');
      expect(screen.text()).toContain(reason);
      expect(restores()).toBe(1);
      serveSession(session);
      await screen.click('重试');
      expect(screen.has('新增')).toBe(true);
    });

    it('重试后仍然失败时继续显示原因', async () => {
      backend.on('POST /auth/browser-session', fail('不可用', 503));
      const screen = await startApp('/system/post');

      await screen.click('重试');

      expect(screen.text()).toContain('会话初始化失败');
      expect(restores()).toBe(2);
    });

    it.each([
      ['菜单', 'GET /system/menu/getRouters'],
      ['用户信息', 'GET /system/user/getInfo']
    ])('%s加载失败时同样停止，并清除已获得的令牌', async (name, route) => {
      backend.on(route, fail(`${name}加载失败`));

      const screen = await startApp('/system/post');

      expect(screen.text()).toContain(`${name}加载失败`);
      expect(useUserStore.getState().token).toBe('');
    });
  });

  it('恢复过程中显示加载状态，不显示页面内容', async () => {
    let finish = (_: unknown) => {};
    backend.on('GET /system/menu/getRouters', () => new Promise((resolve) => (finish = resolve)));
    const opening = startApp('/system/post');
    await vi.waitFor(() => expect(backend.calls('GET /system/menu/getRouters')).toHaveLength(1));

    expect(document.querySelector('.ant-spin')).not.toBeNull();
    expect(document.querySelector('.layout-shell')).toBeNull();
    finish(ok(menus));
    await opening;
    await settle();

    expect(document.querySelector('.layout-shell')).not.toBeNull();
  });

  describe('使用中会话失效', () => {
    it('多个请求同时失效也只询问一次，确定后到登录页并记住原来的地址', async () => {
      await startApp('/system/post?status=0');
      serveSession(null);
      backend.on('GET /system/post/list', fail('未登录', 401)).on('GET /system/post/deptTree', fail('未登录', 401));

      await mainContent().click('搜索');

      expect(confirmation()).toBe('登录状态已过期，请重新登录');
      expect(useUserStore.getState().permissions).toEqual([]);
      await confirm();
      expect(currentPath()).toBe('/login?redirect=%2Fsystem%2Fpost%3Fstatus%3D0');
      expect(messages()).toEqual([]);
    });

    it('取消重新登录时同样不能继续使用原页面', async () => {
      await startApp('/system/post');
      serveSession(null);
      backend.on('GET /system/post/list', fail('未登录', 401));

      await mainContent().click('搜索');
      await dismiss();

      expect(currentPath()).toBe(LOGIN);
    });
  });

  it('恢复过程中令牌失效时不能进入页面', async () => {
    backend.on('GET /system/user/getInfo', fail('未登录', 401));

    const screen = await startApp('/system/post');
    await dismiss();

    expect(currentPath()).toBe(LOGIN);
    expect(screen.has('新增')).toBe(false);
  });

  describe('其他标签页', () => {
    it.each(['logout', 'bound'])('登录状态变化（%s）时清除本页状态', async (action) => {
      await startApp('/system/post');
      serveSession(null);

      await otherTab(change(action));

      expect(useUserStore.getState()).toMatchObject({ token: '', permissions: [] });
      expect(currentPath()).toBe(LOGIN);
    });

    it('菜单返回前已在其他标签页退出时，不再使用返回的菜单', async () => {
      let finish = (_: unknown) => {};
      backend.on('GET /system/menu/getRouters', () => new Promise((resolve) => (finish = resolve)));
      const opening = startApp('/system/post');
      await vi.waitFor(() => expect(backend.calls('GET /system/menu/getRouters')).toHaveLength(1));
      serveSession(null);

      void otherTab(change('logout'));
      finish(ok(menus));
      await opening;
      await settle();

      expect(usePermissionStore.getState().menus).toEqual([]);
      expect(currentPath()).toBe(LOGIN);
    });

    it.each([
      ['其他键', change('logout'), 'language'],
      ['删除事件', null, sessionEvent],
      ['无法解析的内容', '{', sessionEvent],
      ['空内容', 'null', sessionEvent],
      ['文本内容', '"logout"', sessionEvent],
      ['未知动作', change('other'), sessionEvent],
      ['其他前端', change('logout', { scope: 'vue' }), sessionEvent],
      ['其他客户端', change('logout', { clientId: 'other' }), sessionEvent]
    ])('忽略%s', async (_name, value, key) => {
      await startApp('/index');

      await otherTab(value, key);

      expect(useUserStore.getState().token).toBe(TOKEN);
      expect(navigations).toEqual([]);
    });
  });

  describe('退出登录', () => {
    it('删除服务端会话、关闭标签页并转到登录页', async () => {
      const screen = await startApp('/system/post');
      serveSession(null);

      await screen.chooseFrom('打开用户菜单', '退出登录');

      expect(backend.last('DELETE /auth/browser-session').headers).toMatchObject({ 'x-xsrf-token': 'csrf-token' });
      expect(currentPath()).toMatch(/^\/login/);
      expect(useUserStore.getState().token).toBe('');
      expect(messages()).toEqual([]);
    });

    it('等待服务端确认时不显示页面内容，也不能重新登录', async () => {
      let finish = (_: unknown) => {};
      const screen = await startApp('/system/post');
      backend.on('DELETE /auth/browser-session', () => new Promise((resolve) => (finish = resolve)));

      await screen.chooseFrom('打开用户菜单', '退出登录');

      expect(screen.text()).toContain('正在退出，请稍候');
      expect(screen.has('新增')).toBe(false);
      serveSession(null);
      finish(ok());
      await settle();
      expect(currentPath()).toMatch(/^\/login/);
    });

    it('服务端没有确认时说明情况，可以重试退出', async () => {
      const screen = await startApp('/system/post');
      serveSession(null);
      backend.on('DELETE /auth/browser-session', fail('不可用', 503));

      await screen.chooseFrom('打开用户菜单', '退出登录');

      expect(screen.text()).toContain('退出未完成，服务端会话撤销未获确认，请重试退出');
      await screen.click('重试退出');
      expect(screen.text()).toContain('退出未完成');
      backend.on('DELETE /auth/browser-session');
      await screen.click('重试退出');
      expect(currentPath()).toBe(LOGIN);
    });
  });

  it('按配置建立实时推送，退出后断开', async () => {
    const screen = await startApp('/index');
    expect(connections.map((item) => String(item.url))).toEqual([`/dev-api/resource/sse?Authorization=Bearer ${TOKEN}&clientid=${CLIENT_ID}`]);
    serveSession(null);

    await screen.chooseFrom('打开用户菜单', '退出登录');

    expect(connections[0].closed).toBe(true);
  });
});
