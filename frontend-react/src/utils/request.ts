import { runtimeConfig } from '@/config/runtime';
import axios, { AxiosError, AxiosInstance, AxiosRequestConfig, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import FileSaver from 'file-saver';
import { HttpStatus } from '@/enums/RespEnum';
import { errorCode } from '@/utils/errorCode';
import { blobValidate, tansParams } from '@/utils/scaffold';
import cache from '@/utils/cache';
import { getLanguage } from '@/lang';
import { getToken } from '@/utils/auth';
import { decryptBase64, decryptWithAes, encryptBase64, encryptWithAes, generateAesKey } from '@/utils/crypto';
import { decrypt, encrypt } from '@/utils/jsencrypt';
import { getCurrentFullPath, navigateTo } from '@/utils/router-utils';
import { useUserStore } from '@/store/modules/user';
import modal from '@/utils/modal';

const encryptHeader = 'encrypt-key';

export const isRelogin = { show: false };

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object';

const requirePayloadRecord = (payload: unknown) => {
  if (!isRecord(payload)) {
    throw new Error('响应契约错误：响应体必须是对象');
  }
  return payload;
};

const readPayloadCode = (payload: unknown) => {
  const record = requirePayloadRecord(payload);
  if (!Object.prototype.hasOwnProperty.call(record, 'code')) {
    throw new Error('响应契约错误：缺少状态码 code');
  }
  const { code } = record;
  if (typeof code !== 'number' || !Number.isFinite(code)) {
    throw new Error('响应契约错误：状态码 code 必须是有限数字');
  }
  return code;
};

const validatePaginationPayload = (payload: unknown) => {
  const record = requirePayloadRecord(payload);
  const hasRows = Object.prototype.hasOwnProperty.call(record, 'rows');
  const hasTotal = Object.prototype.hasOwnProperty.call(record, 'total');
  if (!hasRows && !hasTotal) {
    return;
  }
  if (!Array.isArray(record.rows)) {
    throw new Error('响应契约错误：分页响应 rows 必须是数组');
  }
  if (typeof record.total !== 'number' || !Number.isFinite(record.total)) {
    throw new Error('响应契约错误：分页响应 total 必须是有限数字');
  }
};

/** 已经提示过的错误带上标记，页面不再重复提示。 */
const notified = (error: Error) => Object.assign(error, { notified: true });

type RequestInstance = {
  <T = unknown, D = unknown>(config: AxiosRequestConfig<D>): Promise<T>;
  request<T = unknown, D = unknown>(config: AxiosRequestConfig<D>): Promise<T>;
  get<T = unknown, D = unknown>(url: string, config?: AxiosRequestConfig<D>): Promise<T>;
  delete<T = unknown, D = unknown>(url: string, config?: AxiosRequestConfig<D>): Promise<T>;
  head<T = unknown, D = unknown>(url: string, config?: AxiosRequestConfig<D>): Promise<T>;
  options<T = unknown, D = unknown>(url: string, config?: AxiosRequestConfig<D>): Promise<T>;
  post<T = unknown, D = unknown>(url: string, data?: D, config?: AxiosRequestConfig<D>): Promise<T>;
  put<T = unknown, D = unknown>(url: string, data?: D, config?: AxiosRequestConfig<D>): Promise<T>;
  patch<T = unknown, D = unknown>(url: string, data?: D, config?: AxiosRequestConfig<D>): Promise<T>;
} & Omit<AxiosInstance, 'request' | 'get' | 'delete' | 'head' | 'options' | 'post' | 'put' | 'patch'>;

export const globalHeaders = () => ({
  Authorization: `Bearer ${getToken()}`,
  clientid: runtimeConfig.clientId
});

const service = axios.create({
  baseURL: runtimeConfig.apiBase,
  timeout: 50000,
  headers: {
    clientid: runtimeConfig.clientId,
    // 加密后的 body 是字符串，axios 默认会推断成 form-urlencoded，导致后端 @RequestBody 拒绝
    'Content-Type': 'application/json;charset=utf-8'
  },
  transitional: {
    clarifyTimeoutError: true
  }
});

const request = service as RequestInstance;

let lastSubmit: { url?: string; data: unknown; time: number } | null = null;
// 旧版本曾把最近一次请求体写入 sessionStorage，启动时清除残留
cache.session.remove('sessionObj');

service.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    config.headers['Content-Language'] = getLanguage();

    const isToken = config.headers?.isToken === false;
    const isRepeatSubmit = config.headers?.repeatSubmit === false;
    const isEncrypt = String(config.headers?.isEncrypt) === 'true';

    if (getToken() && !isToken) {
      config.headers.Authorization = `Bearer ${getToken()}`;
    }
    config.headers.clientid = runtimeConfig.clientId;

    if (config.method === 'get' && config.params) {
      let url = `${config.url}?${tansParams(config.params)}`;
      url = url.slice(0, -1);
      config.params = {};
      config.url = url;
    }

    // 请求体可能含密码等敏感字段，最近一次提交只保存在模块内存；FormData 无法按内容判重，直接跳过
    if (!isRepeatSubmit && (config.method === 'post' || config.method === 'put') && !(config.data instanceof FormData)) {
      const requestObj = {
        url: config.url,
        data: typeof config.data === 'object' ? JSON.stringify(config.data) : config.data,
        time: Date.now()
      };
      const interval = 500;
      if (lastSubmit && lastSubmit.data === requestObj.data && requestObj.time - lastSubmit.time < interval && lastSubmit.url === requestObj.url) {
        return Promise.reject(new Error('数据正在处理，请勿重复提交'));
      }
      lastSubmit = requestObj;
    }

    if (runtimeConfig.encrypt && isEncrypt && (config.method === 'post' || config.method === 'put')) {
      const aesKey = generateAesKey();
      config.headers[encryptHeader] = encrypt(encryptBase64(aesKey));
      config.data = typeof config.data === 'object' ? encryptWithAes(JSON.stringify(config.data), aesKey) : encryptWithAes(config.data, aesKey);
    }

    if (config.data instanceof FormData) {
      delete config.headers['Content-Type'];
    }

    return config;
  },
  (error: unknown) => Promise.reject(error)
);

