// @vitest-environment-options { "url": "https://admin.example.com/" }
import { connections } from '../../support/browser';
import { openShell } from '../../support/shell';

afterEach(() => void delete window.__INFOQ_CONFIG__);

it('通过 HTTPS 访问时使用加密的 WebSocket', async () => {
  window.__INFOQ_CONFIG__ = { websocket: true };

  await openShell('/system/post');

  expect(connections.map(({ url }) => String(url).split('?')[0])).toEqual(['wss://admin.example.com/test-api/resource/websocket']);
});
