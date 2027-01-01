import LoginInfoPage from '@/views/monitor/loginInfo/index.vue';
import { open } from '../../support/app';
import { backend, fail, page } from '../../support/backend';
import { downloads } from '../../support/browser';
import { expectListRecovers } from '../../support/form';
import { confirm, confirmation, dismiss, messages } from '../../support/screen';

const success = {
  infoId: 1,
  userName: 'admin',
  clientKey: 'pc',
  deviceType: 'pc',
  ipaddr: '127.0.0.1',
  loginLocation: '内网IP',
  os: 'macOS',
  browser: 'Chrome',
  status: '0',
  msg: '登录成功',
  loginTime: '2027-01-01 08:30:00'
};
const failure = { ...success, infoId: 2, userName: 'tom', clientKey: 'app', deviceType: 'android', status: '1', msg: '密码输入错误' };

describe('登录日志', () => {
  beforeEach(() => backend.on('GET /monitor/loginInfo/list', page([success, failure], 25)));

  const openPage = async () => {
    const screen = await open(LoginInfoPage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /monitor/loginInfo/list').query;
  const sorted = { orderByColumn: 'loginTime', isAsc: 'descending' };

  it('列出登录记录，最新的在前', async () => {
    const screen = await open(LoginInfoPage);
    const common = { 地址: '127.0.0.1', 登录地点: '内网IP', 操作系统: 'macOS', 浏览器: 'Chrome', 访问时间: '2027-01-01 08:30:00' };

    expect(screen.rows().map((row) => row.values())).toEqual([
      { 访问编号: '1', 用户名称: 'admin', 客户端: 'pc', 设备类型: 'PC', ...common, 登录状态: '成功', 描述: '登录成功' },
      { 访问编号: '2', 用户名称: 'tom', 客户端: 'app', 设备类型: '安卓', ...common, 登录状态: '失败', 描述: '密码输入错误' }
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10', ...sorted });
  });

  it.each([
    ['remove', ['删除', '清空']],
    ['unlock', ['解锁']],
    ['export', ['导出']],
    ['list', []]
  ])('只有 %s 权限时只显示对应操作', async (permission, toolbar) => {
    const screen = await open(LoginInfoPage, { permissions: ['monitor:loginInfo:list', `monitor:loginInfo:${permission}`], roles: ['common'] });

    expect(['删除', '清空', '解锁', '导出'].filter((name) => screen.has(name))).toEqual(toolbar);
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复条件和排序', async () => {
      const screen = await openPage();
      await screen.sortBy('用户名称');
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10', orderByColumn: 'userName', isAsc: 'descending' });

      await screen.fill({ 登录地址: '127', 用户名称: 'tom', 状态: '失败', 登录时间: ['2027-01-01', '2027-01-31'] });
      await screen.click('搜索');
      expect(query()).toEqual({
        pageNum: '1',
        pageSize: '10',
        ipaddr: '127',
        userName: 'tom',
        status: '1',
        'params[beginTime]': '2027-01-01 00:00:00',
        'params[endTime]': '2027-01-31 23:59:59',
        orderByColumn: 'userName',
        isAsc: 'descending'
      });

      await screen.goToPage(2);
      backend.forget();
      await screen.click('重置');
      expect(backend.calls()).toHaveLength(1);
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', ...sorted });
      expect(screen.values('登录地址', '状态', '登录时间')).toEqual({ 登录地址: '', 状态: '', 登录时间: ['', ''] });
    });

    it.each(['登录地址', '用户名称'])('在“%s”中按回车开始查询', async (label) => {
      const screen = await openPage();
      await screen.fill({ [label]: 'x' });

      await screen.field(label).enter();

      expect(Object.values(query())).toContain('x');
    });

    it('点击表头在降序和升序之间切换；再次点击已选中的箭头时不变', async () => {
      const screen = await openPage();
      const orders: unknown[] = [];
      for (const header of ['访问时间', '访问时间', '用户名称', '用户名称']) {
        await screen.sortBy(header);
        orders.push([query().orderByColumn, query().isAsc]);
      }
      expect(orders).toEqual([
        ['loginTime', 'ascending'],
        ['loginTime', 'descending'],
        ['userName', 'descending'],
        ['userName', 'ascending']
      ]);

      backend.forget();
      await screen.press('.sort-caret.ascending');
      expect(backend.calls()).toEqual([]);
    });

    it('修改每页条数，隐藏查询条件后刷新', async () => {
      const screen = await openPage();

      await screen.pageSize(20);
      expect(query()).toMatchObject({ pageNum: '1', pageSize: '20' });

      await screen.click('隐藏搜索');
      expect(screen.has('搜索')).toBe(false);
      await screen.click('刷新');
      expect(backend.calls('GET /monitor/loginInfo/list')).toHaveLength(2);
    });

    it('没有数据时不显示分页，查询失败后可以继续操作', async () => {
      backend.on('GET /monitor/loginInfo/list', page([]));
      const screen = await open(LoginInfoPage);
      expect(screen.find('.el-pagination')).toBeUndefined();

      await expectListRecovers(screen, 'GET /monitor/loginInfo/list');
    });
  });

  it('确认后删除选中的日志，取消时不删除', async () => {
    backend.on('DELETE /monitor/loginInfo/:ids');
    const screen = await openPage();
    expect(screen.isDisabled('删除')).toBe(true);
    for (const row of screen.rows()) await row.select();

    await screen.click('删除');
    expect(confirmation()).toBe('是否确认删除访问编号为"1,2"的数据项?');
    await dismiss();
    expect(backend.calls()).toEqual([]);

    await screen.click('删除');
    await confirm();
    expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /monitor/loginInfo/1,2', 'GET /monitor/loginInfo/list']);
    expect(messages()).toEqual(['删除成功']);
  });

  it('确认后清空，取消时不清空', async () => {
    backend.on('DELETE /monitor/loginInfo/clean');
    const screen = await openPage();
    await screen.click('清空');
    expect(confirmation()).toBe('是否确认清空所有登录日志数据项?');
    await dismiss();
    expect(backend.calls()).toEqual([]);

    await screen.click('清空');
    await confirm();

    expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /monitor/loginInfo/clean', 'GET /monitor/loginInfo/list']);
    expect(messages()).toEqual(['清空成功']);
  });

  it('选中一条时可以解锁该用户', async () => {
    backend.on('GET /monitor/loginInfo/unlock/:name');
    const screen = await openPage();
    expect(screen.isDisabled('解锁')).toBe(true);
    await screen.row('tom').select();
    await screen.row('admin').select();
    expect(screen.isDisabled('解锁')).toBe(true);
    await screen.row('admin').select();

    await screen.click('解锁');
    expect(confirmation()).toBe('是否确认解锁用户"tom"数据项?');
    await dismiss();
    expect(backend.calls()).toEqual([]);
    await screen.click('解锁');
    await confirm();
    expect(backend.last('GET /monitor/loginInfo/unlock/:name').params.name).toBe('tom');
    expect(messages()).toEqual(['用户tom解锁成功']);

    backend.on('GET /monitor/loginInfo/unlock/:name', fail('解锁失败'));
    await screen.click('解锁');
    await confirm();
    expect(messages().at(-1)).toBe('解锁失败');
  });

  it('按当前条件导出，包括刚选择的登录时间', async () => {
    backend.on('POST /monitor/loginInfo/export', () => new Blob(['日志']));
    const screen = await openPage();
    await screen.fill({ 用户名称: 'tom', 登录时间: ['2027-01-01', '2027-01-31'] });

    await screen.click('导出');

    expect(backend.last('POST /monitor/loginInfo/export').body).toMatchObject({
      userName: 'tom',
      'params[beginTime]': '2027-01-01 00:00:00',
      'params[endTime]': '2027-01-31 23:59:59'
    });
    expect(downloads).toEqual([{ name: expect.stringMatching(/^loginInfo_\d+\.xlsx$/), blob: expect.any(Blob) }]);
  });
});
