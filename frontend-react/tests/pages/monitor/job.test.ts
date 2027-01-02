import JobPage from '@/pages/monitor/job';
import { open } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import { downloads } from '../../support/browser';
import {
  appears,
  expectErrorsCleared,
  expectFiltersClear,
  expectLimits,
  expectListRecovers,
  expectPageKept,
  expectSelectionCleared,
  itShowsOnlyPermitted
} from '../../support/form';
import { confirm, confirmation, dismiss, messages, type Screen } from '../../support/screen';

const clean = {
  jobId: 1,
  jobName: '清理日志',
  jobGroup: 'SYSTEM',
  handlerKey: 'cleanLog',
  handlerParams: '{"days":30}',
  cronExpression: '0 0 3 * * ?',
  misfirePolicy: '2',
  concurrent: '0',
  status: '0',
  remark: '每天凌晨'
};
const sync = {
  ...clean,
  jobId: 2,
  jobName: '同步部门',
  handlerKey: 'syncDept',
  handlerParams: '{}',
  misfirePolicy: '0',
  concurrent: '1',
  status: '1',
  remark: ''
};
const HANDLERS = 'GET /monitor/job/handlerKeys';

describe('定时任务', () => {
  beforeEach(() => backend.on('GET /monitor/job/list', page([clean, sync], 25)).on(HANDLERS, ok(['noop', 'cleanLog', 'syncDept'])));

  const openPage = async () => {
    const screen = await open(JobPage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /monitor/job/list').query;
  const labels = ['任务名称', '任务分组', '处理器标识', '处理器参数', 'Cron表达式', '错过策略', '并发策略', '任务状态', '备注'];
  const blank = {
    任务名称: '',
    任务分组: '系统任务',
    处理器标识: 'noop',
    处理器参数: '{}',
    Cron表达式: '0 0/30 * * * ?',
    错过策略: '默认策略',
    并发策略: '禁止并发',
    任务状态: '暂停',
    备注: ''
  };

  it('列出任务', async () => {
    const screen = await open(JobPage);

    expect(screen.rows().map((row) => [row.values(), row.isOn('任务状态')])).toEqual([
      [
        {
          任务ID: '1',
          任务名称: '清理日志',
          任务分组: '系统任务',
          处理器: 'cleanLog',
          Cron表达式: '0 0 3 * * ?',
          错过策略: '立即补跑',
          并发策略: '允许并发',
          任务状态: '',
          备注: '每天凌晨'
        },
        true
      ],
      [
        {
          任务ID: '2',
          任务名称: '同步部门',
          任务分组: '系统任务',
          处理器: 'syncDept',
          Cron表达式: '0 0 3 * * ?',
          错过策略: '默认策略',
          并发策略: '禁止并发',
          任务状态: '',
          备注: ''
        },
        false
      ]
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
  });

  itShowsOnlyPermitted(JobPage, 'monitor:job:list', {
    'monitor:job:add': { toolbar: ['新增'], calls: ['POST /monitor/job'] },
    'monitor:job:edit': { toolbar: ['修改'], row: ['修改'], calls: ['PUT /monitor/job'] },
    'monitor:job:remove': { toolbar: ['删除'], row: ['删除'], calls: ['DELETE /monitor/job/1'] },
    'monitor:job:export': { toolbar: ['导出'], calls: ['POST /monitor/job/export'] },
    'monitor:job:run': { row: ['执行一次'], calls: ['PUT /monitor/job/run/1'] }
  });

  it.each([
    ['monitor:job:changeStatus', false],
    ['monitor:job:edit', true]
  ])('有 %s 权限时，状态开关锁定为 %s；不请求无权读取的处理器', async (permission, locked) => {
    const screen = await open(JobPage, { permissions: ['monitor:job:list', permission], roles: ['common'] });

    expect(screen.rows().map((row) => [row.isOn('任务状态'), row.isLocked('任务状态')])).toEqual([
      [true, locked],
      [false, locked]
    ]);
    expect(backend.calls(HANDLERS)).toEqual([]);
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复', async () => {
      const screen = await openPage();
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10' });

      await screen.fill({ 任务名称: '清理', 任务分组: '系统任务', 任务状态: '暂停' });
      await screen.click('搜索');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', jobName: '清理', jobGroup: 'SYSTEM', status: '1' });

      await screen.goToPage(2);
      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.values('任务名称', '任务分组', '任务状态')).toEqual({ 任务名称: '', 任务分组: '', 任务状态: '' });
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
      expect(backend.calls('GET /monitor/job/list')).toHaveLength(2);
    });

    it('没有数据时显示共 0 条，查询失败后可以继续操作', async () => {
      backend.on('GET /monitor/job/list', page([]));
      const screen = await open(JobPage);
      expect(screen.text()).toContain('共 0 条');

      await expectListRecovers(screen, 'GET /monitor/job/list');
    });

    it('选择的条件可以清空', async () => {
      await expectFiltersClear(await openPage(), 'GET /monitor/job/list', { 任务分组: ['系统任务', 'jobGroup'], 任务状态: ['暂停', 'status'] });
    });

    it('翻页后不再保留原来的选择', async () => {
      await expectSelectionCleared(await openPage(), '删除');
    });

    it.each<[string, (screen: Screen) => Promise<unknown>]>([
      ['点击搜索', (screen) => screen.click('搜索')],
      ['在“任务名称”中按回车', (screen) => screen.field('任务名称').enter()]
    ])('刷新停在当前页，%s后回到第一页', async (_way, search) => {
      await expectPageKept(await openPage(), 'GET /monitor/job/list', search);
    });
  });

  describe('新增', () => {
    const openForm = async () => {
      const screen = await openPage();
      await screen.click('新增');
      return { screen, form: screen.dialog() };
    };

    it('填写后保存并刷新列表', async () => {
      let saving: unknown;
      const { screen, form } = await openForm();
      backend.on('POST /monitor/job', async () => {
        saving = await appears(() => form.find('.ant-btn-loading'));
        return ok();
      });
      expect(form.title).toBe('新增定时任务');
      // 新任务默认暂停，避免保存后立即按默认表达式执行
      expect(form.values(...labels)).toEqual(blank);
      expect(await form.field('处理器标识').options()).toEqual(['noop', 'cleanLog', 'syncDept']);

      await form.fill({
        任务名称: '清理缓存',
        任务分组: '业务任务',
        处理器标识: 'cleanLog',
        处理器参数: '{"a":1}',
        Cron表达式: '0 0 1 * * ?',
        错过策略: '跳过本次',
        并发策略: '允许并发',
        任务状态: '正常',
        备注: '说明'
      });
      await form.click('确定');

      expect(backend.last('POST /monitor/job').body).toEqual({
        jobName: '清理缓存',
        jobGroup: 'BUSINESS',
        handlerKey: 'cleanLog',
        handlerParams: '{"a":1}',
        cronExpression: '0 0 1 * * ?',
        misfirePolicy: '3',
        concurrent: '0',
        status: '0',
        remark: '说明'
      });
      expect(saving).toBe(true);
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /monitor/job/list')).toHaveLength(1);
    });

    it('必填项为空或超过长度时提示，不提交', async () => {
      backend.on(HANDLERS, ok([]));
      const { form } = await openForm();
      await form.fill({ 处理器参数: '', Cron表达式: '' });
      backend.forget();
      await form.click('确定');
      expect(await form.errors()).toEqual({
        任务名称: '任务名称不能为空',
        处理器标识: '处理器标识不能为空',
        处理器参数: '处理器参数不能为空',
        Cron表达式: 'Cron表达式不能为空'
      });
      expect(backend.calls()).toEqual([]);
    });

    it('超过长度时提示', async () => {
      const { form } = await openForm();

      await expectLimits(form, {
        任务名称: [128, '任务名称长度不能超过128个字符'],
        Cron表达式: [255, 'Cron表达式长度不能超过255个字符'],
        备注: [500, '备注长度不能超过500个字符']
      });
    });

    it('后端拒绝时保留已填写的内容，可以再次提交', async () => {
      backend.on('POST /monitor/job', fail('Cron表达式不正确'));
      const { form } = await openForm();
      await form.fill({ 任务名称: '清理缓存', Cron表达式: 'x' });

      await form.click('确定');

      expect(messages()).toEqual(['Cron表达式不正确']);
      expect(form.values('任务名称', 'Cron表达式')).toEqual({ 任务名称: '清理缓存', Cron表达式: 'x' });
      expect(form.find('.ant-btn-loading')).toBeUndefined();
    });

    it('读取处理器失败时只提示一次，不打开表单', async () => {
      backend.on(HANDLERS, fail('处理器读取失败'));
      const screen = await openPage();

      await screen.click('新增');

      expect(messages()).toEqual(['处理器读取失败']);
      expect(screen.hasDialog()).toBe(false);
    });

    it('处理器应答格式错误时明确提示', async () => {
      backend.on(HANDLERS, ok({}));
      const screen = await openPage();

      await screen.click('新增');

      expect(messages()).toEqual(['任务处理器响应 data 必须是数组']);
      expect(screen.hasDialog()).toBe(false);
    });

    it.each(['取消', '关闭'])('%s修改后再新增，恢复默认内容', async (way) => {
      backend.on('GET /monitor/job/:id', ok(clean));
      const screen = await openPage();
      await screen.row('清理日志').click('修改');
      await (way === '取消' ? screen.dialog().click('取消') : screen.dialog().close());
      expect(screen.hasDialog()).toBe(false);

      await screen.click('新增');

      expect(screen.dialog().values(...labels)).toEqual(blank);
    });

    it('再次打开表单时不显示上次的校验提示', async () => {
      await expectErrorsCleared(await openPage());
    });
  });

  describe('修改', () => {
    beforeEach(() =>
      backend
        .on('GET /monitor/job/:id', (request) => ok(request.params.id === '1' ? { ...clean, createTime: '2027-01-01' } : sync))
        .on('PUT /monitor/job')
    );

    it('显示原有内容，保存修改后的内容', async () => {
      const screen = await openPage();
      await screen.row('清理日志').click('修改');
      const form = screen.dialog();
      expect(form.title).toBe('修改定时任务');
      expect(form.values(...labels)).toEqual({
        任务名称: '清理日志',
        任务分组: '系统任务',
        处理器标识: 'cleanLog',
        处理器参数: '{"days":30}',
        Cron表达式: '0 0 3 * * ?',
        错过策略: '立即补跑',
        并发策略: '允许并发',
        任务状态: '正常',
        备注: '每天凌晨'
      });
      expect(await form.field('处理器标识').options()).toEqual(['noop', 'cleanLog', 'syncDept']);

      await form.fill({ 处理器参数: '{"days":7}' });
      await form.click('确定');

      expect(backend.last('PUT /monitor/job').body).toEqual({ ...clean, handlerParams: '{"days":7}' });
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
    });

    it('只有选中一行时才能用工具栏修改', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('同步部门').select();
      await screen.row('清理日志').select();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('清理日志').select();

      await screen.click('修改');

      expect(screen.dialog().field('任务名称').value()).toBe('同步部门');
    });
  });

  describe('启用和暂停', () => {
    it.each([
      ['清理日志', '暂停', 1, '1', false],
      ['同步部门', '启用', 2, '0', true]
    ])('%s 确认后%s', async (name, action, jobId, status, on) => {
      const screen = await openPage();
      backend.on('PUT /monitor/job/changeStatus', (call) => {
        backend.on('GET /monitor/job/list', page([clean, sync].map((job) => (job.jobId === jobId ? { ...job, ...call.body } : job))));
        return ok();
      });

      await screen.row(name).toggle('任务状态');
      expect(confirmation()).toBe(`确认要${action}任务 "${name}" 吗？`);
      expect(backend.calls()).toEqual([]);
      await confirm();

      expect(backend.last('PUT /monitor/job/changeStatus').body).toEqual({ jobId, status });
      expect(messages()).toEqual([`${action}成功`]);
      expect(screen.row(name).isOn('任务状态')).toBe(on);
    });

    it('取消确认或后端拒绝时恢复原状态', async () => {
      const screen = await openPage();
      await screen.row('清理日志').toggle('任务状态');
      await dismiss();
      expect(screen.row('清理日志').isOn('任务状态')).toBe(true);
      expect(backend.calls()).toEqual([]);

      backend.on('PUT /monitor/job/changeStatus', fail('处理器不存在'));
      await screen.row('同步部门').toggle('任务状态');
      await confirm();
      expect(screen.row('同步部门').isOn('任务状态')).toBe(false);
      expect(messages()).toEqual(['处理器不存在']);
    });
  });

  describe('执行一次', () => {
    beforeEach(() => backend.on('PUT /monitor/job/run/:id'));

    it('确认后提交，取消时不执行', async () => {
      const screen = await openPage();
      await screen.row('清理日志').click('执行一次');
      expect(confirmation()).toBe('是否确认立即执行任务 "清理日志" 一次？');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      await screen.row('清理日志').click('执行一次');
      await confirm();

      expect(backend.last('PUT /monitor/job/run/:id').params.id).toBe('1');
      expect(messages()).toEqual(['执行请求已提交']);
    });

    it('暂停的任务不能执行', async () => {
      const screen = await openPage();

      expect(screen.row('同步部门').isDisabled('执行一次')).toBe(true);
      expect(screen.row('清理日志').isDisabled('执行一次')).toBe(false);
    });
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /monitor/job/:ids'));

    it('确认后删除并刷新列表，取消时不删除', async () => {
      const screen = await openPage();
      await screen.row('同步部门').click('删除');
      expect(confirmation()).toBe('是否确认删除任务编号为 "2" 的数据项？');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      await screen.row('同步部门').click('删除');
      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /monitor/job/2', 'GET /monitor/job/list']);
      expect(messages()).toEqual(['删除成功']);
    });

    it('删除选中的多个任务', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('删除')).toBe(true);
      for (const row of screen.rows()) await row.select();

      await screen.click('删除');
      await confirm();

      expect(backend.last('DELETE /monitor/job/:ids').params.ids).toBe('1,2');
    });
  });

  it('按当前条件导出', async () => {
    backend.on('POST /monitor/job/export', () => new Blob(['任务']));
    const screen = await openPage();
    await screen.fill({ 任务名称: '清理' });

    await screen.click('导出');

    expect(backend.last('POST /monitor/job/export').body).toMatchObject({ jobName: '清理' });
    expect(downloads).toEqual([{ name: expect.stringMatching(/^job_\d+\.xlsx$/), blob: expect.any(Blob) }]);
  });
});
