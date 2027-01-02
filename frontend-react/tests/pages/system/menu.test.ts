import MenuPage from '@/pages/system/menu';
import { open } from '../../support/app';
import { backend, fail, ok } from '../../support/backend';
import { expectErrorsCleared, expectFiltersClear, expectLimits, expectListRecovers, expectSavesOnce, itShowsOnlyPermitted } from '../../support/form';
import { confirm, confirmation, dismiss, messages } from '../../support/screen';

const system = {
  menuId: 1,
  parentId: 0,
  menuName: '系统管理',
  menuType: 'M',
  orderNum: 1,
  path: 'system',
  component: null,
  queryParam: '',
  perms: '',
  icon: 'system',
  isFrame: '1',
  isCache: '0',
  visible: '0',
  status: '0',
  remark: '',
  createTime: '2027-01-01 08:00:00'
};
const userMenu = {
  ...system,
  menuId: 100,
  parentId: 1,
  menuName: '用户管理',
  menuType: 'C',
  path: 'user',
  component: 'system/user/index',
  perms: 'system:user:list',
  icon: 'user'
};
const addUser = {
  ...system,
  menuId: 1001,
  parentId: 100,
  menuName: '用户新增',
  menuType: 'F',
  path: '',
  component: '',
  perms: 'system:user:add',
  icon: '#',
  status: '1'
};
const all = [system, userMenu, addUser];

