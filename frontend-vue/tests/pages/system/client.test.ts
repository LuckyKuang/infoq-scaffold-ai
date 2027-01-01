import ClientPage from '@/views/system/client/index.vue';
import { open } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import { downloads } from '../../support/browser';
import { actions, expectErrorsCleared, expectLimits, expectListRecovers } from '../../support/form';
import { confirm, confirmation, dismiss, messages } from '../../support/screen';

const pc = {
  id: 1,
  clientId: 'e5cd7e4891bf95d1d19206ce24a7b32e',
  clientKey: 'pc',
  clientSecret: 'pc123',
  grantTypeList: ['password', 'email'],
  deviceType: 'pc',
  activeTimeout: 1800,
  timeout: 604800,
  status: '0'
};
const weapp = {
  ...pc,
  id: 2,
  clientId: 'be7052a7e4f802c20df10a8d131adb12',
  clientKey: 'weapp',
  clientSecret: 'weapp123',
  grantTypeList: ['xcx'],
  deviceType: 'weapp',
  status: '1'
};

describe('客户端管理', () => {
  beforeEach(() => backend.on('GET /system/client/list', page([pc, weapp], 25)));

  const openPage = async () => {
    const screen = await open(ClientPage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /system/client/list').query;
  const labels = ['客户端key', '客户端秘钥', '授权类型', '设备类型', 'Token活跃超时时间', 'Token固定超时时间', '状态'];

  it('列出客户端', async () => {
    const screen = await open(ClientPage);

    expect(screen.rows().map((row) => [row.values(), row.isOn('状态')])).toEqual([
      [
        {
          id: '1',
          客户端id: 'e5cd7e4891bf95d1d19206ce24a7b32e',
          客户端key: 'pc',
          客户端秘钥: 'pc123',
          授权类型: '密码认证 邮件认证',
          设备类型: 'PC',
          Token活跃超时时间: '1800',
          Token固定超时时间: '604800',
          状态: ''
        },
        true
      ],
      [
        {
          id: '2',
          客户端id: 'be7052a7e4f802c20df10a8d131adb12',
          客户端key: 'weapp',
          客户端秘钥: 'weapp123',
          授权类型: '小程序认证',
          设备类型: '小程序',
          Token活跃超时时间: '1800',
          Token固定超时时间: '604800',
          状态: ''
        },
        false
      ]
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
  });

  it.each([
    ['add', ['新增'], []],
    ['edit', ['修改'], ['修改']],
    ['remove', ['删除'], ['删除']],
    ['export', ['导出'], []],
    ['list', [], []]
  ])('只有 %s 权限时只显示对应操作', async (permission, toolbar, row) => {
    const screen = await open(ClientPage, { permissions: ['system:client:list', `system:client:${permission}`], roles: ['common'] });

    expect(actions(screen)).toEqual({ toolbar, row });
    expect(screen.rows()[0].field('状态').disabled).toBe(permission !== 'edit');
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复', async () => {
      const screen = await openPage();
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10' });

      await screen.fill({ 客户端key: 'pc', 客户端秘钥: 'pc123', 状态: '停用' });
      await screen.click('搜索');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', clientKey: 'pc', clientSecret: 'pc123', status: '1' });

      await screen.goToPage(2);
      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.values('客户端key', '客户端秘钥', '状态')).toEqual({ 客户端key: '', 客户端秘钥: '', 状态: '' });
    });

    it.each(['客户端key', '客户端秘钥'])('在“%s”中按回车开始查询', async (label) => {
      const screen = await openPage();
      await screen.fill({ [label]: 'x' });

      await screen.field(label).enter();

      expect(Object.values(query())).toContain('x');
    });

    it('修改每页条数，隐藏查询条件后刷新', async () => {
      const screen = await openPage();

      await screen.pageSize(20);
      expect(query()).toEqual({ pageNum: '1', pageSize: '20' });

      await screen.click('隐藏搜索');
      expect(screen.has('搜索')).toBe(false);
      await screen.click('刷新');
      expect(backend.calls('GET /system/client/list')).toHaveLength(2);
    });

    it('没有数据时不显示分页，查询失败后可以继续操作', async () => {
      backend.on('GET /system/client/list', page([]));
      const screen = await open(ClientPage);
      expect(screen.find('.el-pagination')).toBeUndefined();

      await expectListRecovers(screen, 'GET /system/client/list');
    });
  });

  describe('新增', () => {
    const openForm = async () => {
      const screen = await openPage();
      await screen.click('新增');
      return { screen, form: screen.dialog() };
    };

    it('填写后保存并刷新列表', async () => {
      let saving: boolean | undefined;
      const { screen, form } = await openForm();
      backend.on('POST /system/client', async () => {
        await nextTick();
        saving = Boolean(form.find('.el-button.is-loading'));
        return ok();
      });
      expect(form.title).toBe('添加客户端管理');

      await form.fill({
        客户端key: 'app',
        客户端秘钥: 'app123',
        授权类型: ['密码认证', '小程序认证'],
        设备类型: '安卓',
        Token活跃超时时间: 600,
        Token固定超时时间: 86400,
        状态: '停用'
      });
      await form.click('确定');

      expect(backend.last('POST /system/client').body).toEqual({
        clientKey: 'app',
        clientSecret: 'app123',
        grantTypeList: ['password', 'xcx'],
        deviceType: 'android',
        activeTimeout: '600',
        timeout: '86400',
        status: '1'
      });
      expect(saving).toBe(true);
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/client/list')).toHaveLength(1);
    });

    it('必填项为空或超过长度时提示，不提交', async () => {
      const { form } = await openForm();
      await form.click('确定');
      expect(await form.errors()).toEqual({
        客户端key: '客户端key不能为空',
        客户端秘钥: '客户端秘钥不能为空',
        授权类型: '授权类型不能为空',
        设备类型: '设备类型不能为空'
      });
      expect(backend.calls()).toEqual([]);

      await form.fill({ 授权类型: ['密码认证'], 设备类型: 'PC' });
      await expectLimits(form, {
        客户端key: [32, '客户端key长度不能超过32个字符'],
        客户端秘钥: [255, '客户端秘钥长度不能超过255个字符']
      });
    });

    it('后端拒绝时保留已填写的内容，可以再次提交', async () => {
      backend.on('POST /system/client', fail("新增客户端'pc'失败，客户端key已存在"));
      const { form } = await openForm();
      await form.fill({ 客户端key: 'pc', 客户端秘钥: 'x', 授权类型: ['密码认证'], 设备类型: 'PC' });

      await form.click('确定');

      expect(messages()).toEqual(["新增客户端'pc'失败，客户端key已存在"]);
      expect(form.values('客户端key', '授权类型')).toEqual({ 客户端key: 'pc', 授权类型: ['密码认证'] });
      expect(form.find('.el-button.is-loading')).toBeUndefined();
    });

    it.each(['取消', '关闭'])('%s修改后再新增，新增表单是空白的', async (way) => {
      backend.on('GET /system/client/:id', ok(weapp));
      const screen = await openPage();
      await screen.row('weapp').click('修改');
      await (way === '取消' ? screen.dialog().click('取消') : screen.dialog().close());
      expect(screen.hasDialog()).toBe(false);

      await screen.click('新增');

      expect(screen.dialog().values(...labels)).toEqual({
        客户端key: '',
        客户端秘钥: '',
        授权类型: '',
        设备类型: '',
        Token活跃超时时间: '',
        Token固定超时时间: '',
        状态: ''
      });
    });

    it('再次打开表单时不显示上次的校验提示', async () => {
      await expectErrorsCleared(await openPage());
    });
  });

  describe('修改', () => {
    beforeEach(() => backend.on('GET /system/client/:id', (request) => ok(request.params.id === '1' ? pc : weapp)).on('PUT /system/client'));

    it('显示原有内容，key 和秘钥不可修改', async () => {
      const screen = await openPage();
      await screen.row('pc').click('修改');
      const form = screen.dialog();
      expect(form.title).toBe('修改客户端管理');
      expect(form.values(...labels)).toEqual({
        客户端key: 'pc',
        客户端秘钥: 'pc123',
        授权类型: ['密码认证', '邮件认证'],
        设备类型: 'PC',
        Token活跃超时时间: '1800',
        Token固定超时时间: '604800',
        状态: '正常'
      });
      expect(labels.filter((label) => form.field(label).disabled)).toEqual(['客户端key', '客户端秘钥']);

      await form.fill({ Token活跃超时时间: 3600 });
      await form.click('确定');

      expect(backend.last('PUT /system/client').body).toEqual({ ...pc, activeTimeout: '3600' });
      expect(messages()).toEqual(['操作成功']);
      expect(backend.calls('GET /system/client/list')).toHaveLength(1);
    });

    it('后端拒绝后可以再次提交', async () => {
      backend.on('PUT /system/client', fail('修改失败'));
      const screen = await openPage();
      await screen.row('pc').click('修改');

      await screen.dialog().click('确定');

      expect(messages()).toEqual(['修改失败']);
      expect(screen.dialog().find('.el-button.is-loading')).toBeUndefined();
    });

    it('只有选中一行时才能用工具栏修改', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('weapp').select();
      await screen.row('pc').select();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('pc').select();

      await screen.click('修改');

      expect(screen.dialog().field('客户端key').value()).toBe('weapp');
    });
  });

  describe('启用和停用', () => {
    beforeEach(() => backend.on('PUT /system/client/changeStatus').guardedBy(['system:client:edit']));

    it.each([
      ['pc', '停用', pc.clientId, '1', false],
      ['weapp', '启用', weapp.clientId, '0', true]
    ])('%s 确认后%s', async (name, action, clientId, status, on) => {
      const screen = await openPage();

      await screen.row(name).toggle('状态');
      expect(confirmation()).toBe(`确认要"${action}"吗?`);
      expect(backend.calls()).toEqual([]);
      await confirm();

      expect(backend.last('PUT /system/client/changeStatus').body).toEqual({ clientId, status });
      expect(messages()).toEqual([`${action}成功`]);
      expect(screen.row(name).isOn('状态')).toBe(on);
    });

    it('取消确认或后端拒绝时恢复原状态', async () => {
      const screen = await openPage();
      await screen.row('pc').toggle('状态');
      await dismiss();
      expect(screen.row('pc').isOn('状态')).toBe(true);
      expect(backend.calls()).toEqual([]);

      backend.on('PUT /system/client/changeStatus', fail('操作失败'));
      await screen.row('weapp').toggle('状态');
      await confirm();
      expect(screen.row('weapp').isOn('状态')).toBe(false);
      expect(messages()).toEqual(['操作失败']);
    });
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /system/client/:ids'));

    it('确认后删除并刷新列表，取消时不删除', async () => {
      const screen = await openPage();
      await screen.row('weapp').click('删除');
      expect(confirmation()).toBe('是否确认删除客户端管理编号为"2"的数据项？');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      await screen.row('weapp').click('删除');
      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /system/client/2', 'GET /system/client/list']);
      expect(messages()).toEqual(['删除成功']);
    });

    it('删除选中的多个客户端', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('删除')).toBe(true);
      for (const row of screen.rows()) await row.select();

      await screen.click('删除');
      await confirm();

      expect(backend.last('DELETE /system/client/:ids').params.ids).toBe('1,2');
    });
  });

  it('按当前条件导出', async () => {
    backend.on('POST /system/client/export', () => new Blob(['客户端']));
    const screen = await openPage();
    await screen.fill({ 客户端key: 'pc' });

    await screen.click('导出');

    expect(backend.last('POST /system/client/export').body).toMatchObject({ clientKey: 'pc' });
    expect(downloads).toEqual([{ name: expect.stringMatching(/^client_\d+\.xlsx$/), blob: expect.any(Blob) }]);
  });
});
