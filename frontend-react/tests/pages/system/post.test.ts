import PostPage from '@/pages/system/post';
import { open } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import { downloads } from '../../support/browser';
import {
  expectErrorsCleared,
  expectFiltersClear,
  expectLimits,
  expectListRecovers,
  expectPageKept,
  expectSavesOnce,
  expectSelectionCleared,
  itShowsOnlyPermitted
} from '../../support/form';
import { confirm, confirmation, dismiss, messages, type Screen } from '../../support/screen';

const ceo = {
  postId: 1,
  deptId: 100,
  deptName: '总部',
  postCode: 'ceo',
  postCategory: 'A类',
  postName: '董事长',
  postSort: 1,
  status: '0',
  remark: '负责人',
  createTime: '2027-01-01 08:30:00'
};
const clerk = {
  ...ceo,
  postId: 4,
  deptId: 103,
  deptName: '研发部',
  postCode: 'user',
  postCategory: '',
  postName: '普通员工',
  postSort: 4,
  status: '1'
};
const departments = [
  {
    id: 100,
    label: '总部',
    children: [
      { id: 103, label: '研发部', children: [{ id: 105, label: '前端组' }] },
      { id: 104, label: '市场部' }
    ]
  }
];

describe('岗位管理', () => {
  beforeEach(() => {
    backend.on('GET /system/post/list', page([ceo, clerk], 25)).on('GET /system/post/deptTree', ok(departments));
  });

  const openPage = async () => {
    const screen = await open(PostPage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /system/post/list').query;

  it('列出岗位', async () => {
    const screen = await open(PostPage);

    expect(screen.rows().map((row) => row.values())).toEqual([
      { 岗位编码: 'ceo', 类别编码: 'A类', 岗位名称: '董事长', 部门: '总部', 排序: '1', 状态: '正常', 创建时间: '2027-01-01 08:30:00' },
      { 岗位编码: 'user', 类别编码: '', 岗位名称: '普通员工', 部门: '研发部', 排序: '4', 状态: '停用', 创建时间: '2027-01-01 08:30:00' }
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
  });

  itShowsOnlyPermitted(PostPage, 'system:post:list', {
    'system:post:add': { toolbar: ['新增'], calls: ['POST /system/post'] },
    'system:post:edit': { toolbar: ['修改'], row: ['修改'], calls: ['PUT /system/post'] },
    'system:post:remove': { toolbar: ['删除'], row: ['删除'], calls: ['DELETE /system/post/1'] },
    'system:post:export': { toolbar: ['导出'], calls: ['POST /system/post/export'] }
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复', async () => {
      const screen = await openPage();
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10' });

      await screen.fill({ 岗位编码: 'ceo', 类别编码: 'A类', 岗位名称: '董事', 部门: '研发部', 状态: '停用' });
      await screen.click('搜索');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', postCode: 'ceo', postCategory: 'A类', postName: '董事', deptId: '103', status: '1' });

      await screen.goToPage(2);
      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.values('岗位编码', '部门', '状态')).toEqual({ 岗位编码: '', 部门: '', 状态: '' });
    });

    it.each(['岗位编码', '类别编码', '岗位名称'])('在“%s”中按回车开始查询', async (label) => {
      const screen = await openPage();
      await screen.fill({ [label]: 'x' });
      // 输入时不查询
      expect(backend.calls()).toEqual([]);

      await screen.field(label).enter();

      expect(Object.values(query())).toContain('x');
    });

    it('点击左侧部门查询该部门及下级的岗位，与条件中的部门互斥', async () => {
      const screen = await openPage();

      await screen.pickNode('总部');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', belongDeptId: '100' });

      await screen.fill({ 部门: '研发部' });
      await screen.click('搜索');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', deptId: '103' });

      await screen.goToPage(2);
      await screen.pickNode('市场部');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', belongDeptId: '104' });
      expect(screen.field('部门').value()).toBe('');

      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.find('.ant-tree-node-selected')).toBeUndefined();
    });

    it('再次点击已选的部门时取消筛选', async () => {
      const screen = await openPage();
      await screen.pickNode('研发部');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', belongDeptId: '103' });

      await screen.pickNode('研发部');

      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.find('.ant-tree-node-selected')).toBeUndefined();
    });

    it('按名称筛选左侧部门', async () => {
      const screen = await openPage();

      await screen.input('请输入部门名称', ' 前端 ');
      expect(screen.nodes()).toEqual(['总部', '研发部', '前端组']);

      await screen.toggleNode('研发部');
      expect(screen.nodes()).toEqual(['总部', '研发部']);

      await screen.input('请输入部门名称', '');
      expect(screen.nodes()).toEqual(['总部', '研发部', '前端组', '市场部']);

      await screen.toggleNode('总部');
      expect(screen.nodes()).toEqual(['总部']);
    });

    it.each<[string, (screen: Screen) => Promise<unknown>]>([
      ['点击搜索', (screen) => screen.click('搜索')],
      ['在岗位编码中按回车', (screen) => screen.field('岗位编码').enter()],
      ['在类别编码中按回车', (screen) => screen.field('类别编码').enter()],
      ['在岗位名称中按回车', (screen) => screen.field('岗位名称').enter()],
      ['点击部门', (screen) => screen.pickNode('总部')]
    ])('刷新停在当前页，%s后回到第一页', async (_way, search) => {
      await expectPageKept(await openPage(), 'GET /system/post/list', search);
    });

    it('修改每页条数', async () => {
      const screen = await openPage();

      await screen.pageSize(20);

      expect(query()).toEqual({ pageNum: '1', pageSize: '20' });
    });

    it('可以隐藏查询条件，刷新保持当前条件', async () => {
      const screen = await openPage();
      await screen.fill({ 岗位编码: 'ceo' });

      await screen.click('隐藏搜索');
      expect(screen.has('搜索')).toBe(false);
      await screen.click('刷新');

      expect(query()).toMatchObject({ postCode: 'ceo' });
    });

    it('没有数据时显示共 0 条，查询失败后可以继续操作', async () => {
      backend.on('GET /system/post/list', page([]));
      const screen = await open(PostPage);
      expect(screen.text()).toContain('共 0 条');

      await expectListRecovers(screen, 'GET /system/post/list');
    });

    it('选择的条件可以清空', async () => {
      await expectFiltersClear(await openPage(), 'GET /system/post/list', { 部门: ['研发部', 'deptId'], 状态: ['停用', 'status'] });
    });

    it('翻页后不再保留原来的选择', async () => {
      await expectSelectionCleared(await openPage(), '删除');
    });
  });

  describe('新增', () => {
    const openForm = async () => {
      const screen = await openPage();
      await screen.click('新增');
      return { screen, form: screen.dialog() };
    };

    it('填写后保存并刷新列表', async () => {
      backend.on('POST /system/post');
      const { screen, form } = await openForm();
      expect(form.title).toBe('新增岗位');
      expect(form.values('岗位顺序', '岗位状态')).toEqual({ 岗位顺序: '0', 岗位状态: '正常' });

      await form.fill({ 岗位名称: '测试', 部门: '研发部', 岗位编码: 'qa', 类别编码: 'B类', 岗位顺序: 9, 岗位状态: '停用', 备注: '说明' });
      await form.click('确定');

      expect(backend.last('POST /system/post').body).toEqual({
        deptId: 103,
        postCode: 'qa',
        postName: '测试',
        postCategory: 'B类',
        postSort: 9,
        status: '1',
        remark: '说明'
      });
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/post/list')).toHaveLength(1);
    });

    it('必填项为空时提示，不提交', async () => {
      const { form } = await openForm();
      await form.field('岗位顺序').fill('');

      await form.click('确定');

      expect(await form.errors()).toEqual({
        岗位名称: '岗位名称不能为空',
        部门: '部门不能为空',
        岗位编码: '岗位编码不能为空',
        岗位顺序: '岗位顺序不能为空'
      });
      expect(backend.calls()).toEqual([]);
    });

    it('超过长度时提示', async () => {
      const { form } = await openForm();

      await expectLimits(form, {
        岗位名称: [50, '岗位名称长度不能超过50个字符'],
        岗位编码: [64, '岗位编码长度不能超过64个字符'],
        类别编码: [100, '类别编码长度不能超过100个字符'],
        备注: [500, '备注长度不能超过500个字符']
      });
    });

    it('后端拒绝时保留已填写的内容', async () => {
      backend.on('POST /system/post', fail("新增岗位'测试'失败，岗位名称已存在"));
      const { form } = await openForm();
      await form.fill({ 岗位名称: '测试', 部门: '研发部', 岗位编码: 'qa' });

      await form.click('确定');

      expect(messages()).toEqual(["新增岗位'测试'失败，岗位名称已存在"]);
      expect(form.values('岗位名称', '部门')).toEqual({ 岗位名称: '测试', 部门: '研发部' });
      expect(backend.calls('GET /system/post/list')).toHaveLength(0);
    });

    it('保存期间不能重复提交，网络中断后可以再次保存', async () => {
      const { form } = await openForm();
      await form.fill({ 岗位名称: '测试', 部门: '研发部', 岗位编码: 'qa' });

      await expectSavesOnce(form, 'POST /system/post');
    });

    it('取消后不保存，再次打开是空白表单', async () => {
      const { screen, form } = await openForm();
      await form.fill({ 岗位名称: '测试', 备注: '说明' });

      await form.click('取消');
      expect(screen.hasDialog()).toBe(false);
      await screen.click('新增');

      expect(screen.dialog().values('岗位名称', '备注')).toEqual({ 岗位名称: '', 备注: '' });
      expect(backend.calls()).toEqual([]);
    });

    it('再次打开表单时不显示上次的校验提示', async () => {
      await expectErrorsCleared(await openPage());
    });
  });

  describe('修改', () => {
    beforeEach(() => backend.on('GET /system/post/:id', (request) => ok(request.params.id === '1' ? ceo : clerk)).on('PUT /system/post'));

    it('显示原有内容，保存修改后的内容', async () => {
      const screen = await openPage();
      await screen.row('董事长').click('修改');
      const form = screen.dialog();
      expect(form.title).toBe('修改岗位');
      expect(form.values('岗位名称', '部门', '岗位编码', '类别编码', '岗位顺序', '岗位状态', '备注')).toEqual({
        岗位名称: '董事长',
        部门: '总部',
        岗位编码: 'ceo',
        类别编码: 'A类',
        岗位顺序: '1',
        岗位状态: '正常',
        备注: '负责人'
      });

      await form.fill({ 岗位名称: '总经理' });
      await form.click('确定');

      const { createTime: _createTime, deptName: _deptName, ...rest } = ceo;
      expect(backend.last('PUT /system/post').body).toEqual({ ...rest, postName: '总经理' });
      expect(messages()).toEqual(['操作成功']);
    });

    it.each(['取消', '关闭'])('%s修改后再新增，新增表单是空白的', async (way) => {
      const screen = await openPage();
      await screen.row('董事长').click('修改');
      await (way === '取消' ? screen.dialog().click('取消') : screen.dialog().close());

      await screen.click('新增');

      expect(screen.dialog().values('岗位名称', '部门', '岗位编码', '类别编码', '岗位顺序', '备注')).toEqual({
        岗位名称: '',
        部门: '',
        岗位编码: '',
        类别编码: '',
        岗位顺序: '0',
        备注: ''
      });
    });

    it('只有选中一行时才能用工具栏修改', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('普通员工').select();
      await screen.row('董事长').select();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('董事长').select();

      await screen.click('修改');

      expect(screen.dialog().field('岗位名称').value()).toBe('普通员工');
    });
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /system/post/:ids'));

    it('确认后删除一个岗位并刷新列表', async () => {
      const screen = await openPage();
      await screen.row('普通员工').click('删除');
      expect(confirmation()).toBe('是否确认删除岗位编号为 "4" 的数据项？');
      expect(backend.calls()).toEqual([]);

      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /system/post/4', 'GET /system/post/list']);
      expect(messages()).toEqual(['删除成功']);
    });

    it('取消确认时不删除', async () => {
      const screen = await openPage();
      await screen.row('普通员工').click('删除');

      await dismiss();

      expect(backend.calls()).toEqual([]);
    });

    it('删除选中的多个岗位', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('删除')).toBe(true);
      for (const row of screen.rows()) await row.select();

      await screen.click('删除');
      await confirm();

      expect(backend.last('DELETE /system/post/:ids').path).toBe('/system/post/1,4');
    });

    it('后端拒绝时显示原因', async () => {
      backend.on('DELETE /system/post/:ids', fail('董事长已分配，不能删除!'));
      const screen = await openPage();

      await screen.row('董事长').click('删除');
      await confirm();

      expect(messages()).toEqual(['董事长已分配，不能删除!']);
    });
  });

  it('按当前条件导出', async () => {
    backend.on('POST /system/post/export', () => new Blob(['岗位']));
    const screen = await openPage();
    await screen.fill({ 岗位编码: 'ceo' });

    await screen.click('导出');

    expect(backend.last('POST /system/post/export').body).toMatchObject({ postCode: 'ceo' });
    expect(downloads).toEqual([{ name: expect.stringMatching(/^post_\d+\.xlsx$/), blob: expect.any(Blob) }]);
  });
});
