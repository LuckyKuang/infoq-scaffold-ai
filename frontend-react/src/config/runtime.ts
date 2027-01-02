export type RuntimeConfig = {
  apiBase: string;
  title: string;
  logoTitle: string;
  clientId: string;
  encrypt: boolean;
  requestPublicKey: string;
  responsePrivateKey: string;
  websocket: boolean;
  sse: boolean;
};

type RuntimeConfigInput = Partial<Record<keyof RuntimeConfig, unknown>>;

declare global {
  interface Window {
    __INFOQ_CONFIG__?: RuntimeConfigInput;
  }
}

const production = import.meta.env.VITE_APP_ENV === 'production';
let productionConfig: RuntimeConfig | undefined;
let titleShown = false;

/** 只在首次读取配置时设置标题；之后由页面和动态标题控制，不能在每次请求读取配置时被改回。 */
const showTitle = (title: string) => {
  if (titleShown || typeof document === 'undefined') return;
  titleShown = true;
  document.title = title;
};

// 声明为 never 类型的变量，编译器才知道调用后不会继续执行
const invalid: (name: string) => never = (name) => {
  throw new Error(`运行时配置缺失或无效: ${name}`);
};

const text = (value: unknown, name: string) => {
  if (
    typeof value !== 'string' ||
    !value ||
    value !== value.trim() ||
    [...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  )
    invalid(name);
  return value;
};

const flag = (value: unknown, name: string) => {
  if (typeof value !== 'boolean') invalid(name);
  return value;
};

const key = (value: unknown, name: string) => {
  const result = text(value, name);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(result) || result.length < 300) invalid(name);
  return result;
};

export function validateRuntimeConfig(input: RuntimeConfigInput | undefined): RuntimeConfig {
  if (!input) invalid('window.__INFOQ_CONFIG__');
  const apiBase = text(input.apiBase, 'apiBase');
  if (apiBase !== '/prod-api') invalid('apiBase');
  const title = text(input.title, 'title');
  const logoTitle = text(input.logoTitle, 'logoTitle');
  const clientId = text(input.clientId, 'clientId');
  if (!/^[A-Za-z0-9_-]{3,128}$/.test(clientId)) invalid('clientId');
  const encrypt = flag(input.encrypt, 'encrypt');
  if (!encrypt) invalid('encrypt');
  return {
    apiBase,
    title,
    logoTitle,
    clientId,
    encrypt,
    requestPublicKey: key(input.requestPublicKey, 'requestPublicKey'),
    responsePrivateKey: key(input.responsePrivateKey, 'responsePrivateKey'),
    websocket: flag(input.websocket, 'websocket'),
    sse: flag(input.sse, 'sse')
  };
}

const env = import.meta.env as Record<string, string | undefined>;
const envFlag = (name: string, fallback: boolean) => (env[name] === undefined ? fallback : env[name] === 'true');

export function getRuntimeConfig(): RuntimeConfig {
  if (production) {
    if (!productionConfig) productionConfig = validateRuntimeConfig(window.__INFOQ_CONFIG__);
    showTitle(productionConfig.title);
    return productionConfig;
  }

  const runtime = typeof window === 'undefined' ? undefined : window.__INFOQ_CONFIG__;
  const apiBase = text(runtime?.apiBase ?? env.VITE_APP_BASE_API ?? '/dev-api', 'apiBase');
  const title = text(runtime?.title ?? env.VITE_APP_TITLE ?? 'InfoQ Admin', 'title');
  const config: RuntimeConfig = {
    apiBase,
    title,
    logoTitle: text(runtime?.logoTitle ?? env.VITE_APP_LOGO_TITLE ?? title, 'logoTitle'),
    clientId: text(runtime?.clientId ?? env.VITE_APP_CLIENT_ID ?? 'e5cd7e4891bf95d1d19206ce24a7b32e', 'clientId'),
    encrypt: runtime?.encrypt === undefined ? envFlag('VITE_APP_ENCRYPT', false) : flag(runtime.encrypt, 'encrypt'),
    requestPublicKey: String(runtime?.requestPublicKey ?? env.VITE_APP_RSA_PUBLIC_KEY ?? ''),
    responsePrivateKey: String(runtime?.responsePrivateKey ?? env.VITE_APP_RSA_PRIVATE_KEY ?? ''),
    websocket: runtime?.websocket === undefined ? envFlag('VITE_APP_WEBSOCKET', false) : flag(runtime.websocket, 'websocket'),
    sse: runtime?.sse === undefined ? envFlag('VITE_APP_SSE', true) : flag(runtime.sse, 'sse')
  };
  showTitle(config.title);
  return config;
}

export const runtimeConfig = Object.freeze({
  get apiBase() {
    return getRuntimeConfig().apiBase;
  },
  get title() {
    return getRuntimeConfig().title;
  },
  get logoTitle() {
    return getRuntimeConfig().logoTitle;
  },
  get clientId() {
    return getRuntimeConfig().clientId;
  },
  get encrypt() {
    return getRuntimeConfig().encrypt;
  },
  get requestPublicKey() {
    return getRuntimeConfig().requestPublicKey;
  },
  get responsePrivateKey() {
    return getRuntimeConfig().responsePrivateKey;
  },
  get websocket() {
    return getRuntimeConfig().websocket;
  },
  get sse() {
    return getRuntimeConfig().sse;
  }
});
