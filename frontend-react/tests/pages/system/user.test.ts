import UserPage from '@/pages/system/user';
import { CLIENT_ID, currentPath, open, TOKEN } from '../../support/app';
import { backend, endpointOf, fail, offline, ok, page } from '../../support/backend';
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
import { confirm, confirmation, dismiss, messages, Screen } from '../../support/screen';

const admin = {
  userId: 1,
  deptId: 100,
  deptName: '总部',
  userName: 'admin',
  nickName: '管理员',
  phonenumber: '13800138000',
  email: 'admin@example.com',
  sex: '0',
  status: '0',
  remark: '',
  createTime: '2027-01-01 08:00:00'
};
const tom = { ...admin, userId: 7, deptId: 103, deptName: '研发部', userName: 'tom', nickName: '汤姆', remark: '工程师' };
const amy = { ...admin, userId: 8, deptId: 104, deptName: '市场部', userName: 'amy', nickName: '艾米', sex: '1', status: '1' };
const departments = [
  {
    id: 100,
    label: '总部',
    children: [
      { id: 103, label: '研发部' },
      { id: 104, label: '市场部' },
      { id: 105, label: '已撤销部门', disabled: true }
    ]
  }
];
const posts = [
  { postId: 1, postName: '董事长', status: '0' },
  { postId: 2, postName: '工程师', status: '0' },
  { postId: 3, postName: '旧岗位', status: '1' }
];
const roles = [
  { roleId: 2, roleName: '审计员', status: '0' },
  { roleId: 3, roleName: '访客', status: '0' },
  { roleId: 4, roleName: '旧角色', status: '1' }
];

