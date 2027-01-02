import DeptPage from '@/pages/system/dept';
import { open } from '../../support/app';
import { backend, fail, ok } from '../../support/backend';
import { expectErrorsCleared, expectFiltersClear, expectLimits, expectListRecovers, expectSavesOnce, itShowsOnlyPermitted } from '../../support/form';
import { confirm, confirmation, dismiss, messages } from '../../support/screen';

const head = {
  deptId: 100,
  parentId: 0,
  deptName: '总部',
  deptCategory: 'HQ',
  orderNum: 0,
  leader: 1,
  phone: '13800138000',
  email: 'hq@example.com',
  status: '0',
  createTime: '2027-01-01 08:00:00'
};
const develop = { ...head, deptId: 103, parentId: 100, parentName: '总部', deptName: '研发部', deptCategory: 'RD', orderNum: 1, leader: 7 };
const market = {
  ...head,
  deptId: 104,
  parentId: 100,
  parentName: '总部',
  deptName: '市场部',
  deptCategory: '',
  orderNum: 2,
  leader: null,
  status: '1'
};
const team = { ...develop, deptId: 105, parentId: 103, parentName: '研发部', deptName: '前端组', orderNum: 1 };

describe('部门管理', () => {
  beforeEach(() => {
    backend
      .on('GET /system/dept/list', ok([head, develop, market, team]))
      .on('GET /system/dept/list/exclude/:id', ok([head, market]))
      .on('GET /system/dept/:id', (request) => ok([head, develop, market, team].find((dept) => dept.deptId === Number(request.params.id))))
      .on(
        'GET /system/user/list/dept/:id',
        ok([
          { userId: 7, userName: 'tom' },
          { userId: 8, userName: 'amy' }
        ])
      );
  });

  const openPage = async () => {
    const screen = await open(DeptPage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /system/dept/list').query;
  const names = (screen: Awaited<ReturnType<typeof openPage>>) => screen.rows().map((row) => row.cell('部门名称'));

  it('按上下级列出部门，默认全部展开', async () => {
    const screen = await open(DeptPage);

    expect(names(screen)).toEqual(['总部', '研发部', '前端组', '市场部']);
    expect(screen.row('研发部').values()).toEqual({ 部门名称: '研发部', 类别编码: 'RD', 排序: '1', 状态: '正常', 创建时间: '2027-01-01 08:00:00' });
    expect(screen.row('市场部').cell('状态')).toBe('停用');
  });

  it('折叠和展开全部部门', async () => {
    const screen = await openPage();

    await screen.click('展开/折叠');
    expect(names(screen)).toEqual(['总部']);
    // 刷新后保持折叠
    await screen.click('刷新');
    expect(names(screen)).toEqual(['总部']);
    await screen.row('总部').expand();
    expect(names(screen)).toEqual(['总部', '研发部', '市场部']);

    await screen.click('展开/折叠');
    expect(names(screen)).toEqual(['总部', '研发部', '前端组', '市场部']);
  });

  itShowsOnlyPermitted(
    DeptPage,
    'system:dept:list',
    {
      'system:dept:add': { toolbar: ['新增'], row: ['新增'], calls: ['POST /system/dept'] },
      'system:dept:edit': { row: ['修改'], calls: ['PUT /system/dept'] },
      'system:dept:remove': { row: ['删除'], calls: ['DELETE /system/dept/1'] }
    },
    { always: ['展开/折叠'] }
  );

  it('按条件查询；上级不在结果中的部门仍然显示；重置后恢复', async () => {
    const screen = await openPage();
    backend.on('GET /system/dept/list', ok([team]));
    await screen.fill({ 部门名称: '前端', 类别编码: 'RD', 状态: '正常' });
    await screen.click('搜索');
    expect(query()).toMatchObject({ deptName: '前端', deptCategory: 'RD', status: '0' });
    expect(names(screen)).toEqual(['前端组']);

    await screen.click('重置');

    expect(query()).not.toHaveProperty('deptName');
    expect(query()).not.toHaveProperty('status');
    expect(screen.values('部门名称', '类别编码', '状态')).toEqual({ 部门名称: '', 类别编码: '', 状态: '' });
  });

  it.each(['部门名称', '类别编码'])('在“%s”中按回车开始查询', async (label) => {
    const screen = await openPage();
    await screen.fill({ [label]: 'x' });
    // 输入时不查询
    expect(backend.calls()).toEqual([]);

    await screen.field(label).enter();

    expect(Object.values(query())).toContain('x');
  });

  it('选择的条件可以清空', async () => {
    await expectFiltersClear(await openPage(), 'GET /system/dept/list', { 状态: ['停用', 'status'] });
  });

  it('查询失败后可以继续操作；可以隐藏查询条件', async () => {
    const screen = await openPage();
    await expectListRecovers(screen, 'GET /system/dept/list');

    await screen.click('隐藏搜索');
    expect(screen.has('搜索')).toBe(false);
  });

  describe('新增', () => {
    beforeEach(() => backend.on('POST /system/dept'));

    it('填写后保存并刷新列表', async () => {
      const screen = await openPage();
      await screen.click('新增');
      const form = screen.dialog();
      expect(form.title).toBe('新增部门');
      expect(form.values('上级部门', '显示排序', '部门状态')).toEqual({ 上级部门: '', 显示排序: '0', 部门状态: '正常' });
      expect(await form.field('上级部门').options()).toEqual(['总部', '研发部', '前端组', '市场部']);

      await form.fill({
        上级部门: '研发部',
        部门名称: '测试组',
        类别编码: 'QA',
        显示排序: 3,
        联系电话: '13900139000',
        邮箱: 'qa@example.com',
        部门状态: '停用'
      });
      // 新部门还没有用户，负责人从上级部门中选择
      expect(backend.last('GET /system/user/list/dept/:id').path).toBe('/system/user/list/dept/103');
      await form.fill({ 负责人: 'amy' });
      backend.forget();
      await form.click('确定');

      expect(backend.last('POST /system/dept').body).toEqual({
        parentId: 103,
        deptName: '测试组',
        deptCategory: 'QA',
        orderNum: 3,
        leader: 8,
        phone: '13900139000',
        email: 'qa@example.com',
        status: '1'
      });
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/dept/list')).toHaveLength(1);
    });

    it('在某个部门上新增时，上级默认为该部门', async () => {
      const screen = await openPage();

      await screen.row('市场部').click('新增');

      expect(screen.dialog().field('上级部门').value()).toBe('市场部');
    });

    it('必填项为空或格式错误时提示，不提交', async () => {
      const screen = await openPage();
      await screen.click('新增');
      const form = screen.dialog();
      await form.fill({ 显示排序: '', 联系电话: '12345678901', 邮箱: 'a@' });
      backend.forget();

      await form.click('确定');

      expect(await form.errors()).toEqual({
        上级部门: '上级部门不能为空',
        部门名称: '部门名称不能为空',
        显示排序: '显示排序不能为空',
        联系电话: '请输入正确的手机号码',
        邮箱: '请输入正确的邮箱地址'
      });
      expect(backend.calls()).toEqual([]);
    });

    it('超过长度时提示或不能继续输入', async () => {
      const screen = await openPage();
      await screen.click('新增');
      const form = screen.dialog();

      await expectLimits(form, { 部门名称: [30, '部门名称长度不能超过30个字符'], 类别编码: [100, '类别编码长度不能超过100个字符'] });

      expect([form.field('联系电话').limit, form.field('邮箱').limit]).toEqual([11, 50]);
    });

    it('后端拒绝时保留已填写的内容', async () => {
      backend.on('POST /system/dept', fail("新增部门'测试组'失败，部门名称已存在"));
      const screen = await openPage();
      await screen.row('研发部').click('新增');
      const form = screen.dialog();
      await form.fill({ 部门名称: '测试组' });

      await form.click('确定');

      expect(messages()).toEqual(["新增部门'测试组'失败，部门名称已存在"]);
      expect(form.field('部门名称').value()).toBe('测试组');
    });

    it('保存期间不能重复提交，网络中断后可以再次保存', async () => {
      const screen = await openPage();
      await screen.row('研发部').click('新增');
      await screen.dialog().fill({ 部门名称: '测试组' });

      await expectSavesOnce(screen.dialog(), 'POST /system/dept');
    });

    it('再次打开表单时不显示上次的校验提示', async () => {
      await expectErrorsCleared(await openPage());
    });
  });

  describe('修改', () => {
    beforeEach(() => backend.on('PUT /system/dept'));

    it('显示原有内容；上级不能选择本部门及其下级，负责人从本部门用户中选择', async () => {
      const screen = await openPage();
      await screen.row('研发部').click('修改');
      const form = screen.dialog();
      expect(form.title).toBe('修改部门');
      expect(form.values('上级部门', '部门名称', '类别编码', '显示排序', '负责人', '联系电话', '邮箱', '部门状态')).toEqual({
        上级部门: '总部',
        部门名称: '研发部',
        类别编码: 'RD',
        显示排序: '1',
        负责人: 'tom',
        联系电话: '13800138000',
        邮箱: 'hq@example.com',
        部门状态: '正常'
      });
      expect(await form.field('上级部门').options()).toEqual(['总部', '市场部']);
      expect(backend.calls().map((call) => call.path)).toEqual(['/system/dept/103', '/system/dept/list/exclude/103', '/system/user/list/dept/103']);

      backend.forget();
      await form.fill({ 上级部门: '市场部', 负责人: 'amy' });
      // 负责人仍从本部门中选择
      expect(backend.calls()).toEqual([]);
      await form.click('确定');

      const { createTime: _createTime, parentName: _parentName, ...rest } = develop;
      expect(backend.last('PUT /system/dept').body).toEqual({ ...rest, parentId: 104, leader: 8 });
      expect(messages()).toEqual(['操作成功']);
    });

    it('当前上级不在可管理的范围内时，仍显示它的名称', async () => {
      backend.on('GET /system/dept/list/exclude/:id', ok([head, market].slice(1)));
      const screen = await openPage();

      await screen.row('研发部').click('修改');

      expect(screen.dialog().field('上级部门').value()).toBe('总部');
    });

    it('清空上级部门后提示必须选择，不提交', async () => {
      const screen = await openPage();
      await screen.row('研发部').click('修改');
      const form = screen.dialog();
      backend.forget();

      await form.field('上级部门').clear();
      await form.click('确定');

      expect(await form.errors()).toEqual({ 上级部门: '上级部门不能为空' });
      expect(backend.calls()).toEqual([]);
    });

    it('最上级的部门没有上级部门一项', async () => {
      const screen = await openPage();

      await screen.row('总部').click('修改');

      expect(screen.dialog().hasField('上级部门')).toBe(false);
      await screen.dialog().click('确定');
      expect(backend.last('PUT /system/dept').body).toMatchObject({ deptId: 100, parentId: 0 });
    });

    it.each(['取消', '关闭'])('%s修改后再新增，新增表单是空白的，也不能选择其他部门的用户', async (way) => {
      const screen = await openPage();
      await screen.row('研发部').click('修改');
      await (way === '取消' ? screen.dialog().click('取消') : screen.dialog().close());
      expect(screen.hasDialog()).toBe(false);

      await screen.click('新增');

      const form = screen.dialog();
      expect(form.values('上级部门', '部门名称', '类别编码', '负责人', '联系电话', '邮箱')).toEqual({
        上级部门: '',
        部门名称: '',
        类别编码: '',
        负责人: '',
        联系电话: '',
        邮箱: ''
      });
      expect(await form.field('负责人').options()).toEqual([]);
      expect(backend.calls('PUT /system/dept')).toHaveLength(0);
    });
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /system/dept/:id'));

    it('确认后删除并刷新列表', async () => {
      const screen = await openPage();
      await screen.row('市场部').click('删除');
      expect(confirmation()).toBe('是否确认删除名称为 "市场部" 的数据项？');
      expect(backend.calls()).toEqual([]);

      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /system/dept/104', 'GET /system/dept/list']);
      expect(messages()).toEqual(['删除成功']);
    });

    it('取消确认时不删除，后端拒绝时显示原因', async () => {
      const screen = await openPage();
      await screen.row('市场部').click('删除');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      backend.on('DELETE /system/dept/:id', fail('存在下级部门,不允许删除', 601));
      await screen.row('研发部').click('删除');
      await confirm();

      expect(messages()).toEqual(['存在下级部门,不允许删除']);
    });
  });
});
