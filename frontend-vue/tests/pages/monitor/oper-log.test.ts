import OperLogPage from '@/views/monitor/operLog/index.vue';
import { open } from '../../support/app';
import { backend, page } from '../../support/backend';
import { downloads } from '../../support/browser';
import { expectListRecovers } from '../../support/form';
import { confirm, confirmation, dismiss, messages } from '../../support/screen';

const saved = {
  operId: 1,
  title: '用户管理',
  businessType: 1,
  method: 'SysUserController.add()',
  requestMethod: 'POST',
  operName: 'admin',
  deptName: '研发部',
  operUrl: '/system/user',
  operIp: '127.0.0.1',
  operLocation: '内网IP',
  operParam: '{"userName":"tom"}',
  jsonResult: '{"code":200}',
  status: 0,
  errorMsg: '',
  operTime: '2027-01-01 08:30:00',
  costTime: 25
};
const failed = {
  ...saved,
  operId: 2,
  title: '角色管理',
  businessType: 3,
  operName: 'tom',
  operParam: '1,2',
  jsonResult: '',
  status: 1,
  errorMsg: '角色已分配'
};

describe('操作日志', () => {
  beforeEach(() => backend.on('GET /monitor/operLog/list', page([saved, failed], 25)));

  const openPage = async () => {
    const screen = await open(OperLogPage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /monitor/operLog/list').query;
  const sorted = { orderByColumn: 'operTime', isAsc: 'descending' };

  it('列出操作记录，最新的在前', async () => {
    const screen = await open(OperLogPage);

    expect(screen.rows().map((row) => row.values())).toEqual([
      {
        日志编号: '1',
        系统模块: '用户管理',
        操作类型: '新增',
        操作人员: 'admin',
        部门: '研发部',
        操作地址: '127.0.0.1',
        操作状态: '成功',
        操作日期: '2027-01-01 08:30:00',
        消耗时间: '25毫秒'
      },
      {
        日志编号: '2',
        系统模块: '角色管理',
        操作类型: '删除',
        操作人员: 'tom',
        部门: '研发部',
        操作地址: '127.0.0.1',
        操作状态: '失败',
        操作日期: '2027-01-01 08:30:00',
        消耗时间: '25毫秒'
      }
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10', ...sorted });
  });

  it.each([
    ['remove', ['删除', '清空'], []],
    ['export', ['导出'], []],
    ['query', [], ['详细']],
    ['list', [], []]
  ])('只有 %s 权限时只显示对应操作', async (permission, toolbar, row) => {
    const screen = await open(OperLogPage, { permissions: ['monitor:operLog:list', `monitor:operLog:${permission}`], roles: ['common'] });

    expect(['删除', '清空', '导出'].filter((name) => screen.has(name))).toEqual(toolbar);
    expect(screen.rows()[0].buttons()).toEqual(row);
  });

  describe('详细', () => {
    const detail = () =>
      Object.fromEntries(
        [...document.querySelectorAll('.el-descriptions tr')].map((row) => [
          row.querySelector('.el-descriptions__label')!.textContent!.trim(),
          row.querySelector('.el-descriptions__content')!.textContent!.replace(/\s+/g, ' ').trim()
        ])
      );

    it('显示请求、返回内容和耗时', async () => {
      const screen = await openPage();

      await screen.rows()[0].click('详细');

      expect(screen.dialog().title).toBe('操作日志详细');
      expect(detail()).toEqual({
        操作状态: '正常',
        登录信息: 'admin / 研发部 / 127.0.0.1 / 内网IP',
        请求信息: 'POST /system/user',
        操作模块: '用户管理 / 新增',
        操作方法: 'SysUserController.add()',
        请求参数: '{ "userName": "tom"}',
        返回参数: '{ "code": 200}',
        消耗时间: '25ms',
        操作时间: '2027-01-01 08:30:00'
      });
    });

    it('失败的操作显示异常信息，不是 JSON 的参数原样显示', async () => {
      const screen = await openPage();

      await screen.rows()[1].click('详细');

      expect(detail()).toMatchObject({ 操作状态: '失败', 操作模块: '角色管理 / 删除', 请求参数: '"1,2"', 异常信息: '角色已分配' });
    });

    it('关闭后可以查看另一条', async () => {
      const screen = await openPage();
      await screen.rows()[1].click('详细');

      await screen.dialog().close();
      expect(screen.hasDialog()).toBe(false);
      await screen.rows()[0].click('详细');

      expect(detail()).toMatchObject({ 操作模块: '用户管理 / 新增' });
    });
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复条件和排序', async () => {
      const screen = await openPage();
      await screen.sortBy('消耗时间');
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10', orderByColumn: 'costTime', isAsc: 'descending' });

      await screen.fill({
        操作地址: '127',
        系统模块: '用户',
        操作人员: 'admin',
        类型: '新增',
        状态: '失败',
        操作时间: ['2027-01-01', '2027-01-31']
      });
      await screen.click('搜索');
      expect(query()).toEqual({
        pageNum: '1',
        pageSize: '10',
        operIp: '127',
        title: '用户',
        operName: 'admin',
        businessType: '1',
        status: '1',
        'params[beginTime]': '2027-01-01 00:00:00',
        'params[endTime]': '2027-01-31 23:59:59',
        orderByColumn: 'costTime',
        isAsc: 'descending'
      });

      await screen.goToPage(2);
      backend.forget();
      await screen.click('重置');
      expect(backend.calls()).toHaveLength(1);
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', ...sorted });
      expect(screen.values('操作地址', '类型', '操作时间')).toEqual({ 操作地址: '', 类型: '', 操作时间: ['', ''] });
    });

    it.each(['操作地址', '系统模块', '操作人员'])('在“%s”中按回车开始查询', async (label) => {
      const screen = await openPage();
      await screen.fill({ [label]: 'x' });

      await screen.field(label).enter();

      expect(Object.values(query())).toContain('x');
    });

    it('点击表头在降序和升序之间切换', async () => {
      const screen = await openPage();
      const orders: unknown[] = [];
      for (const header of ['操作日期', '操作日期', '操作人员', '操作人员', '消耗时间']) {
        await screen.sortBy(header);
        orders.push([query().orderByColumn, query().isAsc]);
      }

      expect(orders).toEqual([
        ['operTime', 'ascending'],
        ['operTime', 'descending'],
        ['operName', 'descending'],
        ['operName', 'ascending'],
        ['costTime', 'descending']
      ]);
    });

    it('再次点击已选中的排序箭头时保持当前结果', async () => {
      const screen = await openPage();
      await screen.press('.sort-caret.descending');
      backend.forget();

      await screen.press('.sort-caret.descending');

      expect(backend.calls()).toEqual([]);
    });

    it('修改每页条数，隐藏查询条件后刷新', async () => {
      const screen = await openPage();

      await screen.pageSize(20);
      expect(query()).toMatchObject({ pageNum: '1', pageSize: '20' });

      await screen.click('隐藏搜索');
      expect(screen.has('搜索')).toBe(false);
      await screen.click('刷新');
      expect(backend.calls('GET /monitor/operLog/list')).toHaveLength(2);
    });

    it('没有数据时不显示分页，查询失败后可以继续操作', async () => {
      backend.on('GET /monitor/operLog/list', page([]));
      const screen = await open(OperLogPage);
      expect(screen.find('.el-pagination')).toBeUndefined();

      await expectListRecovers(screen, 'GET /monitor/operLog/list');
    });
  });

  it('确认后删除选中的日志，取消时不删除', async () => {
    backend.on('DELETE /monitor/operLog/:ids');
    const screen = await openPage();
    expect(screen.isDisabled('删除')).toBe(true);
    for (const row of screen.rows()) await row.select();

    await screen.click('删除');
    expect(confirmation()).toBe('是否确认删除日志编号为"1,2"的数据项?');
    await dismiss();
    expect(backend.calls()).toEqual([]);

    await screen.click('删除');
    await confirm();
    expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /monitor/operLog/1,2', 'GET /monitor/operLog/list']);
    expect(messages()).toEqual(['删除成功']);
  });

  it('确认后清空，取消时不清空', async () => {
    backend.on('DELETE /monitor/operLog/clean');
    const screen = await openPage();
    await screen.click('清空');
    expect(confirmation()).toBe('是否确认清空所有操作日志数据项?');
    await dismiss();
    expect(backend.calls()).toEqual([]);

    await screen.click('清空');
    await confirm();

    expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /monitor/operLog/clean', 'GET /monitor/operLog/list']);
    expect(messages()).toEqual(['清空成功']);
  });

  it('按当前条件导出，包括刚选择的操作时间', async () => {
    backend.on('POST /monitor/operLog/export', () => new Blob(['日志']));
    const screen = await openPage();
    await screen.fill({ 系统模块: '用户', 操作时间: ['2027-01-01', '2027-01-31'] });

    await screen.click('导出');

    expect(backend.last('POST /monitor/operLog/export').body).toMatchObject({
      title: '用户',
      'params[beginTime]': '2027-01-01 00:00:00',
      'params[endTime]': '2027-01-31 23:59:59'
    });
    expect(downloads).toEqual([{ name: expect.stringMatching(/^operLog_\d+\.xlsx$/), blob: expect.any(Blob) }]);
  });
});
