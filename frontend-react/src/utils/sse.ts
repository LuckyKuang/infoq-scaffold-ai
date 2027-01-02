import { runtimeConfig } from '@/config/runtime';
import { getToken } from '@/utils/auth';
import { useNoticeStore } from '@/store/modules/notice';

let eventSource: EventSource | undefined;
let activeUrl = '';

/** 实时连接的地址，带当前登录信息。 */
export const withCredentials = (url: string) => `${url}?Authorization=Bearer ${getToken()}&clientid=${runtimeConfig.clientId}`;

/** 收到新消息的通知后刷新消息列表；心跳等其他内容忽略。 */
export const handlePush = ({ data }: MessageEvent) => {
  let type: unknown;
  try {
    type = JSON.parse(data)?.type;
  } catch {
    // 普通文字不是通知
  }
  if (type === 'message') void useNoticeStore.getState().refresh();
};

export const closeSSE = () => {
  eventSource?.close();
  eventSource = undefined;
  activeUrl = '';
};

/** 建立连接；已有相同的连接时保持不变。断开后由浏览器自动重连。 */
export const initSSE = (baseUrl: string) => {
  const url = withCredentials(baseUrl);
  if (activeUrl === url) return;
  closeSSE();
  if (!runtimeConfig.sse || !getToken()) return;
  activeUrl = url;
  eventSource = new EventSource(url);
  eventSource.onmessage = handlePush;
};
