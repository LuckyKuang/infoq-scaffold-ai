import { runtimeConfig } from '@/config/runtime';
import { getToken } from '@/utils/auth';
import { handlePush, withCredentials } from '@/utils/sse';

const HEARTBEAT_INTERVAL = 10_000;
const RECONNECT_DELAY = 3_000;

let socket: WebSocket | undefined;
let activeUrl = '';
let heartbeat: ReturnType<typeof setInterval> | undefined;
let reconnect: ReturnType<typeof setTimeout> | undefined;

export const closeWebSocket = () => {
  clearInterval(heartbeat);
  clearTimeout(reconnect);
  activeUrl = '';
  if (socket) {
    socket.onclose = null;
    socket.onmessage = null;
    socket.close();
    socket = undefined;
  }
};

/** 建立连接；已有相同的连接时保持不变。断开后定时重连，直到退出登录。 */
export const initWebSocket = (baseUrl: string) => {
  const url = withCredentials(baseUrl);
  if (activeUrl === url) return;
  closeWebSocket();
  if (!runtimeConfig.websocket || !getToken()) return;
  activeUrl = url;
  const connection = new WebSocket(url);
  socket = connection;
  connection.onmessage = handlePush;
  connection.onopen = () => {
    heartbeat = setInterval(() => connection.send(JSON.stringify({ type: 'ping' })), HEARTBEAT_INTERVAL);
  };
  // 出错时浏览器随后也会触发关闭
  connection.onclose = () => {
    closeWebSocket();
    reconnect = setTimeout(() => initWebSocket(baseUrl), RECONNECT_DELAY);
  };
};
