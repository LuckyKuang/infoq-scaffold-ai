import { useNoticeStore } from '@/store/modules/notice';
import { useTagsViewStore } from '@/store/modules/tagsView';
import { useUserStore } from '@/store/modules/user';
import { bindBrowserSession, clearBrowserSessionCsrf, deleteBrowserSession, logout, restoreBrowserSession } from '@/api/login';
import { getToken } from '@/utils/auth';
import { CLIENT_ID, open, serveSession, TOKEN } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import { settle } from '../../support/screen';

const Blank = { render: () => null };
const session = { access_token: TOKEN, client_id: CLIENT_ID, expire_in: 3600 };
const text =
  (body: string, status = 200) =>
  () =>
    new Response(body, { status });
const order = () => backend.calls().map((call) => `${call.method} ${call.path.replace('/auth/', '')}`);
/** 让接口停住，直到调用返回的函数。 */
const hold = (route: string, reply: unknown) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  backend.on(route, () => held.then(() => reply));
  return release;
};

describe('浏览器会话接口', () => {
  beforeEach(async () => {
    serveSession();
    await open(Blank, { permissions: null });
  });

  it('同一会话只获取一次 CSRF 令牌', async () => {
    await bindBrowserSession('token-1');
    await bindBrowserSession('token-2');

    expect(order()).toEqual(['GET browser-session/csrf', 'PUT browser-session', 'PUT browser-session']);
  });

  it('按调用顺序逐个执行，前一个失败不影响后一个', async () => {
    const release = hold('PUT /auth/browser-session', fail('不可用', 503));
    const bind = expect(bindBrowserSession('token-1')).rejects.toMatchObject({ status: 503, method: 'PUT' });
    const restore = restoreBrowserSession();
    await settle();
    expect(order()).toEqual(['GET browser-session/csrf', 'PUT browser-session']);

    release();

    await bind;
    await expect(restore).resolves.toEqual(session);
    expect(backend.last('POST /auth/browser-session').headers).not.toHaveProperty('authorization');
  });

  it('删除会话后重新获取 CSRF 令牌，删除失败时也一样', async () => {
    backend.on('DELETE /auth/browser-session', fail('不可用', 503));
    await expect(deleteBrowserSession()).rejects.toMatchObject({ status: 503 });

    await bindBrowserSession('token-1');

    expect(backend.calls('GET /auth/browser-session/csrf')).toHaveLength(2);
  });

  it('恢复返回 401 后丢弃旧 CSRF 令牌', async () => {
    backend.on('POST /auth/browser-session', fail('没有会话', 401));
    await expect(restoreBrowserSession()).rejects.toMatchObject({ status: 401 });

    await bindBrowserSession('token-1');

    expect(backend.calls('GET /auth/browser-session/csrf')).toHaveLength(2);
  });

  it('获取期间会话被清除时，晚到的 CSRF 令牌不再保留', async () => {
    const release = hold('GET /auth/browser-session/csrf', ok({ token: 'old', headerName: 'X-XSRF-TOKEN' }));
    const binding = bindBrowserSession('token-1');
    await settle();

    clearBrowserSessionCsrf();
    release();
    await binding;
    serveSession();
    await bindBrowserSession('token-2');

    expect(backend.last('PUT /auth/browser-session').headers['x-xsrf-token']).toBe('csrf-token');
  });

  it.each([ok(), ok({}), ok({ token: '', headerName: 'X-XSRF-TOKEN' }), ok({ token: 'a', headerName: 'OTHER' })])(
    'CSRF 应答不完整时拒绝继续 %j',
    async (reply) => {
      backend.on('GET /auth/browser-session/csrf', reply);

      await expect(bindBrowserSession('token-1')).rejects.toThrow('浏览器会话 CSRF 响应契约错误');

      expect(backend.calls('PUT /auth/browser-session')).toHaveLength(0);
    }
  );

  it.each([
    null,
    {},
    { ...session, access_token: 1 },
    { ...session, access_token: '' },
    { ...session, client_id: 'other' },
    { ...session, expire_in: '3600' },
    { ...session, expire_in: 0 }
  ])('恢复应答不完整时拒绝 %j', async (data) => {
    backend.on('POST /auth/browser-session', ok(data));

    await expect(restoreBrowserSession()).rejects.toThrow('浏览器会话恢复响应契约错误');
  });

  it.each([
    [text('<html>'), 502, '浏览器会话响应不是有效 JSON'],
    [text('{"code":401}'), 502, '浏览器会话 HTTP 与响应状态不一致'],
    [text('null'), 502, '浏览器会话 HTTP 与响应状态不一致'],
    [text('{"code":201}', 201), 201, '浏览器会话请求失败（HTTP 201）']
  ])('异常应答不能当作成功 %#', async (reply, status, message) => {
    backend.on('PUT /auth/browser-session', reply);

    await expect(bindBrowserSession('token-1')).rejects.toMatchObject({ status, message });
  });

  describe('50 秒没有应答时中断', () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }));

    it.each([
      ['绑定', 'PUT /auth/browser-session', () => bindBrowserSession('token-1')],
      ['撤销', 'POST /auth/logout', () => logout('token-1')]
    ])('%s', async (_name, route, action) => {
      hold(route, ok());
      const result = expect(action()).rejects.toMatchObject({ name: 'AbortError' });
      await settle();

      vi.advanceTimersByTime(50_000);

      await result;
    });

    it('正常应答后不留下定时器', async () => {
      await bindBrowserSession('token-1');
      await logout('token-1');

      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it.each([fail('失败'), fail('失败', 401), ok()])('撤销登录只有明确成功才算成功 %j', async (reply) => {
    backend.on('POST /auth/logout', text(JSON.stringify(reply), reply.code === 401 ? 401 : 200));

    const result = logout('token-1');

    await (reply.code === 200 ? expect(result).resolves.toBeUndefined() : expect(result).rejects.toThrow('新登录会话撤销失败'));
    expect(backend.last('POST /auth/logout').headers).toMatchObject({ authorization: 'Bearer token-1', clientid: CLIENT_ID });
  });

  it.each(['//evil.example/api', 'https://evil.example', '/a b', '/'])('接口前缀 %s 不是规范的同源地址时不发送令牌', async (apiBase) => {
    window.__INFOQ_CONFIG__ = { apiBase };
    try {
      await expect(bindBrowserSession('token-1')).rejects.toThrow('浏览器会话必须通过规范的同源 API 前缀访问');
      await expect(logout('token-1')).rejects.toThrow('会话撤销必须通过规范的同源 API 前缀访问');
    } finally {
      delete window.__INFOQ_CONFIG__;
    }
    expect(backend.calls()).toEqual([]);
  });
});