service.interceptors.response.use(
  (res: AxiosResponse) => {
    if (runtimeConfig.encrypt) {
      const keyStr = res.headers[encryptHeader];
      if (keyStr) {
        const base64Str = decrypt(keyStr);
        const aesKey = decryptBase64(base64Str.toString());
        const decryptData = decryptWithAes(res.data, aesKey);
        res.data = JSON.parse(decryptData);
      }
    }

    if (res.request.responseType === 'blob' || res.request.responseType === 'arraybuffer') {
      return res.data;
    }

    let code: number;
    try {
      code = readPayloadCode(res.data);
      validatePaginationPayload(res.data);
    } catch (error) {
      modal.msgError((error as Error).message);
      return Promise.reject(notified(error as Error));
    }

    const msg = errorCode[code] || res.data.msg || errorCode.default;

    if (code === 401) {
      if (res.config.headers?.skipRelogin) {
        return Promise.reject(new Error('新会话撤销未获确认（401）'));
      }
      const currentToken = getToken();
      if (!currentToken || res.config.headers?.Authorization !== `Bearer ${currentToken}`) {
        return Promise.reject(Object.assign(new Error('无效的会话，或者会话已过期，请重新登录。'), { status: 401 }));
      }
      // 先于 invalidateSession 捕获当前位置：失效后 AuthGuard 会立即跳转，之后再读就拿不到原页面了
      const currentPath = getCurrentFullPath();
      useUserStore.getState().invalidateSession();
      if (!isRelogin.show) {
        isRelogin.show = true;
        modal.confirm('登录状态已过期，请重新登录').then((ok) => {
          if (!ok) {
            isRelogin.show = false;
            return;
          }
          isRelogin.show = false;
          if (!getToken()) {
            // 已在登录页时沿用其自带的 redirect；否则 redirect 携带原始 fullPath，由 encodeURIComponent 编码一次
            navigateTo(currentPath.split(/[?#]/, 1)[0] === '/login' ? currentPath : `/login?redirect=${encodeURIComponent(currentPath)}`);
          }
        });
      }
      return Promise.reject(Object.assign(new Error('无效的会话，或者会话已过期，请重新登录。'), { status: 401 }));
    }

    if (code === HttpStatus.SERVER_ERROR || code === HttpStatus.WARN) {
      if (code === HttpStatus.WARN) modal.msgWarning(msg);
      else modal.msgError(msg);
      return Promise.reject(notified(new Error(msg)));
    }

    if (code !== HttpStatus.SUCCESS) {
      modal.notifyError({ title: msg });
      return Promise.reject(notified(new Error(msg)));
    }

    return Promise.resolve(res.data);
  },
  (error: AxiosError) => {
    const currentToken = getToken();
    if (
      error.response?.status === 401 &&
      !error.config?.headers?.skipRelogin &&
      currentToken &&
      error.config?.headers?.Authorization === `Bearer ${currentToken}`
    ) {
      useUserStore.getState().invalidateSession();
    }
    let messageText = error.message || '请求失败';
    if (messageText === 'Network Error') {
      messageText = '后端接口连接异常';
    } else if (messageText.includes('timeout')) {
      messageText = '系统接口请求超时';
    } else if (messageText.includes('Request failed with status code')) {
      messageText = '系统接口' + messageText.slice(-3) + '异常';
    }
    modal.msgError(messageText);
    return Promise.reject(notified(error));
  }
);

export function download(url: string, params: Record<string, unknown>, fileName: string, method: 'get' | 'post' = 'post') {
  const blobRequest =
    method === 'get'
      ? request.get<Blob>(url, { params, responseType: 'blob' })
      : request.post<Blob>(url, params, {
          transformRequest: [
            (body: Record<string, unknown>) => {
              return tansParams(body);
            }
          ],
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          responseType: 'blob'
        });
  return blobRequest
    .then(async (blob) => {
      const isBlob = blobValidate(blob);
      if (isBlob) {
        FileSaver.saveAs(new Blob([blob]), fileName);
      } else {
        const resText = await new Blob([blob]).text();
        const rspObj = JSON.parse(resText);
        const errMsg = errorCode[rspObj.code] || rspObj.msg || errorCode.default;
        modal.msgError(errMsg);
      }
    })
    .catch(() => {
      modal.msgError('下载文件出现错误，请联系管理员！');
    });
}

export default request;
