import { currentPath, serveSession, startApp } from '../../support/app';
import { backend, ok, page } from '../../support/backend';
import { messages } from '../../support/screen';
import { directory, menu } from '../../support/shell';

const post = () => menu('Post', 'post', 'system/post/index', '岗位管理');
const openWith = (menus: unknown[], at: string) => {
  serveSession({ menus });
  return startApp(at);
};

describe('动态菜单与路由', () => {
  beforeEach(() => {
    backend
      .on('GET /system/message/list', page([]))
      .on('GET /system/message/unread-count', ok(0))
      .on('GET /system/post/list', page([]))
      .on('GET /system/post/deptTree', ok([]));
  });

  it('访问目录时进入第一个子菜单', async () => {
    const docs = { ...directory('Docs', '/docs', '文档', [post(), menu('Notice', 'notice', 'system/notice/index', '通知')]), component: undefined };

    await openWith([docs], '/docs');

    expect(currentPath()).toBe('/docs/post');
  });

  it.each(['/system/org/post', '/system/org'])('多级目录下的页面和中间目录 %s 都能打开', async (at) => {
    const menus = [directory('System', '/system', '系统管理', [menu('Org', 'org', 'ParentView', '组织', { children: [post()] })])];

    const screen = await openWith(menus, at);

    expect(currentPath()).toBe('/system/org/post');
    expect(screen.has('新增')).toBe(true);
  });

  it('三级目录逐层拼接地址', async () => {
    const inner = menu('Inner', 'inner', 'ParentView', '内层', { children: [post()] });
    const menus = [directory('System', '/system', '系统管理', [menu('Org', 'org', 'ParentView', '组织', { children: [inner] })])];

    await openWith(menus, '/system/org/inner');

    expect(currentPath()).toBe('/system/org/inner/post');
  });

  it('访问一级目录时同样进入第一个子菜单', async () => {
    await openWith([directory('System', '/system', '系统管理', [post()])], '/system');

    expect(currentPath()).toBe('/system/post');
  });

  it('前端没有对应页面的菜单显示 404，不影响其他菜单', async () => {
    const menus = [directory('System', '/system', '系统管理', [post(), menu('Lost', 'lost', 'system/lost/index', '缺失页面')])];

    const lost = await openWith(menus, '/system/lost');
    expect(lost.text()).toContain('404');
    const screen = await openWith(menus, '/system/post');

    expect(screen.has('新增')).toBe(true);
    expect(screen.text()).toContain('缺失页面');
  });

  it.each([
    ['名称', menu('Post', 'post2', 'system/post/index', '岗位副本'), '重复路由名称: Post'],
    ['地址', menu('Post2', 'post', 'system/post/index', '岗位副本'), '重复路由路径: /system/post']
  ])('菜单%s重复时提示原因，但仍可使用系统', async (_kind, duplicate, reason) => {
    const screen = await openWith([directory('System', '/system', '系统管理', [post(), duplicate])], '/system/post');

    expect(messages()).toEqual(['菜单路由冲突']);
    expect(document.querySelector('.ant-notification')!.textContent).toContain(reason);
    expect(screen.has('新增')).toBe(true);
  });

  it('没有名称的菜单不算重名', async () => {
    const children = [menu('', 'post', 'system/post/index', '岗位管理'), menu('', 'role', 'system/role/index', '角色管理')];

    await openWith([directory('System', '/system', '系统管理', children)], '/index');

    expect(messages()).toEqual([]);
  });

  it('没有重复时不提示', async () => {
    await openWith([directory('System', '/system', '系统管理', [post()])], '/index');

    expect(messages()).toEqual([]);
  });

  it('菜单应答不是列表时停止并说明原因', async () => {
    serveSession();
    backend.on('GET /system/menu/getRouters', ok({}));

    const screen = await startApp('/index');

    expect(screen.text()).toContain('路由响应 data 必须是数组');
  });
});