describe('登录状态', () => {
  const credentials = { username: 'admin', password: 'admin123' } as never;
  const profile = (data: object) => backend.on('GET /system/user/getInfo', ok(data));
  const user = { userId: 1, userName: 'admin', nickName: '管理员', avatar: '' };

  beforeEach(async () => {
    serveSession();
    backend.on('POST /auth/login', ok({ access_token: 'new-token' })).on('POST /auth/oauth/ticket', ok({ access_token: 'new-token' }));
    await open(Blank, { permissions: null });
  });

  it.each([
    ['密码登录', () => useUserStore().login(credentials), 'POST /auth/login'],
    ['第三方登录', () => useUserStore().loginByOAuthTicket('ticket-1'), 'POST /auth/oauth/ticket']
  ])('%s期间在别处退出时，新登录作废并撤销', async (_name, login, route) => {
    const release = hold(route, ok({ access_token: 'new-token' }));
    const result = expect(login()).rejects.toThrow('登录期间会话已发生变化，请重新登录');
    await settle();

    useUserStore().invalidateSession();
    release();

    await result;
    expect(getToken()).toBeNull();
    expect(backend.calls('PUT /auth/browser-session')).toHaveLength(0);
    expect(backend.last('POST /auth/logout').headers.authorization).toBe('Bearer new-token');
  });

  it('绑定期间在别处退出时同样作废', async () => {
    const release = hold('PUT /auth/browser-session', ok());
    const result = expect(useUserStore().login(credentials)).rejects.toThrow('登录期间会话已发生变化');
    await settle();

    useUserStore().invalidateSession();
    release();

    await result;
    expect(getToken()).toBeNull();
  });

  it('绑定失败且撤销也失败时提示联系管理员', async () => {
    backend.on('PUT /auth/browser-session', fail('不可用', 503)).on('POST /auth/logout', fail('不可用'));

    await expect(useUserStore().login(credentials)).rejects.toThrow('浏览器会话绑定失败，且新登录会话撤销未确认，请重新登录并联系管理员');
  });

  it.each([
    ['密码登录', () => useUserStore().login(credentials), 'POST /auth/login'],
    ['第三方登录', () => useUserStore().loginByOAuthTicket('ticket-1'), 'POST /auth/oauth/ticket']
  ])('退出尚未完成时，%s等待退出结束', async (_name, login, route) => {
    await useUserStore().login(credentials);
    backend.forget();
    const release = hold('DELETE /auth/browser-session', ok());
    const leaving = Promise.all([useUserStore().logout(), useUserStore().logout()]);
    const entering = login();
    await settle();
    expect(backend.calls(route)).toHaveLength(0);

    release();
    await leaving;
    await entering;

    expect(backend.calls('DELETE /auth/browser-session')).toHaveLength(1);
    expect(getToken()).toBe('new-token');
  });

  it.each([
    ['密码登录', () => useUserStore().login(credentials), 'POST /auth/login', { username: 'admin', password: 'admin123', grantType: 'password' }],
    ['第三方登录', () => useUserStore().loginByOAuthTicket('ticket-1'), 'POST /auth/oauth/ticket', { loginTicket: 'ticket-1', grantType: 'oauth' }]
  ])('%s先清除上一个用户的信息，再提交本客户端的登录请求', async (_name, login, route, body) => {
    const store = useUserStore();
    await store.getInfo();
    useTagsViewStore().addView({ path: '/system/role', name: 'Role', meta: { title: '角色管理' } } as never);
    const release = hold(route, ok({ access_token: 'new-token' }));
    const entering = login();
    await settle();

    expect(store).toMatchObject({ permissions: [], roles: [], userId: '' });
    expect(useTagsViewStore().visitedViews).toEqual([]);
    expect(backend.last(route).body).toEqual({ ...body, clientId: CLIENT_ID });

    release();
    await entering;
  });

  it('登录和退出通知其他标签页，通知不包含令牌', async () => {
    const write = vi.spyOn(localStorage, 'setItem');

    await useUserStore().login(credentials);
    await useUserStore().logout();

    const key = `infoq-browser-session:vue:${CLIENT_ID}`;
    expect(write.mock.calls).toEqual([
      [key, '{"action":"changed"}'],
      [key, '{"action":"logout"}']
    ]);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('没有头像时使用默认头像，有头像时使用自己的', async () => {
    const store = useUserStore();
    await store.getInfo();
    const fallback = store.avatar;
    expect(fallback).toContain('profile');
    for (const avatar of [null, '/a.png']) {
      profile({ user: { ...user, avatar }, roles: ['common'], permissions: ['a:b:c'] });
      await store.getInfo();
      expect(store.avatar).toBe(avatar ?? fallback);
    }
    expect(store).toMatchObject({ userId: 1, name: 'admin', nickname: '管理员', roles: ['common'], permissions: ['a:b:c'], profileLoaded: true });
  });

  it.each([
    [{ user, roles: null, permissions: [] }, '用户角色 必须是字符串数组'],
    [{ user, roles: ['common'], permissions: [1] }, '用户权限 必须是字符串数组']
  ])('角色或权限格式错误时不授予任何权限 %#', async (data, message) => {
    profile(data);

    await expect(useUserStore().getInfo()).rejects.toThrow(message);

    expect(useUserStore()).toMatchObject({ roles: [], permissions: [], profileLoaded: false });
  });

  describe('恢复会话期间在别处退出', () => {
    it.each([
      ['恢复令牌', 'POST /auth/browser-session', ok(session)],
      ['恢复失败', 'POST /auth/browser-session', fail('不可用', 503)],
      ['读取用户信息', 'GET /system/user/getInfo', ok({ user, roles: [], permissions: [] })],
      ['读取菜单', 'GET /system/menu/getRouters', ok([])]
    ])('%s晚到时不恢复登录', async (_name, route, reply) => {
      const release = hold(route, reply);
      const restoring = useUserStore().bootstrap();
      await settle();

      useUserStore().invalidateSession();
      release();

      await expect(restoring).resolves.toBe(false);
      expect(useUserStore()).toMatchObject({ token: '', permissions: [], bootstrapState: 'anonymous' });
    });
  });

  it('同时恢复只发送一次请求', async () => {
    const store = useUserStore();

    await expect(Promise.all([store.bootstrap(), store.bootstrap()])).resolves.toEqual([true, true]);

    expect(backend.calls('POST /auth/browser-session')).toHaveLength(1);
    await expect(store.bootstrap()).resolves.toBe(false);
  });

  it('CSRF 接口返回 401 不代表没有登录，按恢复失败处理', async () => {
    backend.on('GET /auth/browser-session/csrf', fail('未知', 401));

    await expect(useUserStore().bootstrap()).rejects.toThrow('HTTP 401');

    expect(useUserStore().bootstrapState).toBe('failed');
  });

  it('退出时清除消息等个人数据', async () => {
    backend.on('GET /system/message/list', page([{ messageId: 1, title: '通知' }])).on('GET /system/message/unread-count', ok(1));
    await useNoticeStore().refresh();

    useUserStore().invalidateSession();

    expect(useNoticeStore().state).toMatchObject({ notices: [], unreadCount: 0 });
  });

  it('更换头像后立即生效', () => {
    useUserStore().setAvatar('/new.png');

    expect(useUserStore().avatar).toBe('/new.png');
  });
});
