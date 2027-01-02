import { readFileSync } from 'node:fs';
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { runtimeConfig } from '@/config/runtime';
import { useUserStore } from '@/store/modules/user';
import request from '@/utils/request';

/**
 * 后端替身：只在网络边界替换应答，请求封装、拦截器、接口模块和页面都使用真实代码。
 * 用例必须登记页面会调用的接口；未登记的请求会使用例失败。
 */
export interface Call {
  method: string;
  path: string;
  query: Record<string, string>;
  body: any;
  headers: Record<string, string>;
  /** 路径参数，例如 /system/post/:id 中的 id。 */
  params: Record<string, string>;
}

export type Reply = ((call: Call) => unknown) | object | string | null;

export const ok = (data?: unknown) => ({ code: 200, msg: '操作成功', data });
export const page = (rows: unknown[], total = rows.length) => ({ code: 200, msg: '查询成功', rows, total });
export const fail = (msg: string, code = 500) => ({ code, msg });
/** 网络中断，没有任何应答。 */
export const offline = () => {
  throw new Error('Network Error');
};
/** 网关等直接返回的 HTTP 错误状态。 */
export const httpError = (status: number) => () => {
  throw Object.assign(new Error(`Request failed with status code ${status}`), { status });
};
/** 带响应头的应答，例如文件下载。 */
export const withHeaders = (data: unknown, headers: Record<string, string>) => () => new ReplyWithHeaders(data, headers);

class ReplyWithHeaders {
  constructor(
    readonly data: unknown,
    readonly headers: Record<string, string>
  ) {}
}

const inventory = (name: string) =>
  readFileSync(`../backend/infoq-admin/src/test/resources/${name}.csv`, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#'));
/** 每个接口的 JSON 请求体接受的字段；后端拒绝其他字段。由后端的 EndpointAccessTest 保证与实现一致。 */
const accepted = new Map(
  inventory('endpoint-fields').map((line) => {
    const [method, path, fields] = line.split(',');
    return [`${method} ${path}`, fields.split(' ')];
  })
);
/** 后端的接口清单：方法、地址和访问条件；由后端的 EndpointAccessTest 保证与实现一致。 */
export const endpoints = inventory('endpoint-access').map((line) => {
  const [method, path, access, permission] = line.split(',');
  return { method, path, access, permission, pattern: new RegExp(`^${path.replace(/\{\w+\}/g, '[^/]+')}$`) };
});
/** 与后端一致：固定地址优先于带路径参数的地址。 */
export const endpointOf = (method: string, path: string) => {
  const matched = endpoints.filter((item) => item.method === method && item.pattern.test(path));
  return matched.find((item) => !item.path.includes('{')) ?? matched[0];
};

/** 与后端一致：接口必须存在，当前用户必须满足它的访问条件。{@code /example/} 开头的是只用于测试请求封装的虚构地址。 */
const refuse = (method: string, path: string) => {
  if (path.startsWith('/example/')) return undefined;
  const endpoint = endpointOf(method, path);
  if (!endpoint) return '后端没有这个接口';
  const { permissions, roles, bootstrapState } = useUserStore();
  if (bootstrapState !== 'authenticated' || !endpoint.permission) return undefined;
  if (endpoint.access === 'admin' && !roles.includes('superadmin')) return '只有超级管理员可以访问';
  if (!permissions.some((item) => item === '*:*:*' || item === endpoint.permission)) return `没有权限 ${endpoint.permission}`;
  // 查询用到的权限由页面打开时检查；导出和修改所需的权限必须与按钮的权限标识一致
  if (method === 'GET' || guard.includes(endpoint.permission)) return undefined;
  return `需要权限 ${endpoint.permission}，而按钮的权限标识是 ${guard.join('、') || '空'}`;
};
/** 最近点击的带权限标识的按钮。 */
let guard: string[] = [];

/** 请求体中后端不接受的字段。 */
const extraFields = (method: string, path: string, body: unknown) => {
  const fields = accepted.get(`${method} ${endpointOf(method, path)?.path}`);
  if (!fields) return [];
  const sent = [body].flat().flatMap((item) => (item && typeof item === 'object' ? Object.keys(item) : []));
  return [...new Set(sent)].filter((name) => !fields.includes(name));
};

const routes: { method: string; pattern: RegExp; reply: Reply }[] = [];
const history: Call[] = [];
const unexpected: string[] = [];
let pending = 0;

const parse = (text: string) => Object.fromEntries(new URLSearchParams(text));

const answer = async (method: string, url: string, body: unknown, headers: Record<string, string>) => {
  const [path, search = ''] = url.replace(runtimeConfig.apiBase, '').split('?');
  const call: Call = {
    method: method.toUpperCase(),
    path: path.startsWith('/') ? path : `/${path}`,
    query: parse(search),
    body,
    headers,
    params: {}
  };
  history.push(call);
  const refused = refuse(call.method, call.path);
  if (refused) unexpected.push(`${call.method} ${call.path} ${refused}`);
  const extra = extraFields(call.method, call.path, body);
  if (extra.length > 0) unexpected.push(`${call.method} ${call.path} 后端不接受字段 ${extra.join('、')}`);
  const matched = routes.filter((item) => item.method === call.method && item.pattern.test(call.path));
  // 与后端一致：固定地址优先于带路径参数的地址；同一地址以后登记的为准
  const route = matched.findLast((item) => !item.pattern.source.includes('(?<')) ?? matched.at(-1);
  if (!route) {
    unexpected.push(`${call.method} ${call.path}`);
    return fail(`没有登记的接口 ${call.method} ${call.path}`);
  }
  Object.assign(call.params, route.pattern.exec(call.path)!.groups);
  pending++;
  try {
    return await (typeof route.reply === 'function' ? route.reply(call) : structuredClone(route.reply));
  } finally {
    pending--;
  }
};

const decode = (data: unknown, type = '') => {
  if (typeof data !== 'string' || (!type.includes('x-www-form-urlencoded') && !/^[[{]/.test(data))) return data;
  return type.includes('x-www-form-urlencoded') ? parse(data) : JSON.parse(data);
};

const plainHeaders = (headers: InternalAxiosRequestConfig['headers']) =>
  Object.fromEntries(Object.entries(headers.toJSON()).map(([name, value]) => [name.toLowerCase(), String(value)]));

const adapter = async (config: InternalAxiosRequestConfig) => {
  const headers = plainHeaders(config.headers);
  const params = new URLSearchParams(config.params).toString();
  const url = String(config.url) + (params ? `${String(config.url).includes('?') ? '&' : '?'}${params}` : '');
  const request = { responseType: config.responseType };
  try {
    const reply = await answer(String(config.method), url, decode(config.data, headers['content-type']), headers);
    const { data, headers: replyHeaders } = reply instanceof ReplyWithHeaders ? reply : { data: reply, headers: {} };
    return { data, status: 200, statusText: 'OK', headers: replyHeaders, config, request };
  } catch (error) {
    const { message, status } = error as Error & { status?: number };
    const response = status ? ({ status, data: '', headers: {}, config, statusText: '' } as never) : undefined;
    // AxiosError.toJSON 会丢掉“已经提示过”的标记，使 vitest.config.ts 无法识别
    throw Object.assign(new AxiosError(message, status ? undefined : 'ERR_NETWORK', config, request, response), { toJSON: undefined });
  }
};

/** 浏览器会话接口用 fetch 调用，并要求 HTTP 状态与应答中的状态码一致。 */
const fetchStub = async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const headers = Object.fromEntries(
    Object.entries((init.headers ?? {}) as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value])
  );
  const aborted = new Promise<never>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal!.reason)));
  const reply = await Promise.race([answer(init.method ?? 'GET', String(input), init.body, headers), aborted]);
  if (reply instanceof Response) return reply;
  return new Response(JSON.stringify(reply), { status: (reply as { code: number }).code, headers: { 'Content-Type': 'application/json' } });
};

