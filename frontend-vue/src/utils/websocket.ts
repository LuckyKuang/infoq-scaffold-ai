import { runtimeConfig } from '@/config/runtime';
import { getToken } from '@/utils/auth';
import { useNoticeStore } from '@/store/modules/notice';

let closeCurrent: (() => void) | undefined;

/** 断开连接，同时停止重连和心跳。 */
export const closeWebSocket = () => {
  closeCurrent?.();
  closeCurrent = undefined;
};

/** 建立连接，收到消息事件后刷新未读消息；始终只保留最近建立的一个连接。 */
export const initWebSocket = (baseUrl: string) => {
  closeWebSocket();
  if (!runtimeConfig.websocket || !getToken()) return;

  const { close } = useWebSocket(`${baseUrl}?Authorization=Bearer ${getToken()}&clientid=${runtimeConfig.clientId}`, {
    autoReconnect: {
      // 重连最大次数
      retries: 3,
      // 重连间隔
      delay: 1000,
      onFailed() {
        console.error('websocket重连失败');
      }
    },
    heartbeat: {
      message: JSON.stringify({ type: 'ping' }),
      // 发送心跳的间隔（VueUse 15 起由 scheduler 取代 interval 选项）
      scheduler: (cb) => useIntervalFn(cb, 10000, { immediate: false }),
      // 接收到心跳response的超时时间
      pongTimeout: 2000
    },
    onMessage: (_, { data }) => {
      try {
        const event = JSON.parse(data) as { type?: string };
        if (event.type === 'message') {
          void useNoticeStore().refresh();
        }
      } catch {
        // 只处理结构化消息刷新事件，其他 WebSocket 载荷不进入个人消息盒子。
      }
    }
  });
  closeCurrent = close;
};
