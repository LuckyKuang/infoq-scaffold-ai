import { createElement, StrictMode, useEffect, useState } from 'react';
import OAuthCallbackPage from '@/pages/oauth-callback';
import { CLIENT_ID, currentPath, open, serveSession, TOKEN } from '../../support/app';
import { backend, fail, ok } from '../../support/backend';
import { settle } from '../../support/screen';

const openCallback = (query: string) => open(OAuthCallbackPage, { permissions: null, at: `/oauth/callback${query}` });

describe('第三方登录回调页', () => {
  beforeEach(() => {
    serveSession();
    backend.on('POST /auth/oauth/ticket', ok({ access_token: TOKEN }));
  });

  it('用票据换取登录并进入原来的页面', async () => {
    await openCallback('?loginTicket=ticket-1&redirect=%2Fuser%2Fprofile');

    const call = backend.last('POST /auth/oauth/ticket');
    expect(call.body).toEqual({ loginTicket: 'ticket-1', clientId: CLIENT_ID, grantType: 'oauth' });
    expect(call.headers).toMatchObject({ isencrypt: 'true' });
    expect(backend.last('PUT /auth/browser-session').headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(currentPath()).toBe('/user/profile');
  });

  it('票据只能使用一次，开发模式下重复渲染也只提交一次', async () => {
    // 严格模式只对后加入的内容重复执行副作用
    const Later = () => {
      const [ready, setReady] = useState(false);
      useEffect(() => setReady(true), []);
      return ready && createElement(StrictMode, null, createElement(OAuthCallbackPage));
    };
    await open(Later, { permissions: null, at: '/oauth/callback?loginTicket=ticket-1' });

    expect(backend.calls('POST /auth/oauth/ticket')).toHaveLength(1);
    expect(currentPath()).toBe('/index');
  });

  it('没有指定回跳地址时进入首页', async () => {
    await openCallback('?loginTicket=ticket-1');

    expect(currentPath()).toBe('/index');
  });

  it('等待结果时提示正在处理', async () => {
    let finish = (_: unknown) => {};
    backend.on('POST /auth/oauth/ticket', () => new Promise((resolve) => (finish = resolve)));

    const screen = await openCallback('?loginTicket=ticket-1');

    expect(screen.text()).toContain('正在完成第三方登录');
    finish(fail('票据已失效'));
    await settle();
  });

  it.each([
    ['?error=denied&message=%E7%94%A8%E6%88%B7%E5%8F%96%E6%B6%88%E6%8E%88%E6%9D%83', '用户取消授权'],
    ['?error=denied', '第三方登录失败，请重新登录'],
    ['', '登录凭据缺失，请重新登录'],
    ['?loginTicket=', '登录凭据缺失，请重新登录'],
    ['?error=', '登录凭据缺失，请重新登录'],
    ['?loginTicket=ticket-1&redirect=%2F%2Fevil.example', '登录回跳地址无效，请从站内页面重新进入'],
    ['?loginTicket=ticket-1&redirect=%2Findex&redirect=%2Fuser%2Fprofile', '登录回跳地址无效，请从站内页面重新进入'],
    ['?loginTicket=ticket-1&redirect', '登录回跳地址无效，请从站内页面重新进入']
  ])('参数为 %s 时不换取登录并说明“%s”', async (query, message) => {
    const screen = await openCallback(query);

    expect(screen.text()).toContain(message);
    expect(backend.calls('POST /auth/oauth/ticket')).toHaveLength(0);
  });

  it('换取失败时显示后端原因，可以返回登录页', async () => {
    backend.on('POST /auth/oauth/ticket', fail('该账号未注册')).on('GET /auth/code').on('GET /auth/oauth/providers');
    const screen = await openCallback('?loginTicket=ticket-1');
    expect(screen.text()).toContain('该账号未注册');

    await screen.click('返回登录');

    expect(currentPath()).toBe('/login');
  });
});
