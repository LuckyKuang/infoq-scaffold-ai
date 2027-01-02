import { ConfigProvider } from 'antd';
import { type ComponentType, type ReactNode, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BrowserRouter, type NavigateFunction, Route, Routes, useNavigate } from 'react-router-dom';
import type { StoreApi } from 'zustand';
import App from '@/App';
import { RouterEffects } from '@/router/AppRouter';
import RootProviders from '@/RootProviders';
import { clearBrowserSessionCsrf } from '@/api/browser-session';
import useDictOptions, { clearDictCache } from '@/hooks/useDictOptions';
import i18n, { getLanguage } from '@/lang';
import { readPreferences, useAppStore } from '@/store/modules/app';
import { useNoticeStore } from '@/store/modules/notice';
import { usePermissionStore } from '@/store/modules/permission';
import { readLayoutSettings, useSettingsStore } from '@/store/modules/settings';
import { useTagsViewStore } from '@/store/modules/tagsView';
import { useUserStore } from '@/store/modules/user';
import { setToken } from '@/utils/auth';
import { backend, fail, ok } from './backend';
import { Screen, settle } from './screen';

export const warnings: string[] = [];
let root: Root | undefined;
let navigate: NavigateFunction | undefined;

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
/** 与 src/config/runtime.ts 的默认值一致。 */
export const CLIENT_ID = 'e5cd7e4891bf95d1d19206ce24a7b32e';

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

const show = async (content: ReactNode) => {
  serveDictionaries();
  root = createRoot(document.body.appendChild(document.createElement('div')));
  // jsdom 不播放动画，关闭后弹窗等立即进入最终状态
  root.render(
    <ConfigProvider theme={{ token: { motion: false } }}>
      <RootProviders>{content}</RootProviders>
    </ConfigProvider>
  );
  await settle();
  return new Screen(() => document.body);
};

function Navigator() {
  const go = useNavigate();
  useEffect(() => void (navigate = go), [go]);
  return null;
}

/** 用生产环境的主题、语言、提示和状态管理单独打开一个页面。 */
export const open = async (Page: ComponentType<any>, options: OpenOptions = {}): Promise<Screen> => {
  await closeApp();
  const { permissions = ['*:*:*'], roles = ['superadmin'], userId = 1, at = '/page', route } = options;
  if (permissions) {
    setToken(TOKEN);
    useUserStore.setState({ token: TOKEN, permissions, roles, userId, sessionState: 'authenticated', bootstrapReady: true });
  }
  window.history.replaceState(null, '', at);
  return show(
    <BrowserRouter>
      <RouterEffects />
      <Navigator />
      <Routes>
        <Route path={route ?? at.split(/[?#]/)[0]} element={<Page {...options.props} />} />
        <Route path="*" element={null} />
      </Routes>
    </BrowserRouter>
  );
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
  await closeApp();
  // 与刷新浏览器一致，重新读取保存的语言、尺寸、侧栏和布局设置
  useAppStore.setState(readPreferences());
  useSettingsStore.setState(readLayoutSettings());
  await i18n.changeLanguage(getLanguage());
  window.history.replaceState(null, '', at);
  return show(<App />);
};

const stores = [useAppStore, useNoticeStore, usePermissionStore, useSettingsStore, useTagsViewStore, useUserStore] as unknown as StoreApi<object>[];

export const closeApp = async () => {
  if (root) {
    root.unmount();
    root = undefined;
    await settle();
    document.body.innerHTML = '';
  }
  // 使进行中的登录和恢复失效，并断开长连接
  useUserStore.getState().invalidateSession();
  for (const store of stores) store.setState(store.getInitialState(), true);
  clearBrowserSessionCsrf();
  clearDictCache();
  if (i18n.language !== 'zh_CN') await i18n.changeLanguage('zh_CN');
};

function DictionaryReader({ type }: { type: string }) {
  useDictOptions(type);
  return null;
}

/** 像其他页面那样使用一个字典，返回它是否需要重新读取。 */
export const readDictionary = async (type: string) => {
  const requests = () => backend.calls(`GET /system/dict/data/type/${type}`).length;
  const before = requests();
  const reader = createRoot(document.createElement('div'));
  reader.render(<DictionaryReader type={type} />);
  await settle();
  reader.unmount();
  return requests() > before ? '重新读取' : '使用缓存';
};

/** 当前地址，包含查询参数。 */
export const currentPath = () => window.location.pathname + window.location.search + window.location.hash;

/** 像点击链接一样前往另一个地址；只用于 open 打开的页面。 */
export const go = async (to: string) => {
  await navigate!(to);
  await settle();
};
