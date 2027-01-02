import { constants, createCipheriv, createDecipheriv, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto';

/** 用后端相同的算法（RSA 传输 AES 密钥，AES-256-ECB 加密内容）检查真实的加解密往返。 */
const pair = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
const body = (pem: string) => pem.replace(/-----[^-]+-----|\s/g, '');
const requestKeys = pair();
const responseKeys = pair();
const padding = constants.RSA_PKCS1_PADDING;

const decryptRequest = (header: string, content: string) => {
  const key = Buffer.from(privateDecrypt({ key: requestKeys.privateKey, padding }, Buffer.from(header, 'base64')).toString(), 'base64');
  const decipher = createDecipheriv('aes-256-ecb', key, null);
  return { key, text: decipher.update(content, 'base64', 'utf8') + decipher.final('utf8') };
};

const encryptResponse = (data: unknown) => {
  const key = randomBytes(16).toString('hex');
  const cipher = createCipheriv('aes-256-ecb', key, null);
  const header = publicEncrypt({ key: responseKeys.publicKey, padding }, Buffer.from(Buffer.from(key).toString('base64'))).toString('base64');
  return { header, content: cipher.update(JSON.stringify(data), 'utf8', 'base64') + cipher.final('base64') };
};

interface Sent {
  data: unknown;
  headers: Record<string, string>;
}

const connect = async (encrypt: boolean, reply: { data: unknown; headers?: Record<string, string> } = { data: { code: 200 } }) => {
  vi.resetModules();
  window.__INFOQ_CONFIG__ = { encrypt, requestPublicKey: body(requestKeys.publicKey), responsePrivateKey: body(responseKeys.privateKey) };
  const { default: request } = await import('@/utils/request');
  const sent: Sent[] = [];
  request.defaults.adapter = async (config) => {
    sent.push({ data: config.data, headers: config.headers.toJSON() as Record<string, string> });
    return { data: reply.data, headers: reply.headers ?? {}, status: 200, statusText: 'OK', config, request: {} };
  };
  return { request, sent };
};
const headers = { isEncrypt: true, isToken: false, repeatSubmit: false };

describe('接口加密', () => {
  afterEach(() => {
    delete window.__INFOQ_CONFIG__;
    vi.resetModules();
  });

  it.each(['post', 'put'])('要求加密的 %s 请求只有后端私钥能解开', async (method) => {
    const { request, sent } = await connect(true);

    await request({ url: '/auth/login', method, headers, data: { password: '密码 123' } });

    expect(sent[0].data).not.toContain('密码');
    expect(JSON.parse(decryptRequest(sent[0].headers['encrypt-key'], sent[0].data as string).text)).toEqual({ password: '密码 123' });
  });

  it('文本内容原样加密', async () => {
    const { request, sent } = await connect(true);

    await request({ url: '/text', method: 'post', headers, data: 'plain' });

    expect(decryptRequest(sent[0].headers['encrypt-key'], sent[0].data as string).text).toBe('plain');
  });

  it('每次使用由安全随机数产生的新密钥，只含字母和数字', async () => {
    const random = vi.spyOn(Math, 'random');
    const { request, sent } = await connect(true);

    for (let time = 0; time < 20; time++) await request({ url: '/auth/login', method: 'post', headers, data: { time } });

    const keys = sent.map((item) => decryptRequest(item.headers['encrypt-key'], item.data as string).key.toString());
    expect(new Set(keys).size).toBe(20);
    keys.forEach((key) => expect(key).toMatch(/^[A-Za-z0-9]{32}$/));
    // RSA 填充使用库自带的随机数；密钥本身不能来自 Math.random
    random.mockReturnValue(0);
    await request({ url: '/auth/login', method: 'post', headers, data: {} });
    expect(decryptRequest(sent[20].headers['encrypt-key'], sent[20].data as string).key.toString()).not.toBe('A'.repeat(32));
  });

  it('查询和没有要求加密的请求保持明文', async () => {
    const { request, sent } = await connect(true);

    await request({ url: '/list', method: 'get', headers });
    await request({ url: '/plain', method: 'post', headers: { isToken: false }, data: { a: 1 } });

    expect(sent.map((item) => item.headers['encrypt-key'])).toEqual([undefined, undefined]);
    expect(sent[1].data).toBe('{"a":1}');
  });

  it('关闭加密时即使要求加密也发送明文', async () => {
    const { request, sent } = await connect(false);

    await request({ url: '/auth/login', method: 'post', headers, data: { a: 1 } });

    expect(sent[0].data).toBe('{"a":1}');
  });

  it('解开后端加密的应答', async () => {
    const { header, content } = encryptResponse({ code: 200, data: { name: '张三' } });
    const { request } = await connect(true, { data: content, headers: { 'encrypt-key': header } });

    await expect(request({ url: '/secret', method: 'get', headers })).resolves.toEqual({ code: 200, data: { name: '张三' } });
  });

  it('加密响应头为空时按明文处理', async () => {
    const { request } = await connect(true, { data: { code: 200, data: 1 }, headers: { 'encrypt-key': '' } });

    await expect(request({ url: '/plain', method: 'get' })).resolves.toEqual({ code: 200, data: 1 });
  });
});