describe('菜单管理', () => {
  beforeEach(() => {
    backend
      .on('GET /system/menu/list', ok(all))
      .on('GET /system/menu/:id', (request) => ok(all.find((menu) => menu.menuId === Number(request.params.id))));
  });

  const openPage = async () => {
    const screen = await open(MenuPage);
    backend.forget();
    return screen;
  };
  type Page = Awaited<ReturnType<typeof openPage>>;
  const names = (screen: Page) => screen.rows().map((row) => row.cell('菜单名称'));
  const expandAll = async (screen: Page) => {
    await screen.row('系统管理').expand();
    await screen.row('用户管理').expand();
  };
  const query = () => backend.last('GET /system/menu/list').query;

  it('先显示最上级菜单，逐级展开', async () => {
    const screen = await open(MenuPage);
    expect(names(screen)).toEqual(['系统管理']);

    await expandAll(screen);

    expect(names(screen)).toEqual(['系统管理', '用户管理', '用户新增']);
    expect(screen.row('用户管理').values()).toEqual({
      菜单名称: '用户管理',
      图标: '',
      排序: '1',
      权限标识: 'system:user:list',
      组件路径: 'system/user/index',
      状态: '正常',
      创建时间: '2027-01-01 08:00:00'
    });
    expect(screen.row('用户新增').values()).toMatchObject({ 图标: '-', 状态: '停用' });
  });

  itShowsOnlyPermitted(
    MenuPage,
    'system:menu:list',
    {
      'system:menu:add': { toolbar: ['新增'], row: ['新增'], calls: ['POST /system/menu'] },
      'system:menu:edit': { row: ['修改'], calls: ['PUT /system/menu'] },
      'system:menu:remove': { toolbar: ['级联删除'], row: ['删除'], calls: ['DELETE /system/menu/1', 'DELETE /system/menu/cascade/1'] }
    },
    { roles: ['superadmin'] }
  );

  it('按条件查询；上级不在结果中的菜单显示在最上级；重置后恢复', async () => {
    const screen = await openPage();
    backend.on('GET /system/menu/list', ok([addUser]));
    await screen.fill({ 菜单名称: '新增', 状态: '停用' });
    await screen.click('搜索');
    expect(query()).toEqual({ menuName: '新增', status: '1' });
    expect(names(screen)).toEqual(['用户新增']);

    await screen.click('重置');
    expect(query()).toEqual({});

    await screen.fill({ 菜单名称: 'x' });
    await screen.field('菜单名称').enter();
    expect(query()).toEqual({ menuName: 'x' });
  });

  it('选择的条件可以清空', async () => {
    await expectFiltersClear(await openPage(), 'GET /system/menu/list', { 状态: ['停用', 'status'] });
  });

  it('查询失败后可以继续操作；可以隐藏查询条件', async () => {
    const screen = await openPage();
    await expectListRecovers(screen, 'GET /system/menu/list');

    await screen.click('隐藏搜索');
    expect(screen.has('搜索')).toBe(false);
  });

  describe('刷新后展开的层级', () => {
    it('显示新增的下级', async () => {
      const screen = await openPage();
      await expandAll(screen);
      backend.on(
        'GET /system/menu/list',
        ok([...all, { ...addUser, menuId: 1002, menuName: '用户导出' }, { ...userMenu, menuId: 101, menuName: '角色管理' }])
      );

      await screen.click('刷新');

      expect(names(screen)).toEqual(['系统管理', '用户管理', '用户新增', '用户导出', '角色管理']);
    });

    it('最后一个下级被删除后，上级不再能展开', async () => {
      const screen = await openPage();
      await expandAll(screen);
      backend.on('GET /system/menu/list', ok([system, userMenu]));

      await screen.click('刷新');

      expect(names(screen)).toEqual(['系统管理', '用户管理']);
      expect(screen.find('.ant-table-row-level-1 .ant-table-row-expand-icon:not(.ant-table-row-expand-icon-spaced)')).toBeUndefined();
    });

    it('已收起的菜单保持收起，再次展开时显示最新的下级', async () => {
      const screen = await openPage();
      await screen.row('系统管理').expand();
      await screen.row('系统管理').expand();
      backend.on('GET /system/menu/list', ok([system, { ...userMenu, menuName: '账号管理' }]));

      await screen.click('刷新');
      expect(names(screen)).toEqual(['系统管理']);
      await screen.row('系统管理').expand();

      expect(names(screen)).toEqual(['系统管理', '账号管理']);
    });
  });

  describe('新增', () => {
    const openForm = async () => {
      const screen = await openPage();
      await screen.click('新增');
      return { screen, form: screen.dialog() };
    };
    beforeEach(() => backend.on('POST /system/menu'));

    it('默认新增最上级的目录', async () => {
      const { screen, form } = await openForm();
      expect(form.title).toBe('新增菜单');
      expect(form.values('上级菜单', '菜单类型', '显示排序', '是否外链', '显示状态', '菜单状态')).toEqual({
        上级菜单: '主类目',
        菜单类型: '目录',
        显示排序: '1',
        是否外链: '否',
        显示状态: '显示',
        菜单状态: '正常'
      });
      expect(await form.field('上级菜单').options()).toEqual(['主类目', '系统管理', '用户管理', '用户新增']);

      await form.fill({ 菜单名称: '报表', 显示排序: 9, 路由地址: 'report', 图标: 'chart', 菜单状态: '停用' });
      backend.forget();
      await form.click('确定');

      expect(backend.last('POST /system/menu').body).toEqual({
        parentId: 0,
        menuName: '报表',
        menuType: 'M',
        orderNum: 9,
        path: 'report',
        component: '',
        queryParam: '',
        perms: '',
        icon: 'chart',
        isFrame: '1',
        isCache: '0',
        visible: '0',
        status: '1',
        remark: ''
      });
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/menu/list')).toHaveLength(1);
    });

    it('三种类型各有自己的内容', async () => {
      const { form } = await openForm();
      const common = ['上级菜单', '菜单类型', '菜单名称', '显示排序', '菜单状态'];
      expect(form.labels().sort()).toEqual([...common, '图标', '是否外链', '路由地址', '显示状态'].sort());

      await form.fill({ 菜单类型: '菜单' });
      expect(form.labels().sort()).toEqual(
        [...common, '图标', '是否外链', '路由地址', '组件路径', '权限字符', '路由参数', '是否缓存', '显示状态'].sort()
      );

      await form.fill({ 菜单类型: '按钮' });
      expect(form.labels().sort()).toEqual([...common, '权限字符'].sort());
    });

    it('新增隐藏的菜单时可以填写激活路由', async () => {
      const screen = await openPage();
      await screen.row('系统管理').click('新增');
      const form = screen.dialog();
      expect(form.field('上级菜单').value()).toBe('系统管理');
      expect(form.hasField('激活路由')).toBe(false);

      await form.fill({ 菜单类型: '菜单', 显示状态: '隐藏' });
      await form.fill({
        菜单名称: '分配角色',
        路由地址: 'user-auth/role/:userId',
        组件路径: 'system/user/authRole',
        权限字符: 'system:user:edit',
        路由参数: '{"id":1}',
        是否缓存: '不缓存',
        是否外链: '是',
        激活路由: '/system/user'
      });
      await form.click('确定');

      expect(backend.last('POST /system/menu').body).toMatchObject({
        parentId: 1,
        menuType: 'C',
        component: 'system/user/authRole',
        perms: 'system:user:edit',
        queryParam: '{"id":1}',
        isCache: '1',
        isFrame: '0',
        visible: '1',
        remark: '/system/user'
      });
    });

    it('必填项为空时提示；按钮不需要路由地址', async () => {
      const { form } = await openForm();
      await form.field('显示排序').fill('');
      backend.forget();

      await form.click('确定');
      expect(await form.errors()).toEqual({ 菜单名称: '菜单名称不能为空', 显示排序: '菜单顺序不能为空', 路由地址: '路由地址不能为空' });
      expect(backend.calls()).toEqual([]);

      await form.fill({ 上级菜单: '用户管理', 菜单类型: '按钮', 菜单名称: '用户导入', 显示排序: 1, 权限字符: 'system:user:import' });
      await form.click('确定');
      expect(backend.last('POST /system/menu').body).toMatchObject({ parentId: 100, menuType: 'F', perms: 'system:user:import' });
    });

    it.each(['id=1', '[1]', '"1"', '1', 'null'])('路由参数 %s 不是 JSON 对象时提示，不提交', async (query) => {
      const { form } = await openForm();
      await form.fill({ 菜单类型: '菜单', 菜单名称: '用户详情', 显示排序: 1, 路由地址: 'detail', 路由参数: query });

      await form.click('确定');

      expect(await form.errors()).toEqual({ 路由参数: '路由参数必须是 JSON 对象，如 {"id": 1}' });
      expect(backend.calls('POST /system/menu')).toEqual([]);

      await form.fill({ 路由参数: '{"id": 1}' });
      await form.click('确定');
      expect(backend.last('POST /system/menu').body).toMatchObject({ queryParam: '{"id": 1}' });
    });

    it('超过长度时提示或不能继续输入', async () => {
      const { form } = await openForm();
      await form.fill({ 菜单类型: '菜单', 显示状态: '隐藏' });

      await expectLimits(form, {
        菜单名称: [50, '菜单名称长度不能超过50个字符'],
        路由地址: [200, '路由地址长度不能超过200个字符'],
        组件路径: [255, '组件路径长度不能超过255个字符'],
        激活路由: [500, '激活路由长度不能超过500个字符']
      });
      expect([form.field('权限字符').limit, form.field('路由参数').limit]).toEqual([100, 255]);
    });

    it('保存期间不能重复提交，网络中断后可以再次保存', async () => {
      const { form } = await openForm();
      await form.fill({ 菜单名称: '报表', 路由地址: 'report' });

      await expectSavesOnce(form, 'POST /system/menu');
    });

    it('再次打开表单时不显示上次的校验提示', async () => {
      await expectErrorsCleared(await openPage());
    });
  });

  describe('修改', () => {
    beforeEach(() => backend.on('PUT /system/menu'));

    it('显示原有内容，保存修改后的内容', async () => {
      const screen = await openPage();
      await expandAll(screen);
      await screen.row('用户管理').click('修改');
      const form = screen.dialog();
      expect(form.title).toBe('修改菜单');
      expect(form.values('上级菜单', '菜单类型', '菜单名称', '路由地址', '组件路径', '权限字符', '是否缓存')).toEqual({
        上级菜单: '系统管理',
        菜单类型: '菜单',
        菜单名称: '用户管理',
        路由地址: 'user',
        组件路径: 'system/user/index',
        权限字符: 'system:user:list',
        是否缓存: '缓存'
      });

      await form.fill({ 菜单名称: '账号管理' });
      await form.click('确定');

      const { createTime: _createTime, ...rest } = userMenu;
      expect(backend.last('PUT /system/menu').body).toEqual({ ...rest, menuName: '账号管理' });
      expect(messages()).toEqual(['操作成功']);
    });

    it.each(['取消', '关闭'])('%s修改后再新增，新增表单是空白的；取消不保存', async (way) => {
      const screen = await openPage();
      await screen.row('系统管理').click('修改');
      await (way === '取消' ? screen.dialog().click('取消') : screen.dialog().close());
      expect(screen.hasDialog()).toBe(false);

      await screen.click('新增');

      expect(screen.dialog().values('上级菜单', '菜单名称', '路由地址')).toEqual({ 上级菜单: '主类目', 菜单名称: '', 路由地址: '' });
      expect(backend.calls('PUT /system/menu')).toHaveLength(0);
    });
  });

  describe('删除', () => {
    it('确认后删除并刷新列表', async () => {
      backend.on('DELETE /system/menu/:id');
      const screen = await openPage();
      await screen.row('系统管理').click('删除');
      expect(confirmation()).toBe('是否确认删除名称为 "系统管理" 的数据项？');
      expect(backend.calls()).toEqual([]);

      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /system/menu/1', 'GET /system/menu/list']);
      expect(messages()).toEqual(['删除成功']);
    });

    it('取消确认时不删除，后端拒绝时显示原因', async () => {
      const screen = await openPage();
      await screen.row('系统管理').click('删除');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      backend.on('DELETE /system/menu/:id', fail('存在子菜单,不允许删除', 601));
      await screen.row('系统管理').click('删除');
      await confirm();

      expect(messages()).toEqual(['存在子菜单,不允许删除']);
    });
  });

  describe('级联删除', () => {
    beforeEach(() => backend.on('GET /system/menu/list', ok([...all, { ...system, menuId: 2, menuName: '系统监控' }])));
    const openDialog = async () => {
      const screen = await openPage();
      await screen.click('级联删除');
      backend.forget();
      return { screen, dialog: screen.dialog() };
    };

    it('删除勾选的菜单及其全部下级', async () => {
      backend.on('DELETE /system/menu/cascade/:ids');
      const { screen, dialog } = await openDialog();
      expect(dialog.title).toBe('级联删除菜单');
      expect(dialog.nodes()).toEqual(['系统管理', '用户管理', '用户新增', '系统监控']);

      await dialog.checkNode('系统管理');
      await dialog.click('确定');

      expect(backend.last('DELETE /system/menu/cascade/:ids').path).toBe('/system/menu/cascade/1,100,1001');
      expect(messages()).toEqual(['删除成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/menu/list')).toHaveLength(1);
    });

    it('没有勾选时提示', async () => {
      const { screen, dialog } = await openDialog();

      await dialog.click('确定');

      expect(messages()).toEqual(['请选择要删除的菜单']);
      expect(screen.hasDialog()).toBe(true);
      expect(backend.calls()).toEqual([]);
    });

    it('失败后可以重试，取消后不删除', async () => {
      backend.on('DELETE /system/menu/cascade/:ids', fail('菜单已分配,不允许删除'));
      const { screen, dialog } = await openDialog();
      await dialog.checkNode('系统管理');
      await dialog.click('确定');
      expect(messages()).toEqual(['菜单已分配,不允许删除']);
      expect(screen.hasDialog()).toBe(true);
      expect(dialog.isDisabled('确定')).toBe(false);

      await dialog.click('取消');

      expect(screen.hasDialog()).toBe(false);
      expect(screen.isDisabled('级联删除')).toBe(false);

      // 再次打开时不保留上次的勾选
      await screen.click('级联删除');
      await screen.dialog().click('确定');
      expect(messages().at(-1)).toBe('请选择要删除的菜单');
      await screen.dialog().close();
      expect(screen.hasDialog()).toBe(false);
    });

    it('删除期间不能重复提交，网络中断后可以再次删除', async () => {
      const { dialog } = await openDialog();
      await dialog.checkNode('系统管理');

      await expectSavesOnce(dialog, 'DELETE /system/menu/cascade/:ids');
    });
  });
});
