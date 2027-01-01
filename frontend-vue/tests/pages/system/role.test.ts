import RolePage from '@/views/system/role/index.vue';
import { currentPath, open } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import { downloads } from '../../support/browser';
import { actions, expectErrorsCleared, expectLimits, expectListRecovers } from '../../support/form';
import { confirm, confirmation, dismiss, messages } from '../../support/screen';

const superAdmin = {
  roleId: 1,
  roleName: '超级管理员',
  roleKey: 'superadmin',
  roleSort: 1,
  dataScope: '1',
  menuCheckStrictly: true,
  deptCheckStrictly: true,
  status: '0',
  remark: '',
  createTime: '2027-01-01 08:00:00'
};
const auditor = { ...superAdmin, roleId: 3, roleName: '审计员', roleKey: 'audit', roleSort: 3, dataScope: '2', remark: '只读' };
const guest = { ...superAdmin, roleId: 5, roleName: '访客', roleKey: 'guest', roleSort: 5, status: '1' };
const menus = [
  {
    id: 1,
    label: '系统管理',
    children: [
      { id: 100, label: '用户管理' },
      { id: 101, label: '角色管理' }
    ]
  },
  { id: 2, label: '系统监控' }
];
const departments = [
  {
    id: 100,
    label: '总部',
    children: [
      { id: 103, label: '研发部' },
      { id: 104, label: '市场部' }
    ]
  }
];

