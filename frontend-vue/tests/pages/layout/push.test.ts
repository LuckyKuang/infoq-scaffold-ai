import { initSSE } from '@/utils/sse';
import { initWebSocket } from '@/utils/websocket';
import { connections } from '../../support/browser';
import { useNoticeStore } from '@/store/modules/notice';
import { backend, ok, page } from '../../support/backend';
import { CLIENT_ID, closeApp, serveSession, TOKEN } from '../../support/app';
import { confirm, settle } from '../../support/screen';
import { openShell } from '../../support/shell';

afterEach(() => void delete window.__INFOQ_CONFIG__);

it('WebSocket 每 10 秒发送心跳，2 秒内没有应答时重新连接，离开后停止', async () => {
  window.__INFOQ_CONFIG__ = { websocket: true };
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await openShell('/system/post');
  const [socket] = connections;

  await vi.advanceTimersByTimeAsync(10_000);
  expect(socket.sent).toEqual(['{"type":"ping"}']);
  socket.push({ type: 'ping' });
  await vi.advanceTimersByTimeAsync(3_000);
  expect(connections).toHaveLength(1);

  await vi.advanceTimersByTimeAsync(7_000);
  expect(socket.sent).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(2_000);
  socket.onclose!({ code: 1000 });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(connections).toHaveLength(2);

  closeApp();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(connections[1]).toMatchObject({ closed: true, sent: [] });
  expect(connections).toHaveLength(2);
});

it.each([
  ['http:', 'ws://localhost:3000/test-api/resource/websocket'],
  ['https:', 'wss://localhost:3000/test-api/resource/websocket']
])('页面使用 %s 时连接 %s', async (protocol, address) => {
  window.__INFOQ_CONFIG__ = { websocket: true };
  vi.stubGlobal('location', new Proxy(window.location, { get: (target, key) => (key === 'protocol' ? protocol : Reflect.get(target, key)) }));

  await openShell('/system/post');

  expect(String(connections[0].url).split('?')[0]).toBe(address);
});

it('两种推送都关闭时不建立连接', async () => {
  window.__INFOQ_CONFIG__ = { sse: false, websocket: false };

  await openShell('/system/post');

  expect(connections).toEqual([]);
});

it('退出登录时尚未返回的消息不再显示', async () => {
  const late: (() => void)[] = [];
  const screen = await openShell('/system/post');
  const reply = (data: unknown) => () => new Promise((resolve) => late.push(() => resolve(data)));
  backend
    .on('GET /system/message/list', reply(page([{ messageId: 1, title: '上一个用户的消息', createTime: '2027-01-01 08:00:00', readTime: null }])))
    .on('GET /system/message/unread-count', reply(ok(5)));
  const refreshing = useNoticeStore().refresh();
  await vi.waitFor(() => expect(late).toHaveLength(2));

  serveSession(null);
  backend.on('GET /auth/code', ok({ captchaEnabled: false })).on('GET /auth/oauth/providers', ok([]));
  await screen.chooseFrom('打开用户菜单', '退出登录');
  await confirm();
  late.forEach((respond) => respond());
  await refreshing;

  expect(useNoticeStore().state).toEqual({ notices: [], unreadCount: 0, loading: false });
});

/** 服务端推送：收到消息事件后刷新未读数量。 */
describe.each([
  { name: 'SSE', path: '/resource/sse', config: { sse: true, websocket: false }, reconnects: 4, delay: 5000, initialize: initSSE },
  { name: 'WebSocket', path: '/resource/websocket', config: { sse: false, websocket: true }, reconnects: 3, delay: 1000, initialize: initWebSocket }
])('实时推送 $name', ({ path, config, reconnects, delay, initialize }) => {
  let unread = 0;
  const badge = () => document.querySelector('.el-badge__content')?.textContent;
  const openWithPush = async () => {
    window.__INFOQ_CONFIG__ = config;
    const screen = await openShell('/system/post');
    backend.on('GET /system/message/unread-count', () => ok(unread));
    return screen;
  };
  beforeEach(() => void (unread = 0));
  it('进入主界面后建立一个连接，地址带当前登录信息', async () => {
    await openWithPush();

    expect(connections).toHaveLength(1);
    const url = new URL(String(connections[0].url), 'http://localhost:3000');
    expect(url.pathname).toBe(`/test-api${path}`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ Authorization: `Bearer ${TOKEN}`, clientid: CLIENT_ID });
  });

  it('收到消息事件后更新未读数量，其他内容不影响', async () => {
    await openWithPush();
    backend.forget();

    for (const other of ['ping', '普通文字', { type: 'ping' }, { type: 'other' }]) connections[0].push(other);
    await settle();
    expect(backend.calls()).toEqual([]);

    for (unread of [3, 4]) {
      connections[0].push({ type: 'message' });
      await settle();
      expect(badge()).toBe(String(unread));
    }
  });

  it('退出登录时先断开，再注销会话，不再重连', async () => {
    const screen = await openWithPush();
    serveSession(null);
    let closedBefore: boolean[] = [];
    backend
      .on('GET /auth/code', ok({ captchaEnabled: false }))
      .on('GET /auth/oauth/providers', ok([]))
      .on('DELETE /auth/browser-session', () => {
        closedBefore = connections.map(({ closed }) => closed);
        return ok();
      });

    await screen.chooseFrom('打开用户菜单', '退出登录');
    await confirm();

    expect(closedBefore).toEqual([true]);
    expect(connections).toHaveLength(1);
  });

  it('再次建立连接时断开原来的连接', async () => {
    await openWithPush();

    initialize('/again');

    expect(connections.map(({ closed }) => closed)).toEqual([true, false]);
  });

  it(`连接断开后每隔 ${delay} 毫秒重连，最多 ${reconnects} 次`, async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await openWithPush();
    vi.useFakeTimers();
    const lose = () => {
      const last = connections.at(-1)!;
      last.readyState = 2;
      last.onerror?.(new Event('error'));
      last.onclose?.({ code: 1006 });
    };

    for (let attempt = 1; attempt <= reconnects; attempt++) {
      lose();
      vi.advanceTimersByTime(delay - 1);
      expect(connections).toHaveLength(attempt);
      vi.advanceTimersByTime(1);
      expect(connections).toHaveLength(attempt + 1);
    }
    expect(error).not.toHaveBeenCalled();
    lose();
    vi.advanceTimersByTime(delay * 10);

    expect(connections).toHaveLength(reconnects + 1);
    expect(error).toHaveBeenCalledOnce();
  });
});
