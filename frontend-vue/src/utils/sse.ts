import { runtimeConfig } from '@/config/runtime';
import { getToken } from '@/utils/auth';
import { useNoticeStore } from '@/store/modules/notice';

let closeCurrent: (() => void) | undefined;

/** 断开连接并停止重连。 */
export const closeSSE = () => {
  closeCurrent?.();
  closeCurrent = undefined;
};

/** 建立连接，收到消息事件后刷新未读消息；始终只保留最近建立的一个连接。 */
export const initSSE = (baseUrl: string) => {
  closeSSE();
  if (!runtimeConfig.sse || !getToken()) return;

  const { data, close } = useEventSource(`${baseUrl}?Authorization=Bearer ${getToken()}&clientid=${runtimeConfig.clientId}`, [], {
    autoReconnect: {
      retries: 5,
      delay: 5000,
      onFailed() {
        console.error('Failed to connect after 5 retries');
      }
    }
  });
  closeCurrent = close;

  watch(data, () => {
    if (!data.value) return;
    try {
      const event = JSON.parse(data.value) as { type?: string };
      if (event.type === 'message') {
        void useNoticeStore().refresh();
      }
    } catch {
      // 只处理结构化消息刷新事件，其他 SSE 载荷不进入个人消息盒子。
    }
    // 清空后，连续收到相同内容时仍会触发
    data.value = null;
  });
};
