import InvitePage from '@/views/system/invite/index.vue';
import { open } from '../../support/app';
import { backend, fail, offline, page } from '../../support/backend';
import { downloads } from '../../support/browser';
import { actions } from '../../support/form';
import { confirm, confirmation, dismiss, messages } from '../../support/screen';

const unused = {
  inviteId: 1,
  inviteCode: 'CODE-UNUSED',
  status: '0',
  usedUserEmail: '',
  creatorName: 'admin',
  createTime: '2027-01-01 08:00:00',
  expireTime: '2027-02-01 08:00:00',
  usedTime: null,
  canceledTime: null,
  remark: '招聘',
  canceledReason: ''
};
const used = { ...unused, inviteId: 2, inviteCode: 'CODE-USED', status: '1', usedUserEmail: 'tom@example.com', usedTime: '2027-01-02 09:00:00' };
const canceled = { ...unused, inviteId: 3, inviteCode: 'CODE-CANCELED', status: '2', canceledTime: '2027-01-03 10:00:00', canceledReason: '误发' };
const expired = { ...unused, inviteId: 4, inviteCode: 'CODE-EXPIRED', status: '3' };
/** 邀请码单元格中还有复制按钮。 */
const cell = (code: string) => `${code} 复制`;

describe('邀请码管理', () => {
  beforeEach(() => backend.on('GET /system/invite/list', page([unused, used, canceled, expired], 25)));

  const openPage = async () => {
    const screen = await open(InvitePage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /system/invite/list').query;

  it('列出邀请码及其使用、作废情况', async () => {
    const screen = await open(InvitePage);

    expect(screen.rows()).toHaveLength(4);
    expect(screen.row(cell('CODE-USED')).values()).toEqual({
      邀请码: 'CODE-USED 复制',
      总状态: '已使用',
      使用人邮箱: 'tom@example.com',
      生成人: 'admin',
      生成时间: '2027-01-01 08:00:00',
      过期时间: '2027-02-01 08:00:00',
      使用时间: '2027-01-02 09:00:00',
      作废时间: '',
      备注: '招聘',
      作废原因: ''
    });
    expect(screen.row(cell('CODE-CANCELED')).values()).toMatchObject({ 总状态: '已作废', 作废时间: '2027-01-03 10:00:00', 作废原因: '误发' });
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
  });

  it.each([
    ['add', ['生成邀请码'], ['复制']],
    ['edit', ['作废'], ['复制', '作废']],
    ['remove', ['删除'], ['复制', '删除']],
    ['export', ['导出'], ['复制']]
  ])('只有 %s 权限时只显示对应操作', async (permission, toolbar, row) => {
    const screen = await open(InvitePage, { permissions: ['system:invite:list', `system:invite:${permission}`] });

    expect(actions(screen)).toEqual({ toolbar, row });
  });

  it('只有未使用的可以作废，只有已使用的不能删除', async () => {
    const screen = await open(InvitePage);

    expect(screen.rows().map((row) => [row.isDisabled('作废'), row.isDisabled('删除')])).toEqual([
      [false, false],
      [true, true],
      [true, false],
      [true, false]
    ]);
  });

  it('按全部条件查询，从第一页开始；重置后恢复', async () => {
    const screen = await openPage();
    await screen.goToPage(2);
    expect(query()).toEqual({ pageNum: '2', pageSize: '10' });

    await screen.fill({ 邀请码: 'CODE', 总状态: '已使用', 使用人邮箱: 'tom', 生成人: 'admin', 生成时间: ['2027-01-01', '2027-01-31'] });
    await screen.click('搜索');
    const filters = {
      inviteCode: 'CODE',
      status: '1',
      usedUserEmail: 'tom',
      creatorName: 'admin',
      'params[beginTime]': '2027-01-01 00:00:00',
      'params[endTime]': '2027-01-31 23:59:59'
    };
    expect(query()).toEqual({ pageNum: '1', pageSize: '10', ...filters });

    backend.on('POST /system/invite/export', () => new Blob(['邀请码']));
    await screen.click('导出');
    expect(backend.last('POST /system/invite/export').body).toMatchObject(filters);
    expect(downloads).toEqual([{ name: expect.stringMatching(/^invite_\d+\.xlsx$/), blob: expect.any(Blob) }]);

    await screen.pageSize(20);
    await screen.click('重置');
    expect(query()).toEqual({ pageNum: '1', pageSize: '20' });
    expect(screen.values('邀请码', '总状态', '生成时间')).toEqual({ 邀请码: '', 总状态: '', 生成时间: ['', ''] });
  });

  it.each(['邀请码', '使用人邮箱', '生成人'])('在“%s”中按回车开始查询', async (label) => {
    const screen = await openPage();
    await screen.fill({ [label]: 'x' });

    await screen.field(label).enter();

    expect(Object.values(query())).toContain('x');
  });

  it('没有数据时不显示分页，查询失败后可以继续操作', async () => {
    backend.on('GET /system/invite/list', page([]));
    const screen = await openPage();
    expect(screen.find('.el-pagination')).toBeUndefined();

    backend.on('GET /system/invite/list', offline);
    backend.forget();
    await screen.click('刷新');
    await screen.loaded();
    expect(backend.calls('GET /system/invite/list')).toHaveLength(1);

    await screen.click('隐藏搜索');
    expect(screen.has('搜索')).toBe(false);
  });

  it.each([
    [true, '邀请码已复制'],
    [false, '复制失败，请手动复制']
  ])('复制邀请码，浏览器返回 %s 时提示“%s”', async (succeeded, message) => {
    const copied: string[] = [];
    document.execCommand = () => {
      const { value, selectionStart, selectionEnd } = document.querySelector<HTMLTextAreaElement>('body > textarea')!;
      copied.push(value.slice(selectionStart, selectionEnd));
      return succeeded;
    };
    const screen = await openPage();

    await screen.row(cell('CODE-UNUSED')).click('复制');

    expect(copied).toEqual(['CODE-UNUSED']);
    expect(messages()).toEqual([message]);
    expect(document.querySelector('body > textarea')).toBeNull();
  });

  describe('生成', () => {
    const openForm = async () => {
      const screen = await openPage();
      await screen.click('生成邀请码');
      return { screen, form: screen.dialog() };
    };
    beforeEach(() => backend.on('POST /system/invite/generate'));

    it('默认生成一个永久有效的邀请码', async () => {
      const { screen, form } = await openForm();
      expect(form.title).toBe('生成邀请码');
      expect(form.values('生成数量', '永久有效')).toEqual({ 生成数量: '1', 永久有效: true });
      expect(form.hasField('过期时间')).toBe(false);

      await form.click('确定');

      expect(backend.last('POST /system/invite/generate').body).toEqual({ generateCount: 1, remark: '' });
      expect(messages()).toEqual(['生成成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/invite/list')).toHaveLength(1);
    });

    it('不是永久有效时必须选择过期时间', async () => {
      const { form } = await openForm();
      await form.fill({ 生成数量: 5, 永久有效: false, 备注: '活动' });
      await form.click('确定');
      expect(await form.errors()).toEqual({ 过期时间: '请选择过期时间' });
      expect(backend.calls()).toEqual([]);

      await form.fill({ 过期时间: '2027-06-30 18:00:00' });
      await form.click('确定');

      expect(backend.last('POST /system/invite/generate').body).toEqual({ generateCount: 5, expireTime: '2027-06-30 18:00:00', remark: '活动' });
    });

    it('改回永久有效后不再提交过期时间', async () => {
      const { form } = await openForm();
      await form.fill({ 永久有效: false });
      await form.fill({ 过期时间: '2027-06-30 18:00:00' });
      await form.fill({ 永久有效: true });

      await form.click('确定');

      expect(backend.last('POST /system/invite/generate').body).toEqual({ generateCount: 1, remark: '' });
    });

    it('数量在 1 到 100 之间且不能为空，备注不超过 255 个字', async () => {
      const { form } = await openForm();
      await form.fill({ 生成数量: 0 });
      expect(form.field('生成数量').value()).toBe('1');
      await form.fill({ 生成数量: 101 });
      expect(form.field('生成数量').value()).toBe('100');
      expect(form.field('备注').limit).toBe(255);

      await form.fill({ 生成数量: '' });
      await form.click('确定');

      expect(await form.errors()).toEqual({ 生成数量: '生成数量不能为空' });
      expect(backend.calls()).toEqual([]);
    });

    it.each(['取消', '关闭'])('%s后不生成，再次打开时恢复默认内容', async (way) => {
      const { screen, form } = await openForm();
      await form.fill({ 生成数量: 9, 永久有效: false, 备注: '活动' });
      await (way === '取消' ? form.click('取消') : form.close());
      expect(screen.hasDialog()).toBe(false);

      await screen.click('生成邀请码');

      expect(screen.dialog().values('生成数量', '永久有效', '备注')).toEqual({ 生成数量: '1', 永久有效: true, 备注: '' });
      expect(backend.calls()).toEqual([]);
    });

    it('再次打开时不显示上次的校验提示', async () => {
      const { screen, form } = await openForm();
      await form.fill({ 永久有效: false });
      await form.click('确定');
      expect(await form.errors()).toEqual({ 过期时间: '请选择过期时间' });
      await form.click('取消');

      await screen.click('生成邀请码');
      await screen.dialog().fill({ 永久有效: false });

      expect(await screen.dialog().errors()).toEqual({});
    });
  });

  describe('作废', () => {
    beforeEach(() => backend.on('PUT /system/invite/cancel'));

    it('填写原因后作废并刷新列表', async () => {
      const screen = await openPage();
      await screen.row(cell('CODE-UNUSED')).click('作废');
      const form = screen.dialog();
      expect(form.title).toBe('作废邀请码');
      expect(form.field('作废原因').limit).toBe(255);
      await form.click('确定');
      expect(await form.errors()).toEqual({ 作废原因: '作废原因不能为空' });
      expect(backend.calls()).toEqual([]);

      await form.fill({ 作废原因: '误发' });
      await form.click('确定');

      expect(backend.last('PUT /system/invite/cancel').body).toEqual({ inviteId: 1, canceledReason: '误发' });
      expect(messages()).toEqual(['作废成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/invite/list')).toHaveLength(1);
    });

    it('用工具栏作废选中的一个；已使用的提示不能作废', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('作废')).toBe(true);
      await screen.row(cell('CODE-USED')).select();
      await screen.click('作废');
      expect(messages()).toEqual(['仅未使用的邀请码允许作废']);
      expect(screen.hasDialog()).toBe(false);

      await screen.row(cell('CODE-UNUSED')).select();
      expect(screen.isDisabled('作废')).toBe(true);
      await screen.row(cell('CODE-USED')).select();
      await screen.click('作废');

      expect(screen.hasDialog()).toBe(true);
    });

    it.each(['取消', '关闭'])('%s后不作废，原因不带到下一个', async (way) => {
      const screen = await openPage();
      await screen.row(cell('CODE-UNUSED')).click('作废');
      await screen.dialog().click('确定');
      expect(await screen.dialog().errors()).toEqual({ 作废原因: '作废原因不能为空' });
      await screen.dialog().fill({ 作废原因: '误发' });
      await (way === '取消' ? screen.dialog().click('取消') : screen.dialog().close());
      expect(screen.hasDialog()).toBe(false);

      await screen.row(cell('CODE-UNUSED')).click('作废');

      expect(screen.dialog().field('作废原因').value()).toBe('');
      expect(await screen.dialog().errors()).toEqual({});
      expect(backend.calls()).toEqual([]);
    });
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /system/invite/:ids'));

    it('确认后删除并刷新列表', async () => {
      const screen = await openPage();
      await screen.row(cell('CODE-CANCELED')).click('删除');
      expect(confirmation()).toBe('是否确认删除邀请码 "CODE-CANCELED" ?');
      expect(backend.calls()).toEqual([]);

      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /system/invite/3', 'GET /system/invite/list']);
      expect(messages()).toEqual(['删除成功']);
    });

    it('批量删除选中的邀请码，其中有已使用的时提示', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('删除')).toBe(true);
      await screen.row(cell('CODE-UNUSED')).select();
      await screen.row(cell('CODE-USED')).select();
      await screen.click('删除');
      expect(messages()).toEqual(['已使用的邀请码不允许删除']);
      expect(confirmation()).toBe('');

      await screen.row(cell('CODE-USED')).select();
      await screen.row(cell('CODE-EXPIRED')).select();
      await screen.click('删除');
      expect(confirmation()).toBe('是否确认删除邀请码 "CODE-UNUSED、CODE-EXPIRED" ?');
      await confirm();

      expect(backend.last('DELETE /system/invite/:ids').path).toBe('/system/invite/1,4');
    });

    it('取消确认时不删除，后端拒绝时显示原因', async () => {
      const screen = await openPage();
      await screen.row(cell('CODE-UNUSED')).click('删除');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      backend.on('DELETE /system/invite/:ids', fail('邀请码已被使用'));
      await screen.row(cell('CODE-UNUSED')).click('删除');
      await confirm();

      expect(messages()).toEqual(['邀请码已被使用']);
    });
  });
});