describe('用户管理', () => {
  beforeEach(() => {
    backend
      .on('GET /system/user/list', page([admin, tom, amy], 25))
      .on('GET /system/user/deptTree', ok(departments))
      // 与后端一致：新增时只返回角色，岗位随部门读取
      .on('GET /system/user/', ok({ posts: null, postIds: null, roleIds: null, user: null, roles }))
      .on('GET /system/user/:id', (request) =>
        ok({
          posts,
          roles,
          user: { ...(request.params.id === '8' ? amy : tom), roles: [{ roleId: 9, roleName: '自有角色', status: '0' }] },
          postIds: [2],
          roleIds: [3, 9]
        })
      )
      .on('GET /system/post/optionselect', ok([{ postId: 6, postName: '测试', status: '0' }]))
      .on('GET /system/config/configKey/:key', ok('Init@123'));
  });

  const openPage = async (options = {}) => {
    const screen = await open(UserPage, options);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /system/user/list').query;

  it('列出用户；用户编号默认不显示', async () => {
    const screen = await open(UserPage);

    expect(screen.rows().map((row) => [row.values(), row.isOn('状态')])).toEqual([
      [{ 用户名称: 'admin', 用户昵称: '管理员', 部门: '总部', 手机号码: '13800138000', 状态: '', 创建时间: '2027-01-01 08:00:00' }, true],
      [{ 用户名称: 'tom', 用户昵称: '汤姆', 部门: '研发部', 手机号码: '13800138000', 状态: '', 创建时间: '2027-01-01 08:00:00' }, true],
      [{ 用户名称: 'amy', 用户昵称: '艾米', 部门: '市场部', 手机号码: '13800138000', 状态: '', 创建时间: '2027-01-01 08:00:00' }, false]
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
    // 只有列表权限的用户无权读取系统参数，初始密码只在新增时读取
    expect(backend.calls('GET /system/config/configKey/:key')).toHaveLength(0);
  });

  it('选择要显示的列', async () => {
    const screen = await openPage();

    await screen.click('显示/隐藏列');
    for (const label of ['用户编号', '用户名称', '用户昵称', '部门', '手机号码', '状态', '创建时间']) await screen.choose(label);

    expect(screen.headers().filter(Boolean)).toEqual(['用户编号', '操作']);
    expect(screen.rows()[1].values()).toEqual({ 用户编号: '7' });
  });

  it('超级管理员这一行没有任何操作', async () => {
    const screen = await open(UserPage);

    expect(screen.row('admin').buttons()).toEqual([]);
    expect(screen.row('admin').isLocked('状态')).toBe(true);
    expect(screen.row('tom').buttons()).toEqual(['修改', '删除', '重置密码', '分配角色']);
  });

  describe('权限', () => {
    beforeEach(() => backend.on('GET /system/user/list', page([tom])));

    itShowsOnlyPermitted(
      UserPage,
      'system:user:list',
      {
        'system:user:add': { toolbar: ['新增'], calls: ['POST /system/user'] },
        'system:user:edit': {
          toolbar: ['修改'],
          row: ['修改', '分配角色'],
          calls: ['PUT /system/user', 'PUT /system/user/changeStatus', 'PUT /system/user/authRole']
        },
        'system:user:remove': { toolbar: ['删除'], row: ['删除'], calls: ['DELETE /system/user/7'] },
        'system:user:resetPwd': { row: ['重置密码'], calls: ['PUT /system/user/resetPwd'] }
      },
      { always: ['更多'] }
    );

    it.each([
      ['system:user:list', true],
      ['system:user:edit', false]
    ])('只有 %s 权限时，状态开关不可操作：%s', async (permission, locked) => {
      const screen = await open(UserPage, { permissions: ['system:user:list', permission], roles: ['common'] });

      expect(screen.rows()[0].isLocked('状态')).toBe(locked);
    });
  });

  it.each([
    ['import', ['下载模板', '导入数据']],
    ['export', ['下载模板', '导出数据']],
    ['list', ['下载模板']]
  ])('只有 %s 权限时“更多”中的操作', async (permission, items) => {
    expect(endpointOf('POST', '/system/user/importData')?.permission).toBe('system:user:import');
    expect(endpointOf('POST', '/system/user/export')?.permission).toBe('system:user:export');
    const screen = await open(UserPage, { permissions: ['system:user:list', `system:user:${permission}`], roles: ['common'] });

    await screen.click('更多');

    expect(screen.menuItems()).toEqual(items);
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复', async () => {
      const screen = await openPage();
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10' });
      await screen.pickNode('研发部');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', deptId: '103' });

      await screen.fill({ 用户名称: 'tom', 用户昵称: '汤', 手机号码: '138', 状态: '停用', 创建时间: ['2027-01-01', '2027-01-31'] });
      await screen.click('搜索');
      expect(query()).toEqual({
        pageNum: '1',
        pageSize: '10',
        deptId: '103',
        userName: 'tom',
        nickName: '汤',
        phonenumber: '138',
        status: '1',
        'params[beginTime]': '2027-01-01 00:00:00',
        'params[endTime]': '2027-01-31 23:59:59'
      });

      await screen.goToPage(2);
      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.values('用户名称', '用户昵称', '状态', '创建时间')).toEqual({ 用户名称: '', 用户昵称: '', 状态: '', 创建时间: ['', ''] });
      expect(screen.find('.ant-tree-node-selected')).toBeUndefined();
    });

    it.each(['用户名称', '用户昵称', '手机号码'])('在“%s”中按回车开始查询', async (label) => {
      const screen = await openPage();
      await screen.fill({ [label]: 'x' });
      // 输入时不查询
      expect(backend.calls()).toEqual([]);

      await screen.field(label).enter();

      expect(Object.values(query())).toContain('x');
    });

    it('再次点击已选的部门时取消筛选', async () => {
      const screen = await openPage();
      await screen.pickNode('研发部');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', deptId: '103' });

      await screen.pickNode('研发部');

      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.find('.ant-tree-node-selected')).toBeUndefined();
    });

    it('按名称筛选左侧部门，包括已停用的部门', async () => {
      const screen = await openPage();

      await screen.input('请输入部门名称', '撤销');
      expect(screen.nodes()).toEqual(['总部', '已撤销部门']);

      await screen.input('请输入部门名称', '');
      expect(screen.nodes()).toEqual(['总部', '研发部', '市场部', '已撤销部门']);

      await screen.toggleNode('总部');
      expect(screen.nodes()).toEqual(['总部']);
    });

    it.each<[string, (screen: Screen) => Promise<unknown>]>([
      ['点击搜索', (screen) => screen.click('搜索')],
      ['点击部门', (screen) => screen.pickNode('总部')]
    ])('刷新停在当前页，%s后回到第一页', async (_way, search) => {
      await expectPageKept(await openPage(), 'GET /system/user/list', search);
    });

    it('修改每页条数只查询一次；没有数据时显示共 0 条；查询失败后可以继续操作', async () => {
      const screen = await openPage();
      await screen.pageSize(20);
      expect(backend.calls().map((call) => call.query)).toEqual([{ pageNum: '1', pageSize: '20' }]);

      backend.on('GET /system/user/list', page([]));
      await screen.click('刷新');
      expect(screen.text()).toContain('共 0 条');
      await expectListRecovers(screen, 'GET /system/user/list');

      await screen.click('隐藏搜索');
      expect(screen.has('搜索')).toBe(false);
    });
  });

  it('选择的条件可以清空', async () => {
    await expectFiltersClear(await openPage(), 'GET /system/user/list', { 状态: ['停用', 'status'] });
  });

  it('翻页后不再保留原来的选择', async () => {
    await expectSelectionCleared(await openPage(), '删除');
  });

  describe('新增', () => {
    const openForm = async () => {
      const screen = await openPage();
      await screen.click('新增');
      return { screen, form: screen.dialog() };
    };
    beforeEach(() => backend.on('POST /system/user'));

    it('使用系统参数中的初始密码，填写后保存并刷新列表', async () => {
      const { screen, form } = await openForm();
      expect(form.title).toBe('新增用户');
      expect(form.values('用户密码', '状态')).toEqual({ 用户密码: 'Init@123', 状态: '正常' });
      expect(backend.calls().map((call) => call.path)).toEqual(['/system/user/', '/system/config/configKey/sys.user.initPassword']);

      await form.fill({
        用户昵称: '鲍勃',
        归属部门: '研发部',
        手机号码: '13900139000',
        邮箱: 'bob@example.com',
        用户名称: 'bob',
        用户性别: '男',
        状态: '停用',
        岗位: ['测试'],
        角色: ['审计员', '访客'],
        备注: '说明'
      });
      await form.click('确定');

      expect(backend.last('POST /system/user').body).toEqual({
        deptId: 103,
        userName: 'bob',
        nickName: '鲍勃',
        password: 'Init@123',
        phonenumber: '13900139000',
        email: 'bob@example.com',
        sex: '0',
        status: '1',
        remark: '说明',
        postIds: [6],
        roleIds: [2, 3]
      });
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/user/list')).toHaveLength(1);
    });

    it('没有配置初始密码时由用户填写', async () => {
      backend.on('GET /system/config/configKey/:key', ok());

      const { form } = await openForm();

      expect(form.field('用户密码').value()).toBe('');
    });

    it('更换部门后只能选择该部门的岗位，已选的岗位被清空', async () => {
      const { form } = await openForm();
      expect(await form.field('岗位').options()).toEqual([]);
      backend.on('GET /system/post/optionselect', ok(posts));
      await form.fill({ 归属部门: '研发部' });
      await form.fill({ 岗位: ['工程师'] });

      backend.on('GET /system/post/optionselect', ok([{ postId: 6, postName: '测试', status: '0' }]));
      await form.fill({ 归属部门: '市场部' });

      expect(backend.last('GET /system/post/optionselect').query).toEqual({ deptId: '104' });
      expect(await form.field('岗位').options()).toEqual(['测试']);
      expect(form.field('岗位').value()).toEqual([]);
    });

    it('查看过其他用户后新增，选择部门前没有可选的岗位', async () => {
      const screen = await openPage();
      await screen.row('tom').click('修改');
      expect(await screen.dialog().field('岗位').options()).not.toEqual([]);
      await screen.dialog().close();

      await screen.click('新增');

      expect(await screen.dialog().field('岗位').options()).toEqual([]);
    });

    it('不能选择已停用的部门', async () => {
      const { form } = await openForm();

      expect(await form.field('归属部门').options()).toEqual(['总部', '研发部', '市场部']);
    });

    it.each([
      ['岗位', '旧岗位'],
      ['角色', '旧角色']
    ])('不能选择已停用的%s', async (label, option) => {
      backend.on('GET /system/post/optionselect', ok(posts));
      const { form } = await openForm();
      await form.fill({ 归属部门: '研发部' });

      await expect(form.fill({ [label]: [option] })).rejects.toThrow('不可选');
    });

    it('必填项为空时提示，不提交', async () => {
      backend.on('GET /system/config/configKey/:key', ok());
      const { form } = await openForm();
      backend.forget();

      await form.click('确定');

      expect(await form.errors()).toEqual({
        用户昵称: '用户昵称不能为空',
        用户名称: '用户名称不能为空',
        用户密码: '用户密码不能为空',
        角色: '用户角色不能为空'
      });
      expect(backend.calls()).toEqual([]);
    });

    it.each([
      ['用户名称', 'a', '用户名称长度必须介于 2 和 20 之间'],
      ['用户名称', 'a'.repeat(21), '用户名称长度必须介于 2 和 20 之间'],
      ['用户密码', '1234', '用户密码长度必须介于 5 和 20 之间'],
      ['用户密码', 'abc<123', '不能包含非法字符：< > " \' \\ |'],
      ['手机号码', '12345678901', '请输入正确的手机号码'],
      ['手机号码', '1380013800', '请输入正确的手机号码'],
      ['邮箱', 'a@', '请输入正确的邮箱地址']
    ])('“%s”为 %s 时提示', async (label, value, message) => {
      const { form } = await openForm();

      await form.field(label).fill(value);
      await form.field(label).leave();

      expect(await form.errors()).toEqual({ [label]: message });
    });

    it('恰好在允许范围内时不提示', async () => {
      const { form } = await openForm();

      for (const [label, value] of [
        ['用户名称', 'ab'],
        ['用户名称', 'a'.repeat(20)],
        ['用户密码', '12345'],
        ['用户密码', 'a'.repeat(20)],
        ['手机号码', '13000000000'],
        ['手机号码', '19999999999']
      ]) {
        await form.field(label).fill(value);
        await form.field(label).leave();
        expect(await form.errors()).toEqual({});
      }
      await expectLimits(form, { 备注: [500, '备注长度不能超过500个字符'] });
      expect(['用户昵称', '手机号码', '邮箱'].map((label) => form.field(label).limit)).toEqual([30, 11, 50]);
    });

    it('取消后不保存；后端拒绝时保留已填写的内容', async () => {
      backend.on('POST /system/user', fail("新增用户'bob'失败，登录账号已存在"));
      const { screen, form } = await openForm();
      await form.fill({ 用户昵称: '鲍勃', 用户名称: 'bob', 角色: ['访客'] });
      await form.click('确定');
      expect(messages()).toEqual(["新增用户'bob'失败，登录账号已存在"]);
      expect(form.field('用户名称').value()).toBe('bob');

      await form.click('取消');

      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/user/list')).toHaveLength(0);
    });

    it('保存期间不能重复提交，网络中断后可以再次保存', async () => {
      const { form } = await openForm();
      await form.fill({ 用户昵称: '鲍勃', 用户名称: 'bob', 角色: ['访客'] });

      await expectSavesOnce(form, 'POST /system/user');
    });

    it('再次打开表单时不显示上次的校验提示', async () => {
      await expectErrorsCleared(await openPage());
    });
  });

  describe('修改', () => {
    beforeEach(() => backend.on('PUT /system/user'));

    it('显示原有内容，不能改登录账号和密码；保存修改后的内容', async () => {
      const screen = await openPage();
      await screen.row('tom').click('修改');
      const form = screen.dialog();
      expect(form.title).toBe('修改用户');
      expect(form.values('用户昵称', '归属部门', '手机号码', '邮箱', '用户性别', '状态', '岗位', '角色', '备注')).toEqual({
        用户昵称: '汤姆',
        归属部门: '研发部',
        手机号码: '13800138000',
        邮箱: 'admin@example.com',
        用户性别: '男',
        状态: '正常',
        岗位: ['工程师'],
        角色: ['访客', '自有角色'],
        备注: '工程师'
      });
      expect([form.hasField('用户名称'), form.hasField('用户密码')]).toEqual([false, false]);

      await form.fill({ 用户昵称: '汤米', 角色: ['审计员'] });
      await form.click('确定');

      const { createTime: _createTime, deptName: _deptName, ...rest } = tom;
      expect(backend.last('PUT /system/user').body).toEqual({ ...rest, userId: '7', nickName: '汤米', postIds: [2], roleIds: [3, 9, 2] });
      expect(messages()).toEqual(['操作成功']);
      expect(backend.calls('GET /system/user/list')).toHaveLength(1);
    });

    it('修改自己时不能改部门、岗位和角色', async () => {
      const screen = await openPage({ userId: '7' });
      await screen.row('tom').click('修改');
      const form = screen.dialog();
      expect(['归属部门', '岗位', '角色'].filter((label) => form.hasField(label))).toEqual([]);

      await form.click('确定');

      expect(backend.last('PUT /system/user').body).toMatchObject({ userId: '7', deptId: null, postIds: null, roleIds: null });
    });

    it('先修改再新增时，新增表单是空白的', async () => {
      const screen = await openPage();
      await screen.row('tom').click('修改');
      await screen.dialog().close();

      await screen.click('新增');

      const form = screen.dialog();
      expect(form.values('用户昵称', '归属部门', '手机号码', '邮箱', '用户名称', '用户性别', '状态', '岗位', '角色', '备注')).toEqual({
        用户昵称: '',
        归属部门: '',
        手机号码: '',
        邮箱: '',
        用户名称: '',
        用户性别: '男',
        状态: '正常',
        岗位: [],
        角色: [],
        备注: ''
      });
      expect(backend.calls('PUT /system/user')).toHaveLength(0);
    });

    it('只有选中一行时才能用工具栏修改', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('amy').select();
      await screen.row('tom').select();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('tom').select();

      await screen.click('修改');

      expect(screen.dialog().field('用户昵称').value()).toBe('艾米');
    });
  });

  describe('启用和停用', () => {
    beforeEach(() => {
      const users = [admin, tom, amy].map((user) => ({ ...user }));
      backend
        .on('GET /system/user/list', () => page(users))
        .on('PUT /system/user/changeStatus', ({ body }) => {
          users.find((user) => user.userId === body.userId)!.status = body.status;
          return ok();
        });
    });

    it.each([
      ['tom', '停用', { userId: 7, status: '1' }, false],
      ['amy', '启用', { userId: 8, status: '0' }, true]
    ])('确认后 %s %s', async (name, action, body, on) => {
      const screen = await openPage();

      await screen.row(name).toggle('状态');
      expect(confirmation()).toBe(`确认要${action} "${name}" 用户吗？`);
      expect(backend.calls()).toEqual([]);
      await confirm();

      expect(backend.last('PUT /system/user/changeStatus').body).toEqual(body);
      expect(messages()).toEqual(['状态修改成功']);
      expect(backend.calls('GET /system/user/list')).toHaveLength(1);
      expect(screen.row(name).isOn('状态')).toBe(on);
    });

    it('取消确认或后端拒绝时恢复原状态', async () => {
      const screen = await openPage();
      await screen.row('tom').toggle('状态');
      await dismiss();
      expect(screen.row('tom').isOn('状态')).toBe(true);
      expect(backend.calls()).toEqual([]);

      backend.on('PUT /system/user/changeStatus', fail('不允许操作超级管理员用户'));
      await screen.row('amy').toggle('状态');
      await confirm();
      expect(screen.row('amy').isOn('状态')).toBe(false);
    });
  });

  describe('重置密码', () => {
    it.each(['Aa1@5678', `Aa1@${'x'.repeat(26)}`])('输入符合强度的新密码 %s 后重置', async (password) => {
      backend.on('PUT /system/user/resetPwd');
      const screen = await openPage();
      await screen.row('tom').click('重置密码');
      const dialog = screen.dialog();
      expect(dialog.title).toBe('重置“tom”的密码');

      await dialog.fill({ 新密码: password });
      await dialog.click('确定');

      expect(backend.last('PUT /system/user/resetPwd').body).toEqual({ userId: 7, password });
      expect(messages()).toEqual([`修改成功，新密码是：${password}`]);
      expect(screen.hasDialog()).toBe(false);
    });

    it.each([
      ['', '新密码不能为空'],
      ['Aa1@567', '密码长度必须介于 8 和 30 之间'],
      [`Aa1@${'x'.repeat(27)}`, '密码长度必须介于 8 和 30 之间'],
      ['aa1@5678', '密码必须包含大写字母、小写字母、数字和特殊字符（@$!%*?&）'],
      ['AA1@5678', '密码必须包含大写字母、小写字母、数字和特殊字符（@$!%*?&）'],
      ['Aab@defg', '密码必须包含大写字母、小写字母、数字和特殊字符（@$!%*?&）'],
      ['Aa1b5678', '密码必须包含大写字母、小写字母、数字和特殊字符（@$!%*?&）']
    ])('“%s”不符合后端要求，直接提示', async (password, message) => {
      const screen = await openPage();
      await screen.row('tom').click('重置密码');
      const dialog = screen.dialog();
      await dialog.fill({ 新密码: 'x' });
      await dialog.fill({ 新密码: password });
      await dialog.click('确定');
      expect(await dialog.errors()).toEqual({ 新密码: message });

      await dialog.close();
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls()).toEqual([]);

      await screen.row('amy').click('重置密码');
      expect(screen.dialog().field('新密码').value()).toBe('');
      expect(await screen.dialog().errors()).toEqual({});
    });

    it('保存期间不能重复提交，网络中断后可以再次保存', async () => {
      const screen = await openPage();
      await screen.row('tom').click('重置密码');
      await screen.dialog().fill({ 新密码: 'Aa1@5678' });

      await expectSavesOnce(screen.dialog(), 'PUT /system/user/resetPwd');
    });

    it('后端拒绝时保留对话框', async () => {
      backend.on('PUT /system/user/resetPwd', fail('没有权限访问用户数据！'));
      const screen = await openPage();
      await screen.row('tom').click('重置密码');
      await screen.dialog().fill({ 新密码: 'Aa1@5678' });

      await screen.dialog().click('确定');

      expect(messages()).toEqual(['没有权限访问用户数据！']);
      expect(screen.dialog().isDisabled('确定')).toBe(false);
    });
  });

  it('进入分配角色页面', async () => {
    const screen = await openPage();

    await screen.row('tom').click('分配角色');

    expect(currentPath()).toBe('/system/user-auth/role/7');
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /system/user/:ids'));

    it('确认后删除一个用户并刷新列表', async () => {
      const screen = await openPage();
      await screen.row('tom').click('删除');
      expect(confirmation()).toBe('是否确认删除用户编号为 "7" 的数据项？');
      expect(backend.calls()).toEqual([]);

      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /system/user/7', 'GET /system/user/list']);
      expect(messages()).toEqual(['删除成功']);
    });

    it('删除选中的多个用户；取消确认时不删除', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('删除')).toBe(true);
      await screen.row('tom').select();
      await screen.row('amy').select();
      await screen.click('删除');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      await screen.click('删除');
      await confirm();

      expect(backend.last('DELETE /system/user/:ids').path).toBe('/system/user/7,8');
    });
  });

  it('按当前条件导出，包括创建时间', async () => {
    backend.on('POST /system/user/export', () => new Blob(['用户']));
    const screen = await openPage();
    await screen.fill({ 用户名称: 'tom', 创建时间: ['2027-01-01', '2027-01-31'] });

    await screen.chooseFrom('更多', '导出数据');

    expect(backend.last('POST /system/user/export').body).toMatchObject({
      userName: 'tom',
      'params[beginTime]': '2027-01-01 00:00:00',
      'params[endTime]': '2027-01-31 23:59:59'
    });
    expect(downloads).toEqual([{ name: expect.stringMatching(/^user_\d+\.xlsx$/), blob: expect.any(Blob) }]);
  });

  describe('导入', () => {
    const IMPORT = 'POST /system/user/importData';
    beforeEach(() => backend);

    const openImport = async () => {
      const screen = await openPage();
      await screen.chooseFrom('更多', '导入数据');
      return { screen, dialog: screen.dialog() };
    };
    const choose = (name = '用户.xlsx') => screenDialog().chooseFile(new File(['内容'], name));
    const screenDialog = () => new Screen(() => document.querySelector('.ant-modal')!);
    /** 导入结果显示在提示框中。 */
    const result = () => document.querySelector('.ant-modal-confirm-content')!;

    it('上传文件，显示逐行结果并刷新列表', async () => {
      const { screen, dialog } = await openImport();
      expect(dialog.title).toBe('用户导入');
      await choose();
      expect(dialog.text()).toContain('用户.xlsx');
      expect(backend.calls()).toEqual([]);

      let whileUploading: boolean | undefined;
      const reply = { code: 200, msg: '恭喜您，数据已全部导入成功！<br/>1、账号 <b>tom</b> 导入成功<br>2、账号 amy 导入成功' };
      backend.on(IMPORT, async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        whileUploading = dialog.isDisabled('确定');
        return reply;
      });
      await dialog.click('确定');

      expect(whileUploading).toBe(true);
      const request = backend.last(IMPORT);
      expect(request.query).toEqual({ updateSupport: '0' });
      expect(request.headers).toMatchObject({ authorization: `Bearer ${TOKEN}`, clientid: CLIENT_ID });
      expect(request.body.get('file').name).toBe('用户.xlsx');
      // 账号由导入文件决定，必须按文字显示，不能当作页面标签
      expect(result().querySelector('b')).toBeNull();
      expect(result().textContent).toBe('恭喜您，数据已全部导入成功！\n1、账号 <b>tom</b> 导入成功\n2、账号 amy 导入成功');
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/user/list')).toHaveLength(1);
    });

    it('导入后按当前条件刷新列表', async () => {
      backend.on(IMPORT);
      const screen = await openPage();
      await screen.fill({ 用户名称: 'tom' });
      await screen.chooseFrom('更多', '导入数据');
      await choose();

      await screen.dialog().click('确定');

      expect(query()).toMatchObject({ userName: 'tom' });
    });

    it('可以选择更新已存在的用户；应答没有说明时显示默认提示', async () => {
      backend.on(IMPORT, { code: 200 });
      const { dialog } = await openImport();
      await dialog.check('是否更新已经存在的用户数据');
      await choose();

      await dialog.click('确定');

      expect(backend.last(IMPORT).query).toEqual({ updateSupport: '1' });
      expect(result().textContent).toBe('导入成功');
    });

    it.each([
      [fail('很抱歉，导入失败！共 1 条数据格式不正确'), '很抱歉，导入失败！共 1 条数据格式不正确'],
      [{ code: 500 }, '系统未知错误，请反馈给管理员'],
      [offline, '后端接口连接异常']
    ])('失败时说明原因，可以重新选择文件 %#', async (reply, message) => {
      backend.on(IMPORT, reply);
      const { screen, dialog } = await openImport();
      await choose();
      await dialog.click('确定');
      expect(messages()).toEqual([message]);
      expect(screen.hasDialog()).toBe(true);
      expect(backend.calls('GET /system/user/list')).toHaveLength(0);

      backend.on(IMPORT, { code: 200, msg: '恭喜您' });
      await choose('修正.xlsx');
      expect(dialog.text()).not.toContain('用户.xlsx');
      await dialog.click('确定');

      expect(result().textContent).toBe('恭喜您');
    });

    it('没有选择文件时不上传，取消后关闭', async () => {
      const { screen, dialog } = await openImport();
      expect(dialog.isDisabled('确定')).toBe(true);

      await dialog.click('取消');
      expect(screen.hasDialog()).toBe(false);

      await screen.chooseFrom('更多', '导入数据');
      await screen.dialog().close();
      expect(screen.hasDialog()).toBe(false);
    });

    it('关闭后重新打开时，没有上次选择的文件和选项', async () => {
      const { screen, dialog } = await openImport();
      await dialog.check('是否更新已经存在的用户数据');
      await choose();
      await dialog.click('取消');

      await screen.chooseFrom('更多', '导入数据');

      expect(screen.dialog().text()).not.toContain('用户.xlsx');
      expect(screen.dialog().isDisabled('确定')).toBe(true);
      backend.on(IMPORT);
      await choose();
      await screen.dialog().click('确定');
      expect(backend.last(IMPORT).query).toEqual({ updateSupport: '0' });
    });

    it('在菜单和对话框中都可以下载模板', async () => {
      backend.on('POST /system/user/importTemplate', () => new Blob(['模板']));
      const { screen, dialog } = await openImport();

      await dialog.click('下载模板');
      await dialog.close();
      vi.setSystemTime(Date.now() + 1000);
      await screen.chooseFrom('更多', '下载模板');

      expect(downloads).toEqual(Array(2).fill({ name: expect.stringMatching(/^user_template_\d+\.xlsx$/), blob: expect.any(Blob) }));
    });
  });
});
