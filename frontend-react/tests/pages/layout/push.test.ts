import { initSSE } from '@/utils/sse';
import { initWebSocket } from '@/utils/websocket';
import { useNoticeStore } from '@/store/modules/notice';
import { CLIENT_ID, closeApp, serveSession, TOKEN } from '../../support/app';
import { backend, ok, page } from '../../support/backend';
import { connections } from '../../support/browser';
import { settle } from '../../support/screen';
import { openShell } from '../../support/shell';

const serveLogin = () => {
  serveSession(null);
  backend.on('GET /auth/code', ok({ captchaEnabled: false })).on('GET /auth/oauth/providers', ok([]));
};
afterEach(() => void delete window.__INFOQ_CONFIG__);

/** 服务端推送：收到消息事件后刷新未读数量。 */
describe.each([
  { name: 'SSE', path: '/resource/sse', config: { sse: true, websocket: false }, initialize: initSSE },
  { name: 'WebSocket', path: '/resource/websocket', config: { sse: false, websocket: true }, initialize: initWebSocket }
])('实时推送 $name', ({ path, config, initialize }) => {
  let unread = 0;
  const badge = () => document.querySelector('.layout-header .ant-badge-count')?.getAttribute('title');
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
    expect(url.pathname).toMatch(new RegExp(`${path}$`));
    expect(Object.fromEntries(url.searchParams)).toEqual({ Authorization: `Bearer ${TOKEN}`, clientid: CLIENT_ID });
  });

  it('收到消息事件后更新未读数量，其他内容不影响', async () => {
    await openWithPush();
    backend.forget();

    for (const other of ['ping', '普通文字', 'null', { type: 'ping' }, { type: 'other' }]) connections[0].push(other);
    await settle();
    expect(backend.calls()).toEqual([]);

    for (unread of [3, 4]) {
      connections[0].push({ type: 'message' });
      await settle();
      expect(badge()).toBe(String(unread));
    }
  });

  it('退出登录时先断开，再注销会话', async () => {
    const screen = await openWithPush();
    serveLogin();
    let closedBefore: boolean[] = [];
    backend.on('DELETE /auth/browser-session', () => {
      closedBefore = connections.map(({ closed }) => closed);
      return ok();
    });

    await screen.chooseFrom('打开用户菜单', '退出登录');

    expect(closedBefore).toEqual([true]);
    expect(connections).toHaveLength(1);
  });

  it('相同的地址不重复连接，地址改变时断开原来的连接', async () => {
    await openWithPush();

    initialize('/again');
    initialize('/again');

    expect(connections.map(({ closed }) => closed)).toEqual([true, false]);
  });

  it('没有登录时不建立连接', async () => {
    await openWithPush();
    await closeApp();

    initialize('/again');

    expect(connections).toHaveLength(1);
  });
});

it('两种推送都关闭时不建立连接', async () => {
  window.__INFOQ_CONFIG__ = { sse: false, websocket: false };

  await openShell('/system/post');

  expect(connections).toEqual([]);
});

it('WebSocket 每 10 秒发送心跳，断开 3 秒后重新连接，离开后停止', async () => {
  window.__INFOQ_CONFIG__ = { sse: false, websocket: true };
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await openShell('/system/post');

  await vi.advanceTimersByTimeAsync(20_000);
  expect(connections[0].sent).toEqual(['{"type":"ping"}', '{"type":"ping"}']);

  connections[0].onclose!({ code: 1006 });
  await vi.advanceTimersByTimeAsync(2_999);
  expect(connections).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(connections).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(10_000);
  expect([connections[0].sent.length, connections[1].sent.length]).toEqual([2, 1]);

  connections[1].onclose!({ code: 1006 });
  await closeApp();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(connections).toHaveLength(2);
});

it('退出登录时尚未返回的消息不再显示', async () => {
  const late: (() => void)[] = [];
  const screen = await openShell('/system/post');
  const reply = (data: unknown) => () => new Promise((resolve) => late.push(() => resolve(data)));
  backend
    .on('GET /system/message/list', reply(page([{ messageId: 1, title: '上一个用户的消息', createTime: '2027-01-01 08:00:00', readTime: null }])))
    .on('GET /system/message/unread-count', reply(ok(5)));
  const refreshing = useNoticeStore.getState().refresh();
  await vi.waitFor(() => expect(late).toHaveLength(2));
  serveLogin();

  const leaving = screen.chooseFrom('打开用户菜单', '退出登录');
  await vi.waitFor(() => expect(backend.calls('DELETE /auth/browser-session')).toHaveLength(1));
  late.forEach((respond) => respond());
  await Promise.all([refreshing, leaving]);

  expect(useNoticeStore.getState()).toMatchObject({ notices: [], unreadCount: 0 });
});
