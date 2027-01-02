import NoticePage from '@/pages/system/notice';
import { open } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import {
  expectErrorsCleared,
  expectFiltersClear,
  expectLimits,
  expectListRecovers,
  expectPageKept,
  expectSelectionCleared,
  itShowsOnlyPermitted
} from '../../support/form';
import { confirm, confirmation, dismiss, messages, type Screen } from '../../support/screen';

const holiday = {
  noticeId: 1,
  noticeTitle: '放假通知',
  noticeType: '1',
  noticeContent: '<p>元旦放假一天</p>',
  status: '0',
  remark: '管理员',
  createByName: 'admin',
  createTime: '2027-01-01 08:30:00'
};
const upgrade = {
  ...holiday,
  noticeId: 2,
  noticeTitle: '系统升级',
  noticeType: '2',
  noticeContent: '<p>今晚升级</p>',
  status: '1',
  createByName: 'tom'
};

describe('通知公告', () => {
  beforeEach(() => backend.on('GET /system/notice/list', page([holiday, upgrade], 25)));

  const openPage = async () => {
    const screen = await open(NoticePage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /system/notice/list').query;
  const labels = ['公告标题', '公告类型', '状态', '内容'];
  const blank = { 公告标题: '', 公告类型: '', 状态: '正常', 内容: '' };

  it('列出通知公告', async () => {
    const screen = await open(NoticePage);

    expect(screen.rows().map((row) => row.values())).toEqual([
      { 公告标题: '放假通知', 公告类型: '通知', 状态: '正常', 创建者: 'admin', 创建时间: '2027-01-01 08:30:00' },
      { 公告标题: '系统升级', 公告类型: '公告', 状态: '关闭', 创建者: 'tom', 创建时间: '2027-01-01 08:30:00' }
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
  });

  itShowsOnlyPermitted(NoticePage, 'system:notice:list', {
    'system:notice:add': { toolbar: ['新增'], calls: ['POST /system/notice'] },
    'system:notice:edit': { toolbar: ['修改'], row: ['修改'], calls: ['PUT /system/notice'] },
    'system:notice:remove': { toolbar: ['删除'], row: ['删除'], calls: ['DELETE /system/notice/1'] }
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复', async () => {
      const screen = await openPage();
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10' });

      await screen.fill({ 公告标题: '升级', 操作人员: 'tom', 类型: '公告' });
      await screen.click('搜索');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', noticeTitle: '升级', createByName: 'tom', noticeType: '2' });

      await screen.goToPage(2);
      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.values('公告标题', '操作人员', '类型')).toEqual({ 公告标题: '', 操作人员: '', 类型: '' });
    });

    it.each(['公告标题', '操作人员'])('在“%s”中按回车开始查询', async (label) => {
      const screen = await openPage();
      await screen.fill({ [label]: 'x' });
      // 输入时不查询
      expect(backend.calls()).toEqual([]);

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
      expect(backend.calls('GET /system/notice/list')).toHaveLength(2);
    });

    it('没有数据时显示共 0 条，查询失败后可以继续操作', async () => {
      backend.on('GET /system/notice/list', page([]));
      const screen = await open(NoticePage);
      expect(screen.text()).toContain('共 0 条');

      await expectListRecovers(screen, 'GET /system/notice/list');
    });

    it('选择的条件可以清空', async () => {
      await expectFiltersClear(await openPage(), 'GET /system/notice/list', { 类型: ['公告', 'noticeType'] });
    });

    it('翻页后不再保留原来的选择', async () => {
      await expectSelectionCleared(await openPage(), '删除');
    });

    it.each<[string, (screen: Screen) => Promise<unknown>]>([
      ['点击搜索', (screen) => screen.click('搜索')],
      ['在“公告标题”中按回车', (screen) => screen.field('公告标题').enter()],
      ['在“操作人员”中按回车', (screen) => screen.field('操作人员').enter()]
    ])('刷新停在当前页，%s后回到第一页', async (_way, search) => {
      await expectPageKept(await openPage(), 'GET /system/notice/list', search);
    });
  });

  describe('新增', () => {
    const openForm = async () => {
      const screen = await openPage();
      await screen.click('新增');
      return { screen, form: screen.dialog() };
    };

    it('填写标题、类型、状态和正文后保存并刷新列表', async () => {
      backend.on('POST /system/notice');
      const { screen, form } = await openForm();
      expect(form.title).toBe('新增公告');
      expect(form.values(...labels)).toEqual(blank);

      await form.fill({ 公告标题: '年会', 公告类型: '公告', 状态: '关闭', 内容: '<p>周五<strong>下午</strong></p>' });
      await form.click('确定');

      expect(backend.last('POST /system/notice').body).toEqual({
        noticeTitle: '年会',
        noticeType: '2',
        status: '1',
        noticeContent: '<p>周五<strong>下午</strong></p>'
      });
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/notice/list')).toHaveLength(1);
    });

    it('插入图片只通过编辑器的工具栏，不显示浏览器自带的文件控件', async () => {
      await openForm();

      expect(getComputedStyle(document.querySelector('.rich-editor input')!).display).toBe('none');
    });

    it('必填项为空或标题过长时提示，不提交', async () => {
      const { form } = await openForm();
      await form.click('确定');
      expect(await form.errors()).toEqual({ 公告标题: '公告标题不能为空', 公告类型: '公告类型不能为空' });
      expect(backend.calls()).toEqual([]);

      await form.fill({ 公告类型: '通知' });
      await expectLimits(form, { 公告标题: [50, '公告标题长度不能超过50个字符'] });
    });

    it('后端拒绝时保留已填写的内容', async () => {
      backend.on('POST /system/notice', fail('公告标题不能包含脚本字符'));
      const { form } = await openForm();
      await form.fill({ 公告标题: '<b>年会</b>', 公告类型: '公告', 内容: '<p>周五</p>' });

      await form.click('确定');

      expect(messages()).toEqual(['公告标题不能包含脚本字符']);
      expect(form.values('公告标题', '公告类型', '内容')).toEqual({ 公告标题: '<b>年会</b>', 公告类型: '公告', 内容: '周五' });
    });

    it.each(['取消', '关闭'])('%s修改后再新增，新增表单是空白的', async (way) => {
      backend.on('GET /system/notice/:id', ok(upgrade));
      const screen = await openPage();
      await screen.row('系统升级').click('修改');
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
    beforeEach(() => backend.on('GET /system/notice/:id', (request) => ok(request.params.id === '1' ? holiday : upgrade)).on('PUT /system/notice'));

    it('显示原有内容，保存修改后的内容', async () => {
      const screen = await openPage();
      await screen.row('放假通知').click('修改');
      const form = screen.dialog();
      expect(form.title).toBe('修改公告');
      expect(form.values(...labels)).toEqual({ 公告标题: '放假通知', 公告类型: '通知', 状态: '正常', 内容: '元旦放假一天' });

      await form.fill({ 公告标题: '元旦放假' });
      await form.click('确定');

      expect(backend.last('PUT /system/notice').body).toEqual({
        noticeId: 1,
        noticeTitle: '元旦放假',
        noticeType: '1',
        noticeContent: '<p>元旦放假一天</p>',
        status: '0'
      });
      expect(messages()).toEqual(['操作成功']);
    });

    it('只有选中一行时才能用工具栏修改', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('系统升级').select();
      await screen.row('放假通知').select();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('放假通知').select();

      await screen.click('修改');

      expect(screen.dialog().field('公告标题').value()).toBe('系统升级');
    });
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /system/notice/:ids'));

    it('确认后删除并刷新列表，取消时不删除', async () => {
      const screen = await openPage();
      await screen.row('系统升级').click('删除');
      expect(confirmation()).toBe('是否确认删除公告编号为 "2" 的数据项？');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      await screen.row('系统升级').click('删除');
      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /system/notice/2', 'GET /system/notice/list']);
      expect(messages()).toEqual(['删除成功']);
    });

    it('删除选中的多条', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('删除')).toBe(true);
      for (const row of screen.rows()) await row.select();

      await screen.click('删除');
      await confirm();

      expect(backend.last('DELETE /system/notice/:ids').params.ids).toBe('1,2');
    });
  });
});
