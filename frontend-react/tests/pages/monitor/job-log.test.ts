import JobLogPage from '@/pages/monitor/jobLog';
import { open } from '../../support/app';
import { backend, fail, page } from '../../support/backend';
import { downloads } from '../../support/browser';
import { expectFiltersClear, expectListRecovers, expectPageKept, expectSelectionCleared, itShowsOnlyPermitted } from '../../support/form';
import { confirm, confirmation, dismiss, messages, type Screen } from '../../support/screen';

const done = {
  jobLogId: 1,
  jobName: '清理日志',
  jobGroup: 'SYSTEM',
  handlerKey: 'cleanLog',
  triggerSource: 'MANUAL',
  status: '0',
  durationMs: 120,
  startTime: '2027-01-01 03:00:00',
  endTime: '2027-01-01 03:00:01',
  jobMessage: '执行成功',
  exceptionInfo: ''
};
const failed = { ...done, jobLogId: 2, triggerSource: 'CRON', status: '1', jobMessage: '执行失败', exceptionInfo: '磁盘已满' };
const running = { ...done, jobLogId: 3, status: '2', durationMs: null, endTime: null, jobMessage: '' };

describe('任务日志', () => {
  beforeEach(() => backend.on('GET /monitor/jobLog/list', page([done, failed, running], 25)));

  const openPage = async () => {
    const screen = await open(JobLogPage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /monitor/jobLog/list').query;

  it('列出执行记录，包括正在执行的任务', async () => {
    const screen = await open(JobLogPage);
    const common = { 任务名称: '清理日志', 任务分组: '系统任务', 处理器: 'cleanLog', 开始时间: '2027-01-01 03:00:00' };

    expect(screen.rows().map((row) => row.values())).toEqual([
      {
        日志ID: '1',
        ...common,
        触发来源: 'MANUAL',
        执行状态: '成功',
        '耗时(毫秒)': '120',
        结束时间: '2027-01-01 03:00:01',
        执行消息: '执行成功',
        异常信息: ''
      },
      {
        日志ID: '2',
        ...common,
        触发来源: 'CRON',
        执行状态: '失败',
        '耗时(毫秒)': '120',
        结束时间: '2027-01-01 03:00:01',
        执行消息: '执行失败',
        异常信息: '磁盘已满'
      },
      { 日志ID: '3', ...common, 触发来源: 'MANUAL', 执行状态: '执行中', '耗时(毫秒)': '', 结束时间: '', 执行消息: '', 异常信息: '' }
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
  });

  itShowsOnlyPermitted(JobLogPage, 'monitor:jobLog:list', {
    'monitor:jobLog:remove': { toolbar: ['删除', '清空'], calls: ['DELETE /monitor/jobLog/1', 'DELETE /monitor/jobLog/clean'] },
    'monitor:jobLog:export': { toolbar: ['导出'], calls: ['POST /monitor/jobLog/export'] }
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复', async () => {
      const screen = await openPage();
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10' });

      expect(await screen.field('执行状态').options()).toEqual(['成功', '失败', '执行中']);
      await screen.fill({ 任务名称: '清理', 任务分组: '系统任务', 执行状态: '执行中' });
      await screen.click('搜索');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', jobName: '清理', jobGroup: 'SYSTEM', status: '2' });

      await screen.goToPage(2);
      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.values('任务名称', '任务分组', '执行状态')).toEqual({ 任务名称: '', 任务分组: '', 执行状态: '' });
    });

    it('在“任务名称”中按回车开始查询', async () => {
      const screen = await openPage();
      await screen.fill({ 任务名称: '清理' });
      // 输入时不查询
      expect(backend.calls()).toEqual([]);

      await screen.field('任务名称').enter();

      expect(query()).toMatchObject({ jobName: '清理' });
    });

    it('修改每页条数，隐藏查询条件后刷新', async () => {
      const screen = await openPage();

      await screen.pageSize(20);
      expect(query()).toEqual({ pageNum: '1', pageSize: '20' });

      await screen.click('隐藏搜索');
      expect(screen.has('搜索')).toBe(false);
      await screen.click('刷新');
      expect(backend.calls('GET /monitor/jobLog/list')).toHaveLength(2);
    });

    it('没有数据时显示共 0 条，查询失败后可以继续操作', async () => {
      backend.on('GET /monitor/jobLog/list', page([]));
      const screen = await open(JobLogPage);
      expect(screen.text()).toContain('共 0 条');

      await expectListRecovers(screen, 'GET /monitor/jobLog/list');
    });

    it('选择的条件可以清空', async () => {
      await expectFiltersClear(await openPage(), 'GET /monitor/jobLog/list', { 任务分组: ['系统任务', 'jobGroup'], 执行状态: ['失败', 'status'] });
    });

    it('翻页后不再保留原来的选择', async () => {
      await expectSelectionCleared(await openPage(), '删除');
    });

    it.each<[string, (screen: Screen) => Promise<unknown>]>([
      ['点击搜索', (screen) => screen.click('搜索')],
      ['在“任务名称”中按回车', (screen) => screen.field('任务名称').enter()]
    ])('刷新停在当前页，%s后回到第一页', async (_way, search) => {
      await expectPageKept(await openPage(), 'GET /monitor/jobLog/list', search);
    });
  });

  it('确认后删除选中的日志，取消时不删除', async () => {
    backend.on('DELETE /monitor/jobLog/:ids');
    const screen = await openPage();
    expect(screen.isDisabled('删除')).toBe(true);
    await screen.rows()[0].select();
    await screen.rows()[1].select();

    await screen.click('删除');
    expect(confirmation()).toBe('是否确认删除任务日志编号为 "1,2" 的数据项？');
    await dismiss();
    expect(backend.calls()).toEqual([]);

    await screen.click('删除');
    await confirm();
    expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /monitor/jobLog/1,2', 'GET /monitor/jobLog/list']);
    expect(messages()).toEqual(['删除成功']);
  });

  it('确认后清空，取消或失败时不刷新', async () => {
    backend.on('DELETE /monitor/jobLog/clean', fail('清空失败'));
    const screen = await openPage();
    await screen.click('清空');
    expect(confirmation()).toBe('是否确认清空所有任务日志数据项？');
    await dismiss();
    expect(backend.calls()).toEqual([]);

    await screen.click('清空');
    await confirm();
    expect(messages()).toEqual(['清空失败']);
    expect(backend.calls('GET /monitor/jobLog/list')).toEqual([]);

    backend.on('DELETE /monitor/jobLog/clean');
    await screen.click('清空');
    await confirm();
    expect(messages().at(-1)).toBe('清空成功');
    expect(backend.calls('GET /monitor/jobLog/list')).toHaveLength(1);
  });

  it('按当前条件导出', async () => {
    backend.on('POST /monitor/jobLog/export', () => new Blob(['日志']));
    const screen = await openPage();
    await screen.fill({ 任务名称: '清理' });

    await screen.click('导出');

    expect(backend.last('POST /monitor/jobLog/export').body).toMatchObject({ jobName: '清理' });
    expect(downloads).toEqual([{ name: expect.stringMatching(/^jobLog_\d+\.xlsx$/), blob: expect.any(Blob) }]);
  });
});
