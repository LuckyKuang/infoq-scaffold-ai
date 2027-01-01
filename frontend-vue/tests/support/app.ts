import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia';
import type { Component } from 'vue';
import type { RouteRecordRaw } from 'vue-router';
import App from '@/App.vue';
import { clearBrowserSessionCsrf } from '@/api/login';
import directive from '@/directive';
import i18n from '@/lang/index';
import plugins from '@/plugins/index';
import ElementIcons from '@/plugins/svgicon';
import router from '@/router';
import { usePermissionStore } from '@/store/modules/permission';
import { useUserStore } from '@/store/modules/user';
import { removeToken, setToken } from '@/utils/auth';
import { backend, fail, ok } from './backend';
import { Screen, settle } from './screen';

export const warnings: string[] = [];
let wrapper: VueWrapper | undefined;
let pinia: Pinia | undefined;
let removeRoute: (() => void) | undefined;

export interface OpenOptions {
  /** 当前用户的权限标识；默认拥有全部权限。传 null 表示没有登录。 */
  permissions?: string[] | null;
  roles?: string[];
  userId?: string | number;
  /** 当前地址；页面需要路径参数时用 route 声明匹配规则。 */
  at?: string;
  route?: string;
  props?: Record<string, unknown>;
}

export const TOKEN = 'current-token';
/** 与 .env.test 一致。 */
export const CLIENT_ID = 'test-client-id';

/** 数据字典：类型到“文字=值”，与初始化 SQL 一致。 */
export const dictionaries: Record<string, Record<string, string>> = {
  sys_normal_disable: { 正常: '0', 停用: '1' },
  sys_user_sex: { 男: '0', 女: '1', 未知: '2' },
  sys_show_hide: { 显示: '0', 隐藏: '1' },
  sys_yes_no: { 是: 'Y', 否: 'N' },
  sys_common_status: { 成功: '0', 失败: '1' },
  sys_notice_type: { 通知: '1', 公告: '2' },
  sys_notice_status: { 正常: '0', 关闭: '1' },
  sys_oper_type: { 新增: '1', 修改: '2', 删除: '3', 授权: '4', 导出: '5', 导入: '6', 强退: '7', 生成代码: '8', 清空数据: '9', 其他: '0' },
  sys_grant_type: { 密码认证: 'password', 邮件认证: 'email', 小程序认证: 'xcx' },
  sys_device_type: { PC: 'pc', 安卓: 'android', iOS: 'ios', 小程序: 'weapp' },
  sys_job_group: { 系统任务: 'SYSTEM', 业务任务: 'BUSINESS' },
  sys_job_status: { 正常: '0', 暂停: '1' },
  sys_job_misfire_policy: { 默认策略: '0', 忽略错过: '1', 立即补跑: '2', 跳过本次: '3' },
  sys_job_concurrent: { 允许并发: '0', 禁止并发: '1' },
  sys_invite_code_status: { 未使用: '0', 已使用: '1', 已作废: '2', 已过期: '3' }
};

const serveDictionaries = () => {
  for (const [type, items] of Object.entries(dictionaries)) {
    const rows = Object.entries(items).map(([dictLabel, dictValue]) => ({ dictLabel, dictValue, listClass: 'primary', cssClass: '' }));
    backend.on(`GET /system/dict/data/type/${type}`, ok(rows));
  }
};

const show = async (page: Component, props?: Record<string, unknown>) => {
  serveDictionaries();
  wrapper = mount(page, {
    attachTo: document.body,
    props,
    global: {
      plugins: [pinia!, router, i18n, ElementIcons, plugins, { install: directive }],
      config: {
        warnHandler: (message, _instance, trace) => {
          // 请求失败或取消确认会让事件处理函数以异常结束；真正没有处理的错误由 vitest.config.ts 判定
          if (!message.startsWith('Unhandled error during execution of')) warnings.push(`${message} ${trace.split('\n')[0]}`);
        }
      }
    }
  });
  await settle();
  return new Screen(() => document.body);
};

const freshStores = () => {
  closeApp();
  pinia = createPinia();
  setActivePinia(pinia);
};

/** 用生产环境的插件、指令、路由和状态管理单独打开一个页面。 */
export const open = async (page: Component, options: OpenOptions = {}): Promise<Screen> => {
  freshStores();
  const { permissions = ['*:*:*'], roles = ['superadmin'], userId = 1, at = '/page' } = options;
  if (permissions) {
    setToken(TOKEN);
    Object.assign(useUserStore(), { permissions, roles, userId, bootstrapState: 'authenticated', profileLoaded: true });
  }
  const path = options.route ?? at.split('?')[0];
  if (!router.getRoutes().some((route) => route.path === path)) {
    removeRoute = router.addRoute({ path, component: { render: () => null } } as RouteRecordRaw);
  }
  await router.replace(at);
  return show(page, options.props);
};

/** 当前浏览器会话中的用户；传 null 表示没有会话。 */
export interface Session {
  permissions?: string[];
  roles?: string[];
  menus?: unknown[];
  user?: Record<string, unknown>;
}

/** 登记会话接口：恢复、绑定、用户信息和菜单。 */
export const serveSession = (session: Session | null = {}) => {
  const data = { access_token: TOKEN, client_id: CLIENT_ID, expire_in: 3600 };
  backend
    .on('GET /auth/browser-session/csrf', ok({ token: 'csrf-token', headerName: 'X-XSRF-TOKEN' }))
    .on('POST /auth/browser-session', session ? ok(data) : fail('没有会话', 401))
    .on('PUT /auth/browser-session')
    .on('DELETE /auth/browser-session')
    .on('POST /auth/logout')
    .on('GET /system/user/getInfo', () =>
      ok({
        user: { userId: 1, userName: 'admin', nickName: '管理员', avatar: '', ...session?.user },
        roles: session?.roles ?? ['superadmin'],
        permissions: session?.permissions ?? ['*:*:*']
      })
    )
    .on('GET /system/menu/getRouters', () => ok(session?.menus ?? []));
};

/** 从指定地址打开整个应用，经过真实的路由守卫和会话恢复。 */
export const startApp = async (at: string): Promise<Screen> => {
  freshStores();
  await import('@/permission');
  // 公开地址不恢复会话，借一个空白的公开页面离开上一个用例的地址
  removeRoute = router.addRoute({ path: '/register-blank', component: { render: () => null } });
  await router.replace('/register-blank');
  void router.push(at).catch(() => undefined);
  return show(App);
};

export const closeApp = () => {
  wrapper?.unmount();
  wrapper = undefined;
  removeRoute?.();
  removeRoute = undefined;
  if (pinia) {
    usePermissionStore().resetRoutes();
    disposePinia(pinia);
  }
  pinia = undefined;
  removeToken();
  clearBrowserSessionCsrf();
  i18n.global.locale.value = 'zh_CN';
};

/** 当前地址，包含查询参数。 */
export const currentPath = () => router.currentRoute.value.fullPath;

export { router };
