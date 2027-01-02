import { serveSession, startApp, type Session } from './app';
import { backend, ok, page } from './backend';
import type { Screen } from './screen';

/** 菜单接口返回的一项，默认值与后端 RouterVo 一致。 */
export const menu = (name: string, path: string, component: string, title: string, more: object = {}) => ({
  name,
  path,
  component,
  hidden: false,
  query: '',
  meta: { title, icon: 'system', noCache: false },
  ...more
});
/** 有下级菜单的一级目录。 */
export const directory = (name: string, path: string, title: string, children: unknown[], more: object = {}) =>
  menu(name, path, 'Layout', title, { redirect: 'noRedirect', alwaysShow: true, children, ...more });
/** 不在菜单中显示的详情页，打开时突出显示它所属的菜单。 */
const detail = (name: string, path: string, component: string, title: string, activeMenu: string) =>
  menu(name, path, component, title, { hidden: true, meta: { title, icon: '#', noCache: true, activeMenu } });

/** 与初始化 SQL 结构一致的菜单，另加外部链接、内嵌网页和一级页面各一个。 */
export const menus = [
  directory('System', '/system', '系统管理', [
    menu('Role', 'role', 'system/role/index', '角色管理', { meta: { title: '角色管理', icon: 'peoples', noCache: false } }),
    menu('Post', 'post', 'system/post/index', '岗位管理'),
    menu('Log', 'log', 'ParentView', '日志管理', {
      redirect: 'noRedirect',
      alwaysShow: true,
      children: [menu('LoginInfo', 'loginInfo', 'monitor/loginInfo/index', '登录日志')]
    }),
    detail('AuthUser', 'role-auth/user/:roleId', 'system/role/authUser', '分配用户', '/system/role')
  ]),
  directory('Monitor', '/monitor', '系统监控', [menu('Server', 'server', 'monitor/server/index', '服务监控')]),
  menu('Site', 'https://example.com', 'Layout', '项目官方网站', { meta: { title: '项目官方网站', icon: 'guide', link: 'https://example.com' } }),
  menu('', '/', 'Layout', '帮助', {
    children: [menu('Help', 'help/example/com', 'InnerLink', '帮助', { meta: { title: '帮助', icon: 'guide', link: 'https://help.example.com' } })]
  }),
  menu('', '/', 'Layout', '', { meta: null, children: [menu('About', 'about', 'monitor/online/index', '关于')] })
];

const server = {
  cpu: { cpuNum: 8, used: 1, sys: 1, wait: 0, free: 98 },
  mem: { total: 16, used: 1, free: 15, usage: 6 },
  jvm: { total: 512, max: 1024, used: 1, free: 511, usage: 1, name: 'OpenJDK', version: '25', startTime: '', runTime: '' },
  sys: { osName: 'Linux', osArch: 'amd64' },
  sysFiles: []
};

/** 登录后打开整个应用。 */
export const openShell = (at = '/index', { unread = 0, ...session }: Session & { unread?: number } = {}): Promise<Screen> => {
  serveSession({ menus, ...session });
  backend
    .on('GET /system/message/list', page([]))
    .on('GET /system/message/unread-count', ok(unread))
    .on('GET /system/role/list', page([]))
    .on('GET /system/role/authUser/allocatedList', page([]))
    .on('GET /system/post/list', page([]))
    .on('GET /system/post/deptTree', ok([]))
    .on('GET /monitor/loginInfo/list', page([]))
    .on('GET /monitor/online/list', page([]))
    .on('GET /monitor/server', ok(server));
  return startApp(at);
};