/** el-upload 直接使用 XMLHttpRequest。 */
class UploadRequest extends EventTarget {
  upload = new EventTarget();
  status = 0;
  response = '';
  responseText = '';
  withCredentials = false;
  private method = '';
  private url = '';
  private headers: Record<string, string> = {};
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name.toLowerCase()] = value;
  }
  abort() {}
  async send(body: FormData) {
    this.upload.dispatchEvent(new ProgressEvent('progress', { loaded: 50, total: 100 }));
    try {
      const reply = await answer(this.method, this.url, body, this.headers);
      this.status = 200;
      this.response = this.responseText = JSON.stringify(reply);
      this.dispatchEvent(new Event('load'));
    } catch {
      this.dispatchEvent(new Event('error'));
    }
  }
}

export const backend = {
  /** 未登记的接口、后端没有的接口，以及后端会因权限拒绝的请求。 */
  unexpected: () => [...new Set(unexpected)],
  /** 登记应答，例如 {@code 'GET /system/user/:id'}；同一接口后登记的优先。 */
  on(route: string, reply: Reply = ok()) {
    const [method, path] = route.split(' ');
    routes.push({ method, pattern: new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), reply });
    return backend;
  },
  calls(route?: string): Call[] {
    if (!route) return [...history];
    const [method, path] = route.split(' ');
    const pattern = new RegExp(`^${path.replace(/:\w+/g, '[^/]+')}$`);
    return history.filter((call) => call.method === method && pattern.test(call.path));
  },
  /** 最近一次请求；没有调用过则失败。 */
  last(route: string): Call {
    const call = backend.calls(route).at(-1);
    if (!call) throw new Error(`没有调用 ${route}，实际调用：${history.map((item) => `${item.method} ${item.path}`).join('、') || '无'}`);
    return call;
  },
  forget() {
    history.length = 0;
  },
  busy: () => pending > 0,
  /** 之后的修改请求由带有这些权限标识的按钮触发；不使用 v-hasPermi 控制的操作，由用例说明它受什么权限控制。 */
  guardedBy(permissions: string[]) {
    guard = permissions;
    return backend;
  },
  install() {
    request.defaults.adapter = axios.defaults.adapter = adapter as never;
    vi.stubGlobal('fetch', fetchStub);
    vi.stubGlobal('XMLHttpRequest', UploadRequest);
  },
  reset() {
    routes.length = history.length = unexpected.length = 0;
    guard = [];
  }
};