describe('角色管理', () => {
  beforeEach(() => {
    backend
      .on('GET /system/role/list', page([superAdmin, auditor, guest], 25))
      .on('GET /system/menu/treeselect', ok(menus))
      .on('GET /system/menu/roleMenuTreeselect/:id', ok({ menus, checkedKeys: [100] }))
      .on('GET /system/role/deptTree/:id', ok({ depts: departments, checkedKeys: [103] }))
      .on('GET /system/role/:id', (request) => ok([superAdmin, auditor, guest].find((role) => role.roleId === Number(request.params.id))));
  });

  const openPage = async () => {
    const screen = await open(RolePage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /system/role/list').query;
  /** 当前勾选的树节点；只勾选了部分下级的上级单独标出。 */
  const checked = () =>
    [...document.querySelectorAll('.el-dialog .el-tree-node__content')]
      .filter((node) => node.querySelector('.is-checked, .is-indeterminate') && !node.closest('[style*="display: none"]'))
      .map((node) => node.textContent + (node.querySelector('.is-indeterminate') ? '（部分）' : ''));
  const checkNode = async (label: string) => {
    const node = [...document.querySelectorAll('.el-dialog .el-tree-node__content')].find((element) => element.textContent === label)!;
    node.querySelector<HTMLInputElement>('input')!.click();
    await new Promise((resolve) => setTimeout(resolve));
  };

  it('列出角色', async () => {
    const screen = await open(RolePage);

    expect(screen.rows().map((row) => [row.values(), row.isOn('状态')])).toEqual([
      [{ 角色名称: '超级管理员', 权限字符: 'superadmin', 显示顺序: '1', 状态: '', 创建时间: '2027-01-01 08:00:00' }, true],
      [{ 角色名称: '审计员', 权限字符: 'audit', 显示顺序: '3', 状态: '', 创建时间: '2027-01-01 08:00:00' }, true],
      [{ 角色名称: '访客', 权限字符: 'guest', 显示顺序: '5', 状态: '', 创建时间: '2027-01-01 08:00:00' }, false]
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
  });

  it('超级管理员这一行没有任何操作', async () => {
    const screen = await open(RolePage);

    expect(screen.row('超级管理员').buttons()).toEqual([]);
    expect(screen.row('审计员').buttons()).toEqual(['修改', '删除', '数据权限', '分配用户']);
  });

  it.each([
    ['add', ['新增'], []],
    ['edit', ['修改'], ['修改', '数据权限', '分配用户']],
    ['remove', ['删除'], ['删除']],
    ['export', ['导出'], []],
    ['list', [], []]
  ])('只有 %s 权限时只显示对应操作', async (permission, toolbar, row) => {
    backend.on('GET /system/role/list', page([auditor]));

    const screen = await open(RolePage, { permissions: ['system:role:list', `system:role:${permission}`], roles: ['common'] });

    expect(actions(screen)).toEqual({ toolbar, row });
    expect(screen.rows()[0].field('状态').disabled).toBe(permission !== 'edit');
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复', async () => {
      const screen = await openPage();
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10' });

      await screen.fill({ 角色名称: '审计', 权限字符: 'audit', 状态: '停用', 创建时间: ['2027-01-01', '2027-01-31'] });
      await screen.click('搜索');
      expect(query()).toEqual({
        pageNum: '1',
        pageSize: '10',
        roleName: '审计',
        roleKey: 'audit',
        status: '1',
        'params[beginTime]': '2027-01-01 00:00:00',
        'params[endTime]': '2027-01-31 23:59:59'
      });

      await screen.goToPage(2);
      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.values('角色名称', '状态', '创建时间')).toEqual({ 角色名称: '', 状态: '', 创建时间: ['', ''] });
    });

    it.each(['角色名称', '权限字符'])('在“%s”中按回车开始查询', async (label) => {
      const screen = await openPage();
      await screen.fill({ [label]: 'x' });

      await screen.field(label).enter();

      expect(Object.values(query())).toContain('x');
    });

    it('没有数据时不显示分页，查询失败后可以继续操作', async () => {
      backend.on('GET /system/role/list', page([]));
      const screen = await open(RolePage);
      expect(screen.find('.el-pagination')).toBeUndefined();

      await expectListRecovers(screen, 'GET /system/role/list');
    });

    it('修改每页条数', async () => {
      const screen = await openPage();

      await screen.pageSize(20);

      expect(query()).toEqual({ pageNum: '1', pageSize: '20' });
    });

    it('可以隐藏查询条件', async () => {
      const screen = await openPage();

      await screen.click('隐藏搜索');

      expect(screen.has('搜索')).toBe(false);
    });
  });

  describe('新增', () => {
    const openForm = async () => {
      const screen = await openPage();
      await screen.click('新增');
      return { screen, form: screen.dialog() };
    };

    it('填写并勾选菜单后保存，提交的菜单包括上级', async () => {
      backend.on('POST /system/role');
      const { screen, form } = await openForm();
      expect(form.title).toBe('添加角色');
      expect(form.values('角色顺序', '状态')).toEqual({ 角色顺序: '1', 状态: '正常' });
      expect(checked()).toEqual([]);

      await form.fill({ 角色名称: '测试', 权限字符: 'qa', 角色顺序: 9, 状态: '停用', 备注: '说明' });
      await form.check('展开/折叠');
      await checkNode('用户管理');
      expect(checked()).toEqual(['系统管理（部分）', '用户管理']);
      await form.click('确定');

      expect(backend.last('POST /system/role').body).toEqual({
        roleName: '测试',
        roleKey: 'qa',
        roleSort: 9,
        status: '1',
        remark: '说明',
        menuCheckStrictly: true,
        deptCheckStrictly: true,
        dataScope: '1',
        menuIds: [100, 1],
        deptIds: []
      });
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/role/list')).toHaveLength(1);
    });

    it('必填项为空时提示，不提交', async () => {
      const { form } = await openForm();
      await form.field('角色顺序').fill('');
      backend.forget();

      await form.click('确定');

      expect(await form.errors()).toEqual({ 角色名称: '角色名称不能为空', 权限字符: '权限字符不能为空', 角色顺序: '角色顺序不能为空' });
      expect(backend.calls()).toEqual([]);
    });

    it('超过长度时提示', async () => {
      const { form } = await openForm();

      await expectLimits(form, {
        角色名称: [30, '角色名称长度不能超过30个字符'],
        权限字符: [100, '权限字符长度不能超过100个字符'],
        备注: [500, '备注长度不能超过500个字符']
      });
    });

    it('后端拒绝时保留已填写的内容', async () => {
      backend.on('POST /system/role', fail("新增角色'测试'失败，角色名称已存在"));
      const { form } = await openForm();
      await form.fill({ 角色名称: '测试', 权限字符: 'qa' });

      await form.click('确定');

      expect(messages()).toEqual(["新增角色'测试'失败，角色名称已存在"]);
      expect(form.field('角色名称').value()).toBe('测试');
      expect(backend.calls('GET /system/role/list')).toHaveLength(0);
    });

    it('展开和折叠菜单树', async () => {
      const { form } = await openForm();
      expect(form.nodes()).toEqual(['系统管理', '系统监控']);

      await form.check('展开/折叠');
      expect(form.nodes()).toEqual(['系统管理', '用户管理', '角色管理', '系统监控']);

      await form.check('展开/折叠');
      expect(form.nodes()).toEqual(['系统管理', '系统监控']);
    });

    it.each([true, false])('全选包含全部层级的菜单，再点一次全部取消；父子联动为 %s', async (linked) => {
      backend.on('POST /system/role');
      const { form } = await openForm();
      await form.fill({ 角色名称: '测试', 权限字符: 'qa' });
      await form.check('展开/折叠');
      if (!linked) await form.check('父子联动');

      await form.check('全选/全不选');
      expect(checked()).toEqual(['系统管理', '用户管理', '角色管理', '系统监控']);
      await form.check('全选/全不选');
      expect(checked()).toEqual([]);

      await form.check('全选/全不选');
      await form.click('确定');
      const { menuIds, menuCheckStrictly } = backend.last('POST /system/role').body;
      expect([menuIds.sort(), menuCheckStrictly]).toEqual([[1, 100, 101, 2], linked]);
    });

    it('取消父子联动后，勾选上级不影响下级', async () => {
      const { form } = await openForm();
      await form.check('展开/折叠');
      await form.check('父子联动');

      await checkNode('系统管理');

      expect(checked()).toEqual(['系统管理']);
    });

    it('再次打开表单时不显示上次的校验提示', async () => {
      await expectErrorsCleared(await openPage());
    });
  });

  describe('修改', () => {
    beforeEach(() => backend.on('PUT /system/role'));

    it('显示原有内容和菜单，保存修改后的内容', async () => {
      const screen = await openPage();
      await screen.row('审计员').click('修改');
      const form = screen.dialog();
      expect(form.title).toBe('修改角色');
      expect(form.values('角色名称', '权限字符', '角色顺序', '状态', '备注')).toEqual({
        角色名称: '审计员',
        权限字符: 'audit',
        角色顺序: '3',
        状态: '正常',
        备注: '只读'
      });
      await form.check('展开/折叠');
      expect(checked()).toEqual(['系统管理（部分）', '用户管理']);

      await form.fill({ 角色名称: '审计主管' });
      await checkNode('角色管理');
      await form.click('确定');

      expect(backend.last('PUT /system/role').body).toMatchObject({ roleId: 3, roleName: '审计主管', dataScope: '2', menuIds: [1, 100, 101] });
      expect(messages()).toEqual(['操作成功']);
    });

    it('先修改再新增时，新增表单和菜单都是空白的', async () => {
      const screen = await openPage();
      await screen.row('审计员').click('修改');
      const form = screen.dialog();
      await form.check('展开/折叠');
      await form.close();
      expect(screen.hasDialog()).toBe(false);

      await screen.click('新增');

      expect(form.values('角色名称', '权限字符', '角色顺序', '备注')).toEqual({ 角色名称: '', 权限字符: '', 角色顺序: '1', 备注: '' });
      await form.check('展开/折叠');
      expect(checked()).toEqual([]);
      expect(form.nodes()).toContain('用户管理');
    });

    it('只有选中一行时才能用工具栏修改', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('访客').select();
      await screen.row('审计员').select();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('审计员').select();

      await screen.click('修改');

      expect(screen.dialog().values('角色名称', '状态')).toEqual({ 角色名称: '访客', 状态: '停用' });
    });
  });

  describe('启用和停用', () => {
    beforeEach(() => backend.on('PUT /system/role/changeStatus').guardedBy(['system:role:edit']));

    it.each([
      ['审计员', '停用', { roleId: 3, status: '1' }, false],
      ['访客', '启用', { roleId: 5, status: '0' }, true]
    ])('确认后%s变为%s', async (name, action, body, on) => {
      const screen = await openPage();

      await screen.row(name).toggle('状态');
      expect(confirmation()).toBe(`确认要"${action}""${name}"角色吗?`);
      expect(backend.calls()).toEqual([]);
      await confirm();

      expect(backend.last('PUT /system/role/changeStatus').body).toEqual(body);
      expect(messages()).toEqual([`${action}成功`]);
      expect(screen.row(name).isOn('状态')).toBe(on);
    });

    it('取消确认或后端拒绝时恢复原状态', async () => {
      const screen = await openPage();
      await screen.row('审计员').toggle('状态');
      await dismiss();
      expect(screen.row('审计员').isOn('状态')).toBe(true);
      expect(backend.calls()).toEqual([]);

      backend.on('PUT /system/role/changeStatus', fail('角色已分配，不能禁用!'));
      await screen.row('访客').toggle('状态');
      await confirm();
      expect(screen.row('访客').isOn('状态')).toBe(false);
      expect(messages()).toEqual(['角色已分配，不能禁用!']);
    });
  });

  describe('数据权限', () => {
    const openScope = async (name = '审计员') => {
      const screen = await openPage();
      await screen.row(name).click('数据权限');
      return { screen, form: screen.dialog() };
    };
    beforeEach(() => backend.on('PUT /system/role/dataScope'));

    it('显示当前范围和部门，保存重新选择的部门', async () => {
      const { screen, form } = await openScope();
      expect(form.title).toBe('分配数据权限');
      expect(form.values('角色名称', '权限字符', '权限范围')).toEqual({ 角色名称: '审计员', 权限字符: 'audit', 权限范围: '自定数据权限' });
      expect([form.field('角色名称').disabled, form.field('权限字符').disabled]).toEqual([true, true]);
      expect(checked()).toEqual(['总部（部分）', '研发部']);

      await checkNode('市场部');
      await form.click('确定');

      expect(backend.last('PUT /system/role/dataScope').body).toMatchObject({
        roleId: 3,
        dataScope: '2',
        deptIds: [100, 103, 104],
        deptCheckStrictly: true
      });
      expect(messages()).toEqual(['修改成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/role/list')).toHaveLength(1);
    });

    it('只有自定范围才选择部门，改为其他范围时清空', async () => {
      const { form } = await openScope();
      expect(await form.field('权限范围').options()).toEqual([
        '全部数据权限',
        '自定数据权限',
        '本部门数据权限',
        '本部门及以下数据权限',
        '仅本人数据权限',
        '部门及以下或本人数据权限'
      ]);

      await form.fill({ 权限范围: '仅本人数据权限' });
      expect(form.hasField('数据权限')).toBe(false);
      await form.click('确定');

      expect(backend.last('PUT /system/role/dataScope').body).toMatchObject({ dataScope: '5', deptIds: [] });
    });

    it('展开、全选和父子联动', async () => {
      const { form } = await openScope();
      expect(form.nodes()).toEqual(['总部', '研发部', '市场部']);
      await form.check('展开/折叠');
      expect(form.nodes()).toEqual(['总部']);
      await form.check('展开/折叠');

      await form.check('全选/全不选');
      expect(checked()).toEqual(['总部', '研发部', '市场部']);
      await form.check('全选/全不选');
      await form.check('父子联动');
      await checkNode('总部');
      expect(checked()).toEqual(['总部']);
      await form.click('确定');

      expect(backend.last('PUT /system/role/dataScope').body).toMatchObject({ deptIds: [100], deptCheckStrictly: false });
    });

    it('取消后不保存，也不影响新增', async () => {
      const { screen, form } = await openScope();
      await form.click('取消');
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('PUT /system/role/dataScope')).toHaveLength(0);

      await screen.click('新增');

      expect(screen.dialog().values('角色名称', '备注')).toEqual({ 角色名称: '', 备注: '' });
    });
  });

  it('新增时可以取消，数据权限可以直接关闭', async () => {
    const screen = await openPage();
    await screen.click('新增');
    await screen.dialog().click('取消');
    expect(screen.hasDialog()).toBe(false);

    await screen.row('审计员').click('数据权限');
    await screen.dialog().fill({ 权限范围: '全部数据权限' });
    await screen.dialog().fill({ 权限范围: '自定数据权限' });
    expect(checked()).toEqual([]);
    await screen.dialog().close();

    expect(screen.hasDialog()).toBe(false);
    expect(backend.calls().filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it('进入分配用户页面', async () => {
    const screen = await openPage();

    await screen.row('审计员').click('分配用户');

    expect(currentPath()).toBe('/system/role-auth/user/3');
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /system/role/:ids'));

    it('确认后删除一个角色并刷新列表', async () => {
      const screen = await openPage();
      await screen.row('审计员').click('删除');
      expect(confirmation()).toBe('是否确认删除角色编号为3数据项目');
      expect(backend.calls()).toEqual([]);

      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /system/role/3', 'GET /system/role/list']);
      expect(messages()).toEqual(['删除成功']);
    });

    it('删除选中的多个角色', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('删除')).toBe(true);
      await screen.row('审计员').select();
      await screen.row('访客').select();

      await screen.click('删除');
      await confirm();

      expect(backend.last('DELETE /system/role/:ids').path).toBe('/system/role/3,5');
    });

    it('取消确认时不删除', async () => {
      const screen = await openPage();
      await screen.row('审计员').click('删除');

      await dismiss();

      expect(backend.calls()).toEqual([]);
    });
  });

  it('按当前条件导出，包括创建时间', async () => {
    backend.on('POST /system/role/export', () => new Blob(['角色']));
    const screen = await openPage();
    await screen.fill({ 角色名称: '审计', 创建时间: ['2027-01-01', '2027-01-31'] });

    await screen.click('导出');

    expect(backend.last('POST /system/role/export').body).toMatchObject({
      roleName: '审计',
      'params[beginTime]': '2027-01-01 00:00:00',
      'params[endTime]': '2027-01-31 23:59:59'
    });
    expect(downloads).toEqual([{ name: expect.stringMatching(/^role_\d+\.xlsx$/), blob: expect.any(Blob) }]);
  });
});
