import { serveSession, startApp, type Session } from './app';
import { backend, ok, page } from './backend';
import { Screen, settle } from './screen';

/** 菜单接口返回的一项，默认值与后端 RouterVo 一致。 */
export const menu = (name: string, path: string, component: string, title: string, more: object = {}) => ({
  name,
  path,
  component,
  hidden: false,
  query: '',
  meta: { title, icon: 'system', noCache: false },
  children: undefined as { meta: object }[] | undefined,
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

const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
const fire = async (element: Element, type: string, init: MouseEventInit = {}) => {
  element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
  await settle();
};
const byText = (selector: string, name: string) => {
  const found = [...document.querySelectorAll<HTMLElement>(selector)];
  const element = found.find((item) => text(item) === name);
  if (!element) throw new Error(`没有“${name}”，现有：${found.map(text).join('、')}`);
  return element;
};

/** 页面顶部的标签页。 */
export const tabs = {
  all: () => [...document.querySelectorAll('.tags-view-item')].map(text),
  active: () => text(document.querySelector('.tags-view-item.active')),
  find: (title: string) => byText('.tags-view-item', title),
  select: (title: string) => fire(tabs.find(title), 'click'),
  /** 标签页上的关闭图标；固定的标签页没有。 */
  closeIcon: (title: string) => tabs.find(title).querySelector('.el-icon-close'),
  close: (title: string) => fire(tabs.closeIcon(title)!, 'click'),
  middleClick: (title: string) => fire(tabs.find(title), 'mouseup', { button: 1 }),
  /** 打开右键菜单，返回其中的操作。 */
  async menu(title: string, clientX = 0) {
    await fire(tabs.find(title), 'contextmenu', { clientX, clientY: 60 });
    return tabs.menuItems();
  },
  menuItems: () => [...document.querySelectorAll('.contextmenu li')].map(text),
  async choose(title: string, action: string) {
    await tabs.menu(title);
    await fire(byText('.contextmenu li', action), 'click');
  }
};

/** 左侧菜单。 */
export const sidebar = {
  element: () => document.querySelector<HTMLElement>('.sidebar-container'),
  /** 各级菜单的文字；下级菜单在数组中。 */
  tree(root: Element = sidebar.element()!.querySelector('.el-menu')!): unknown[] {
    const nodes = [...root.querySelectorAll('.el-sub-menu, .el-menu-item')].filter((node) => node.parentElement!.closest('.el-menu') === root);
    return nodes.map((node) =>
      node.matches('.el-sub-menu') ? [text(node.querySelector('.el-sub-menu__title')), ...sidebar.tree(node.querySelector('.el-menu')!)] : text(node)
    );
  },
  active: () => text(document.querySelector('.sidebar-container .el-menu-item.is-active')),
  find: (title: string) => byText('.sidebar-container .el-menu-item', title),
  /** 展开或折叠目录。 */
  toggle: (title: string) => fire(byText('.sidebar-container .el-sub-menu__title', title), 'click'),
  /** 依次展开目录并点击最后一项。 */
  async open(...path: string[]) {
    for (const title of path.slice(0, -1)) {
      const entry = byText('.sidebar-container .el-sub-menu__title', title);
      if (!entry.parentElement!.matches('.is-opened')) await fire(entry, 'click');
    }
    await fire(sidebar.find(path.at(-1)!), 'click');
  }
};

/** 面包屑的文字；可以点击的一级带有“>”。 */
export const crumbs = () =>
  [...document.querySelectorAll('.app-breadcrumb .el-breadcrumb__inner')].map((item) => text(item) + (item.querySelector('a') ? '>' : ''));

/** 点击指定选择器中文字相同的元素。 */
export const pressText = (selector: string, name: string) => fire(byText(selector, name), 'click');
