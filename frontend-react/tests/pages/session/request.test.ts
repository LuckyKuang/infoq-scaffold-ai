import { useUserStore } from '@/store/modules/user';
import request, { download, globalHeaders } from '@/utils/request';
import { removeToken, setToken } from '@/utils/auth';
import { CLIENT_ID, currentPath, open, TOKEN } from '../../support/app';
import { backend, fail, httpError, offline, ok, withHeaders, type Reply } from '../../support/backend';
import { downloads } from '../../support/browser';
import { confirm, confirmation, dismiss, messages, messageTypes, settle } from '../../support/screen';

const Blank = () => null;
const post = (url: string, data: unknown, headers = {}) => request({ url, method: 'post', data, headers });

describe('请求封装', () => {
  beforeEach(async () => {
    await open(Blank, { at: '/current?tab=1' });
    backend.on('GET /example/thing').on('POST /example/thing').on('PUT /example/thing').on('POST /example/other');
  });

  describe('请求头', () => {
    it('携带令牌、客户端和当前语言', async () => {
      localStorage.setItem('language', 'en_US');

      await request({ url: '/example/thing', method: 'get' });

      expect(backend.last('GET /example/thing').headers).toMatchObject({
        authorization: `Bearer ${TOKEN}`,
        clientid: CLIENT_ID,
        'content-language': 'en_US'
      });
      expect(globalHeaders()).toEqual({ Authorization: `Bearer ${TOKEN}`, clientid: CLIENT_ID });
    });

    it('公开接口不携带令牌，默认语言为中文', async () => {
      await request({ url: '/example/thing', method: 'get', headers: { isToken: false } });

      const { headers } = backend.last('GET /example/thing');
      expect(headers.authorization).toBeUndefined();
      expect(headers['content-language']).toBe('zh_CN');
    });

    it('没有登录时不携带令牌', async () => {
      removeToken();

      await request({ url: '/example/thing', method: 'get' });

      expect(backend.last('GET /example/thing').headers.authorization).toBeUndefined();
    });
  });

  it('查询参数跳过空值，并按后端约定展开范围条件', async () => {
    const params = { pageNum: 1, name: '张 三&', status: '', deptId: null, roleId: undefined, params: { beginTime: '2027-01-01', endTime: '' } };

    await request({ url: '/example/thing', method: 'get', params });

    expect(backend.last('GET /example/thing').query).toEqual({ pageNum: '1', name: '张 三&', 'params[beginTime]': '2027-01-01' });
  });

  describe('重复提交', () => {
    it.each(['post', 'put'])('500 毫秒内相同的 %s 只发送一次并提示', async (method) => {
      const submit = () => request({ url: '/example/thing', method, data: { name: 'a' } });
      await submit();
      vi.advanceTimersByTime(499);

      await expect(submit()).rejects.toThrow('数据正在处理，请勿重复提交');

      expect(backend.calls()).toHaveLength(1);
      await settle();
      expect(messages()).toEqual(['数据正在处理，请勿重复提交']);
      vi.advanceTimersByTime(1);
      await submit();
      expect(backend.calls()).toHaveLength(2);
    });

    it('内容或地址不同不算重复', async () => {
      await post('/example/thing', { name: 'a' });
      await post('/example/thing', { name: 'b' });
      await post('/example/other', { name: 'b' });

      expect(backend.calls()).toHaveLength(3);
    });

    it('文本内容同样判断是否重复', async () => {
      await post('/example/thing', 'same');

      await expect(post('/example/thing', 'same')).rejects.toThrow('请勿重复提交');
    });

    it('查询、文件上传和明确允许重复的请求不受限制', async () => {
      const form = new FormData();
      form.append('file', new File(['a'], 'a.png'));
      for (let time = 0; time < 2; time++) {
        await request({ url: '/example/thing', method: 'get' });
        await post('/example/thing', form);
        await post('/example/other', { name: 'a' }, { repeatSubmit: false });
      }

      expect(backend.calls()).toHaveLength(6);
    });

    it('请求内容不写入浏览器存储', async () => {
      const writes = [vi.spyOn(sessionStorage, 'setItem'), vi.spyOn(localStorage, 'setItem')];

      await post('/example/thing', { password: 'Secret#123' });

      writes.forEach((write) => expect(write).not.toHaveBeenCalled());
    });
  });

  it('上传文件时由浏览器决定内容类型', async () => {
    await post('/example/thing', new FormData(), { 'Content-Type': 'application/json' });

    expect(backend.last('POST /example/thing').headers['content-type']).not.toBe('application/json');
  });

  describe('业务结果', () => {
    it('成功时返回完整应答', async () => {
      backend.on('GET /example/thing', ok({ id: 1 }));

      await expect(request({ url: '/example/thing', method: 'get' })).resolves.toEqual({ code: 200, msg: '操作成功', data: { id: 1 } });
      expect(messages()).toEqual([]);
    });

    it.each([
      [fail('名称已存在'), '名称已存在', ['error']],
      [fail('任务正在执行', 601), '任务正在执行', ['warning']],
      [fail('随意内容', 403), '当前操作没有权限', ['error']],
      [fail('', 999), '系统未知错误，请反馈给管理员', ['error']]
    ])('失败应答 %j 提示“%s”', async (reply, message, types) => {
      backend.on('GET /example/thing', reply);

      await expect(request({ url: '/example/thing', method: 'get' })).rejects.toMatchObject({ message, notified: true });

      await settle();

      expect(messages()).toEqual([message]);
      expect(messageTypes()).toEqual(types);
    });

    it.each([
      ['文本', '响应体必须是对象'],
      [null, '响应体必须是对象'],
      [{ data: 1 }, '缺少状态码 code'],
      [{ code: '200' }, '状态码 code 必须是有限数字'],
      [{ code: Infinity }, '状态码 code 必须是有限数字'],
      [{ code: 200, total: 1 }, '分页响应 rows 必须是数组'],
      [{ code: 200, rows: [] }, '分页响应 total 必须是有限数字'],
      [{ code: 200, rows: [], total: '1' }, '分页响应 total 必须是有限数字']
    ])('不符合约定的应答 %j 明确报错，不当作成功', async (reply, reason) => {
      backend.on('GET /example/thing', reply);

      await expect(request({ url: '/example/thing', method: 'get' })).rejects.toMatchObject({ notified: true });

      await settle();

      expect(messages()).toEqual([`响应契约错误：${reason}`]);
    });
  });

  describe('网络和网关错误', () => {
    it.each([
      [offline, '后端接口连接异常'],
      [
        () => {
          throw new Error('timeout of 50000ms exceeded');
        },
        '系统接口请求超时'
      ],
      [httpError(503), '系统接口503异常'],
      [
        () => {
          throw new Error('其他原因');
        },
        '其他原因'
      ]
    ])('%s 提示“%s”，并标记为已提示', async (reply, message) => {
      backend.on('GET /example/thing', reply);

      await expect(request({ url: '/example/thing', method: 'get' })).rejects.toMatchObject({ notified: true });

      await settle();

      expect(messages()).toEqual([message]);
    });
  });

  describe('会话失效', () => {
    const expire = (reply: Reply) => {
      backend.on('GET /example/thing', reply);
      return expect(request({ url: '/example/thing', method: 'get' })).rejects.toBeDefined();
    };

    it('业务应答 401 时清除登录状态并询问是否重新登录，同时失效的请求只询问一次', async () => {
      await Promise.all([expire(fail('未登录', 401)), expire(fail('未登录', 401))]);
      await settle();

      expect(useUserStore.getState()).toMatchObject({ sessionState: 'anonymous', token: '', permissions: [] });
      expect(confirmation()).toBe('登录状态已过期，请重新登录');
      expect(document.querySelectorAll('.ant-modal-confirm')).toHaveLength(1);
      expect(messages()).toEqual([]);
      await dismiss();
    });

    it('关闭询问后再次失效时重新询问', async () => {
      await expire(fail('未登录', 401));
      await settle();
      await dismiss();
      setToken(TOKEN);

      await expire(fail('未登录', 401));
      await settle();

      expect(confirmation()).toBe('登录状态已过期，请重新登录');
      await confirm();
    });

    it('询问期间重新登录后再次失效，不重复询问', async () => {
      await expire(fail('未登录', 401));
      await settle();
      setToken('new-token');

      await expire(fail('未登录', 401));
      await settle();

      expect(useUserStore.getState().sessionState).toBe('anonymous');
      expect(document.querySelectorAll('.ant-modal-confirm')).toHaveLength(1);
      await dismiss();
    });

    it.each([
      ['/system/user?name=a b&page=2#top', '/login?redirect=%2Fsystem%2Fuser%3Fname%3Da%2520b%26page%3D2%23top'],
      ['/login?redirect=%2Fsystem%2Fuser', '/login?redirect=%2Fsystem%2Fuser']
    ])('在 %s 确认后前往 %s，重新登录后可以回到原来的页面', async (at, target) => {
      await open(Blank, { at });
      await expire(fail('未登录', 401));
      await settle();

      await confirm();

      expect(currentPath()).toBe(target);
    });

    it('取消询问，或询问期间已重新登录时，留在当前页面', async () => {
      await expire(fail('未登录', 401));
      await settle();
      await dismiss();

      setToken(TOKEN);
      await expire(fail('未登录', 401));
      await settle();
      setToken('new-token');
      await confirm();

      expect(currentPath()).toBe('/current?tab=1');
    });

    it('网关直接返回 401 时同样清除登录状态', async () => {
      await expire(httpError(401));

      expect(useUserStore.getState().sessionState).toBe('anonymous');
      await settle();
      expect(messages()).toEqual(['系统接口401异常']);
    });

    it.each([fail('未登录', 401), httpError(401)])('旧请求晚到时不影响刚登录的新会话', async (reply) => {
      let respond = () => {};
      const waiting = new Promise<void>((resolve) => (respond = resolve));
      const old = expire(() => waiting.then(() => (typeof reply === 'function' ? reply() : reply)));
      await settle();
      setToken('new-token');

      respond();
      await old;
      await settle();

      expect(useUserStore.getState().sessionState).toBe('authenticated');
      expect(confirmation()).toBe('');
      expect(currentPath()).toBe('/current?tab=1');
    });
  });

  describe('下载', () => {
    it('以表单提交查询条件并保存文件', async () => {
      backend.on('POST /example/export', () => new Blob(['content'], { type: 'application/octet-stream' }));

      await download('/example/export', { name: 'a', status: '', params: { beginTime: '2027-01-01' } }, 'users.xlsx');
      await vi.waitFor(() => expect(downloads).toHaveLength(1));

      expect(downloads[0].name).toBe('users.xlsx');
      expect(await downloads[0].blob.text()).toBe('content');
      expect(backend.last('POST /example/export').body).toEqual({ name: 'a', 'params[beginTime]': '2027-01-01' });
      expect(messages()).toEqual([]);
    });

    it.each([
      [{ code: 500, msg: '导出数量过多' }, '导出数量过多'],
      [{ code: 403, msg: '' }, '当前操作没有权限'],
      [{ code: 999 }, '系统未知错误，请反馈给管理员']
    ])('后端返回错误 %j 时提示“%s”，不保存文件', async (payload, message) => {
      backend.on('POST /example/export', () => new Blob([JSON.stringify(payload)], { type: 'application/json' }));

      await download('/example/export', {}, 'users.xlsx');
      await settle();

      expect(messages()).toEqual([message]);
      expect(downloads).toEqual([]);
    });

    it('下载失败时提示', async () => {
      backend.on('POST /example/export', offline);

      await download('/example/export', {}, 'users.xlsx');
      await settle();

      expect(messages()).toContain('下载文件出现错误，请联系管理员！');
      expect(downloads).toEqual([]);
    });

    it('可以用 GET 下载', async () => {
      backend.on('GET /example/file', () => new Blob(['content']));

      await download('/example/file', { id: 1 }, 'a.txt', 'get');
      await vi.waitFor(() => expect(downloads).toHaveLength(1));

      expect(backend.last('GET /example/file').query).toEqual({ id: '1' });
    });

    it('二进制应答原样返回，不检查状态码', async () => {
      backend.on('GET /example/thing', withHeaders(new Blob(['x']), {}));

      const data = await request({ url: '/example/thing', method: 'get', responseType: 'arraybuffer' });

      expect(data).toBeInstanceOf(Blob);
    });
  });
});
