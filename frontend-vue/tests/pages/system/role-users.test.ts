import RoleUsersPage from '@/views/system/role/authUser.vue';
import { currentPath, open } from '../../support/app';
import { backend, fail, page } from '../../support/backend';
import { actions, expectListRecovers } from '../../support/form';
import { confirm, confirmation, dismiss, messages } from '../../support/screen';

const tom = {
  userId: 7,
  userName: 'tom',
  nickName: '汤姆',
  email: 'tom@example.com',
  phonenumber: '13800138000',
  status: '0',
  createTime: '2027-01-01 08:00:00'
};
const amy = { ...tom, userId: 8, userName: 'amy', nickName: '艾米', status: '1' };
const bob = { ...tom, userId: 9, userName: 'bob', nickName: '鲍勃' };

describe('角色分配用户', () => {
  beforeEach(() => {
    backend
      .on('GET /system/role/authUser/allocatedList', page([tom, amy], 25))
      .on('GET /system/role/authUser/unallocatedList', page([bob, amy], 25))
      .on('PUT /system/role/authUser/cancel')
      .on('PUT /system/role/authUser/cancelAll')
      .on('PUT /system/role/authUser/selectAll');
  });

  const at = { route: '/system/role-auth/user/:roleId', at: '/system/role-auth/user/3' };
  const openPage = async () => {
    const screen = await open(RoleUsersPage, at);
    backend.forget();
    return screen;
  };
  const query = (list = 'allocatedList') => backend.last(`GET /system/role/authUser/${list}`).query;

  it('列出拥有该角色的用户', async () => {
    const screen = await open(RoleUsersPage, at);

    expect(screen.rows().map((row) => row.values())).toEqual([
      { 用户名称: 'tom', 用户昵称: '汤姆', 邮箱: 'tom@example.com', 手机: '13800138000', 状态: '正常', 创建时间: '2027-01-01 08:00:00' },
      { 用户名称: 'amy', 用户昵称: '艾米', 邮箱: 'tom@example.com', 手机: '13800138000', 状态: '停用', 创建时间: '2027-01-01 08:00:00' }
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10', roleId: '3' });
  });

  it.each([
    ['edit', ['添加用户', '批量取消授权', '关闭'], ['取消授权']],
    ['add', ['关闭'], []],
    ['remove', ['关闭'], []],
    ['list', ['关闭'], []]
  ])('只有 %s 权限时只显示对应操作', async (permission, toolbar, row) => {
    const screen = await open(RoleUsersPage, { ...at, permissions: ['system:role:list', `system:role:${permission}`], roles: ['common'] });

    expect(actions(screen)).toEqual({ toolbar, row });
  });

  it('按名称和手机号查询，从第一页开始；重置后恢复', async () => {
    const screen = await openPage();
    await screen.goToPage(2);
    expect(query()).toEqual({ pageNum: '2', pageSize: '10', roleId: '3' });

    await screen.fill({ 用户名称: 'tom', 手机号码: '138' });
    await screen.click('搜索');
    expect(query()).toEqual({ pageNum: '1', pageSize: '10', roleId: '3', userName: 'tom', phonenumber: '138' });

    await screen.click('重置');
    expect(query()).toEqual({ pageNum: '1', pageSize: '10', roleId: '3' });
  });

  it.each(['用户名称', '手机号码'])('在“%s”中按回车开始查询', async (label) => {
    const screen = await openPage();
    await screen.fill({ [label]: 'x' });

    await screen.field(label).enter();

    expect(Object.values(query())).toContain('x');
  });

  it('没有数据时不显示分页，查询失败后可以继续操作', async () => {
    backend.on('GET /system/role/authUser/allocatedList', page([]));
    const screen = await openPage();
    expect(screen.find('.el-pagination')).toBeUndefined();
    await screen.click('隐藏搜索');
    expect(screen.has('搜索')).toBe(false);

    await expectListRecovers(screen, 'GET /system/role/authUser/allocatedList');
  });

  it('修改每页条数', async () => {
    const screen = await openPage();
    await screen.pageSize(20);
    expect(query()).toEqual({ pageNum: '1', pageSize: '20', roleId: '3' });

    await screen.click('添加用户');
    await screen.dialog().pageSize(20);
    expect(query('unallocatedList')).toEqual({ pageNum: '1', pageSize: '20', roleId: '3' });
  });

  it('关闭后回到角色管理', async () => {
    const screen = await openPage();

    await screen.click('关闭');

    expect(currentPath()).toBe('/system/role');
  });

  describe('取消授权', () => {
    it('确认后取消一个用户的角色并刷新', async () => {
      const screen = await openPage();
      await screen.row('tom').click('取消授权');
      expect(confirmation()).toBe('确认要取消该用户"tom"角色吗？');
      expect(backend.calls()).toEqual([]);

      await confirm();

      expect(backend.last('PUT /system/role/authUser/cancel').body).toEqual({ userId: 7, roleId: '3' });
      expect(backend.calls('GET /system/role/authUser/allocatedList')).toHaveLength(1);
      expect(messages()).toEqual(['取消授权成功']);
    });

    it('批量取消选中的用户', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('批量取消授权')).toBe(true);
      for (const row of screen.rows()) await row.select();

      await screen.click('批量取消授权');
      expect(confirmation()).toBe('是否取消选中用户授权数据项?');
      await confirm();

      expect(backend.last('PUT /system/role/authUser/cancelAll').query).toEqual({ userIds: '7,8', roleId: '3' });
      expect(backend.calls('GET /system/role/authUser/allocatedList')).toHaveLength(1);
      expect(messages()).toEqual(['取消授权成功']);
    });

    it('取消确认时不改变授权', async () => {
      const screen = await openPage();
      await screen.row('tom').click('取消授权');
      await dismiss();
      await screen.row('tom').select();
      await screen.click('批量取消授权');
      await dismiss();

      expect(backend.calls()).toEqual([]);
    });
  });

  describe('添加用户', () => {
    const openDialog = async () => {
      const screen = await openPage();
      await screen.click('添加用户');
      return { screen, dialog: screen.dialog() };
    };
    const waiting = () => query('unallocatedList');

    it('从还没有该角色的用户中选择，确定后刷新列表', async () => {
      const { screen, dialog } = await openDialog();
      expect(dialog.title).toBe('选择用户');
      expect(waiting()).toEqual({ pageNum: '1', pageSize: '10', roleId: '3' });
      expect(dialog.rows().map((row) => row.values())).toEqual([
        { 用户名称: 'bob', 用户昵称: '鲍勃', 邮箱: 'tom@example.com', 手机: '13800138000', 状态: '正常', 创建时间: '2027-01-01 08:00:00' },
        { 用户名称: 'amy', 用户昵称: '艾米', 邮箱: 'tom@example.com', 手机: '13800138000', 状态: '停用', 创建时间: '2027-01-01 08:00:00' }
      ]);

      await dialog.row('bob').select();
      await dialog.row('amy').press();
      await dialog.click('确定');

      expect(backend.last('PUT /system/role/authUser/selectAll').query).toEqual({ roleId: '3', userIds: '9,8' });
      expect(messages()).toEqual(['分配成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/role/authUser/allocatedList')).toHaveLength(1);
    });

    it('再次点击同一行取消选择；没有选择用户时提示', async () => {
      const { screen, dialog } = await openDialog();
      await dialog.row('bob').press();
      await dialog.row('bob').press();

      await dialog.click('确定');

      expect(messages()).toEqual(['请选择要分配的用户']);
      expect(screen.hasDialog()).toBe(true);
      await dialog.close();
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('PUT /system/role/authUser/selectAll')).toHaveLength(0);
    });

    it('按条件查询，重置后回到第一页', async () => {
      const { dialog } = await openDialog();
      await dialog.fill({ 用户名称: 'bob', 手机号码: '138' });
      await dialog.field('用户名称').enter();
      expect(waiting()).toEqual({ pageNum: '1', pageSize: '10', roleId: '3', userName: 'bob', phonenumber: '138' });

      await dialog.goToPage(2);
      expect(waiting()).toMatchObject({ pageNum: '2', userName: 'bob' });
      await dialog.field('手机号码').enter();
      expect(waiting()).toMatchObject({ pageNum: '1', phonenumber: '138' });

      await dialog.goToPage(2);
      await dialog.click('搜索');
      expect(waiting()).toMatchObject({ pageNum: '1', phonenumber: '138' });

      await dialog.goToPage(2);
      await dialog.click('重置');
      expect(waiting()).toEqual({ pageNum: '1', pageSize: '10', roleId: '3' });
    });

    it('取消时不分配，后端拒绝时保留选择', async () => {
      backend.on('PUT /system/role/authUser/selectAll', fail('没有权限访问用户数据！'));
      const { screen, dialog } = await openDialog();
      await dialog.row('bob').select();
      await dialog.click('确定');
      expect(messages()).toEqual(['没有权限访问用户数据！']);
      expect(screen.hasDialog()).toBe(true);

      await dialog.click('取消');

      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/role/authUser/allocatedList')).toHaveLength(0);
    });
  });
});
