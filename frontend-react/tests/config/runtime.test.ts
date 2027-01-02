import type { RuntimeConfig } from '@/config/runtime';

const valid: RuntimeConfig = {
  apiBase: '/prod-api',
  title: 'InfoQ Admin',
  logoTitle: 'InfoQ',
  clientId: 'client_1',
  encrypt: true,
  requestPublicKey: 'A'.repeat(300),
  responsePrivateKey: 'B'.repeat(298) + '==',
  websocket: false,
  sse: true
};
const names = Object.keys(valid) as (keyof RuntimeConfig)[];

/** 配置在模块加载时区分环境，每个用例重新加载。 */
const load = async (config: unknown, env: Record<string, string | undefined> = {}) => {
  vi.resetModules();
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  window.__INFOQ_CONFIG__ = config as never;
  return (await import('@/config/runtime')).runtimeConfig;
};
const read = (config: RuntimeConfig) => Object.fromEntries(names.map((name) => [name, config[name]]));

afterEach(() => {
  vi.unstubAllEnvs();
  delete window.__INFOQ_CONFIG__;
});

describe('生产环境只使用部署时提供的配置', () => {
  const production = (config: unknown) => load(config, { VITE_APP_ENV: 'production', VITE_APP_TITLE: '构建时的名称' });

  it('配置完整时使用，并设置页面标题', async () => {
    document.title = '';
    const config = await production(valid);

    expect(read(config)).toEqual(valid);
    expect(document.title).toBe('InfoQ Admin');
  });

  it('第一次读取后不再改变', async () => {
    const config = await production(valid);
    expect(config.title).toBe('InfoQ Admin');

    window.__INFOQ_CONFIG__ = { ...valid, title: '被修改' };

    expect(config.title).toBe('InfoQ Admin');
  });

  it('只在第一次读取时设置标题，之后页面可以自行修改', async () => {
    const config = await production(valid);
    expect(config.title).toBe('InfoQ Admin');
    document.title = '岗位管理';

    expect(config.apiBase).toBe('/prod-api');

    expect(document.title).toBe('岗位管理');
  });

  it('没有提供配置时停止启动', async () => {
    const config = await production(undefined);

    expect(() => config.apiBase).toThrow('运行时配置缺失或无效: window.__INFOQ_CONFIG__');
  });

  it.each(names)('缺少 %s 时说明是哪一项', async (name) => {
    const config = await production({ ...valid, [name]: undefined });

    expect(() => config.apiBase).toThrow(`运行时配置缺失或无效: ${name}`);
  });

  it.each([
    ['apiBase', 'https://api.example.com'],
    ['title', ' InfoQ'],
    ['title', 'Info\nQ'],
    ['title', 'InfoQ\u007f'],
    ['logoTitle', ''],
    ['clientId', 'ab'],
    ['clientId', 'a'.repeat(129)],
    ['clientId', '客户端'],
    ['encrypt', false],
    ['encrypt', 'true'],
    ['requestPublicKey', 'A'.repeat(299)],
    ['requestPublicKey', '-'.repeat(300)],
    ['responsePrivateKey', `${'B'.repeat(300)}===`],
    ['websocket', 'false'],
    ['sse', 1]
  ])('%s 不能是 %j', async (name, value) => {
    const config = await production({ ...valid, [name]: value });

    expect(() => config.apiBase).toThrow(`运行时配置缺失或无效: ${name}`);
  });

  it.each(['abc', 'a'.repeat(128)])('客户端标识可以是 3 到 128 个字符 %#', async (clientId) => {
    expect((await production({ ...valid, clientId })).clientId).toBe(clientId);
  });
});

describe('其他环境', () => {
  const env = {
    VITE_APP_BASE_API: '/stage-api',
    VITE_APP_TITLE: '测试环境',
    VITE_APP_LOGO_TITLE: '测试',
    VITE_APP_CLIENT_ID: 'stage-client',
    VITE_APP_ENCRYPT: 'true',
    VITE_APP_RSA_PUBLIC_KEY: 'public',
    VITE_APP_RSA_PRIVATE_KEY: 'private',
    VITE_APP_WEBSOCKET: 'true',
    VITE_APP_SSE: 'false'
  };

  it('使用环境变量', async () => {
    expect(read(await load(undefined, env))).toEqual({
      apiBase: '/stage-api',
      title: '测试环境',
      logoTitle: '测试',
      clientId: 'stage-client',
      encrypt: true,
      requestPublicKey: 'public',
      responsePrivateKey: 'private',
      websocket: true,
      sse: false
    });
  });

  it('运行时配置优先于环境变量', async () => {
    expect(read(await load(valid, env))).toEqual(valid);
  });

  it('都没有设置时使用默认值', async () => {
    const empty = Object.fromEntries(Object.keys(env).map((name) => [name, undefined]));

    expect(read(await load(undefined, empty))).toEqual({
      apiBase: '/dev-api',
      title: 'InfoQ Admin',
      logoTitle: 'InfoQ Admin',
      clientId: 'e5cd7e4891bf95d1d19206ce24a7b32e',
      encrypt: false,
      requestPublicKey: '',
      responsePrivateKey: '',
      websocket: false,
      sse: true
    });
  });

  it('运行时配置的类型错误时同样停止', async () => {
    const config = await load({ encrypt: 'true' });

    expect(() => config.encrypt).toThrow('运行时配置缺失或无效: encrypt');
  });
});
