import UserRolesPage from '@/pages/system/user/authRole';
import { currentPath, open } from '../../support/app';
import { backend, fail, offline, ok } from '../../support/backend';
import { messages } from '../../support/screen';

const role = (roleId: number, flag = false, status = '0') => ({
  roleId,
  roleName: `角色${roleId}`,
  roleKey: `role${roleId}`,
  status,
  flag,
  createTime: '2027-01-01 08:00:00'
});
const user = { userId: 7, userName: 'tom', nickName: '汤姆' };

describe('用户分配角色', () => {
  const at = { route: '/system/user-auth/role/:userId', at: '/system/user-auth/role/7' };
  const openPage = async (roles = [role(2, true), role(3), role(4, false, '1')]) => {
    backend.on('GET /system/user/authRole/:id', ok({ user, roles })).on('PUT /system/user/authRole');
    return open(UserRolesPage, at);
  };
  const submitted = () => backend.last('PUT /system/user/authRole').query;

  it('显示用户和全部角色，提交勾选的角色后回到用户管理', async () => {
    const screen = await openPage();
    expect(backend.calls().map((call) => call.path)).toEqual(['/system/user/authRole/7']);
    expect(screen.values('用户昵称', '登录账号')).toEqual({ 用户昵称: '汤姆', 登录账号: 'tom' });
    expect(screen.field('用户昵称').disabled && screen.field('登录账号').disabled).toBe(true);
    expect(screen.rows()[0].values()).toEqual({
      序号: '1',
      角色编号: '2',
      角色名称: '角色2',
      权限字符: 'role2',
      状态: '正常',
      创建时间: '2027-01-01 08:00:00'
    });

    await screen.row('角色3').select();
    await screen.click('提交');

    expect(submitted()).toEqual({ userId: '7', roleIds: '2,3' });
    expect(messages()).toEqual(['授权成功']);
    expect(currentPath()).toBe('/system/user');
  });

  it('停用的角色不能选择；取消全部角色后可以提交', async () => {
    const screen = await openPage();
    expect(screen.row('角色4').cell('状态')).toBe('停用');
    expect(screen.row('角色4').isSelectable()).toBe(false);

    await screen.row('角色2').select();
    await screen.click('提交');

    expect(submitted()).toEqual({ userId: '7', roleIds: '' });
  });

  it('没有修改权限时只能查看', async () => {
    backend.on('GET /system/user/authRole/:id', ok({ user, roles: [role(2, true)] }));

    const screen = await open(UserRolesPage, { ...at, permissions: ['system:user:query'], roles: ['common'] });

    expect(screen.buttons()).toEqual(['返回']);
  });

  it('返回时不提交', async () => {
    const screen = await openPage();

    await screen.click('返回');

    expect(currentPath()).toBe('/system/user');
    expect(backend.calls('PUT /system/user/authRole')).toHaveLength(0);
  });

  it('后端拒绝时留在本页', async () => {
    const screen = await openPage();
    backend.on('PUT /system/user/authRole', fail('没有权限访问用户数据！'));

    await screen.click('提交');

    expect(messages()).toEqual(['没有权限访问用户数据！']);
    expect(currentPath()).toBe('/system/user-auth/role/7');
  });

  it('读取失败后停止加载', async () => {
    backend.on('GET /system/user/authRole/:id', offline);

    const screen = await open(UserRolesPage, at);

    expect(messages()).toEqual(['后端接口连接异常']);
    expect(screen.isLoading()).toBe(false);
  });
});
