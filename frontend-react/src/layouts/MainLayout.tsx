import { runtimeConfig } from '@/config/runtime';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Avatar, Breadcrumb, Button, Dropdown, Layout, Menu, theme } from 'antd';
import { CaretDownOutlined, MenuFoldOutlined, MenuUnfoldOutlined, UserOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { AppRoute } from '@/types/router';
import { findMenuChain, resolveAddress } from '@/router/route-transform';
import { useAppStore } from '@/store/modules/app';
import { usePermissionStore } from '@/store/modules/permission';
import { useSettingsStore } from '@/store/modules/settings';
import { useTagsViewStore } from '@/store/modules/tagsView';
import { useUserStore } from '@/store/modules/user';
import useOpenMenu from '@/hooks/useOpenMenu';
import InfoQGit from '@/components/InfoQGit';
import NoticeBell from '@/components/NoticeBell';
import LangSelect from '@/components/LangSelect';
import ScreenFull from '@/components/ScreenFull';
import SearchMenu from '@/components/SearchMenu';
import SizeSelect from '@/components/SizeSelect';
import TopNav from '@/components/TopNav';
import SettingsDrawer from '@/layouts/SettingsDrawer';
import TagsViewBar from '@/layouts/TagsViewBar';
import KeepAliveView from '@/layouts/KeepAliveView';
import MenuIcon from '@/components/MenuIcon';
import logo from '@/assets/logo/logo.png';

const { Header, Sider, Content } = Layout;

const HOME_PATH = '/index';
/** 窄于该宽度时，侧栏默认收起，展开后浮在内容上方。 */
const DESKTOP_WIDTH = 992;

/** 可以显示的菜单；地址重复的已提示管理员修正，只显示第一个。 */
const visibleMenus = (menus: AppRoute[]) =>
  menus.filter((menu, index) => !menu.hidden && menus.findIndex((item) => item.path === menu.path) === index);

type MenuItem = { key: string; label?: string; icon: ReactNode; children?: MenuItem[] };

const toMenuItems = (menus: AppRoute[]): MenuItem[] =>
  visibleMenus(menus).map(({ path, meta, children = [] }) => {
    const items = toMenuItems(children);
    return { key: path, label: meta?.title, icon: <MenuIcon iconClass={meta?.icon} />, children: items.length ? items : undefined };
  });

export default function MainLayout() {
  const navigate = useNavigate();
  const openMenu = useOpenMenu();
  const { pathname, search, key: visit } = useLocation();
  const { t } = useTranslation();

  const sidebarOpened = useAppStore((state) => state.sidebarOpened);
  const isMobile = useAppStore((state) => state.device === 'mobile');
  const toggleSideBar = useAppStore((state) => state.toggleSideBar);

  const menus = usePermissionStore((state) => state.menus);
  const home = usePermissionStore((state) => state.pages[HOME_PATH]);
  const page = usePermissionStore((state) => state.getPage(pathname));
  const addView = useTagsViewStore((state) => state.addView);
  const avatar = useUserStore((state) => state.avatar);
  const logout = useUserStore((state) => state.logout);

  const { topNav, tagsView, fixedHeader, sideTheme, dark, theme: themeColor, sidebarLogo, dynamicTitle } = useSettingsStore();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const activePath = resolveAddress(pathname);

  const {
    token: { colorBgContainer, colorBgLayout, colorBorderSecondary, colorText, colorTextLightSolid, colorTextSecondary }
  } = theme.useToken();

  // 详情页突出显示它所属的菜单
  const menuPath = page?.meta?.activeMenu ?? page?.path ?? '';
  const chain = useMemo(() => findMenuChain(menus, menuPath), [menus, menuPath]);
  const crumbs = [...new Set([home, ...chain, page])].filter((item) => item !== undefined);

  // 顶部导航中选择的目录只切换侧栏，进入其他页面后重新跟随当前页面
  const [selected, setSelected] = useState<{ top: string; visit: string }>();
  const topPath = selected?.visit === visit ? selected.top : chain[0]?.path;
  const items = useMemo(() => toMenuItems(topNav ? (menus.find((menu) => menu.path === topPath)?.children ?? []) : menus), [menus, topNav, topPath]);
  const hideSidebar = items.length === 0;

  const [openKeys, setOpenKeys] = useState<string[]>([]);
  useEffect(() => {
    setOpenKeys(chain.slice(0, -1).map((menu) => menu.path));
  }, [chain]);

  // 只在跨过宽度界限时切换，不影响用户手动展开或收起
  useEffect(() => {
    const checkDevice = () => {
      const current = window.innerWidth < DESKTOP_WIDTH ? 'mobile' : 'desktop';
      const { device, setDevice } = useAppStore.getState();
      if (current !== device) setDevice(current);
    };
    checkDevice();
    window.addEventListener('resize', checkDevice);
    return () => window.removeEventListener('resize', checkDevice);
  }, []);

  const title = page?.meta?.title;
  useEffect(() => {
    document.title = dynamicTitle && title ? `${title} - ${runtimeConfig.title}` : runtimeConfig.title;
  }, [title, dynamicTitle]);

  useEffect(() => {
    addView({ path: HOME_PATH, fullPath: HOME_PATH, title: home.meta!.title!, icon: home.meta!.icon, affix: true });
  }, [addView, home]);

  useEffect(() => {
    // 目录会自动进入其中的页面，菜单中没有的地址显示 404，都不需要标签页
    if (!page || page.children?.length) return;
    addView({ path: activePath, fullPath: activePath + search, title: page.meta!.title!, icon: page.meta!.icon });
  }, [addView, page, activePath, search]);

  const effectiveSideTheme = dark ? 'theme-dark' : sideTheme;
  const menuTheme = effectiveSideTheme === 'theme-light' ? 'light' : 'dark';
  const layoutClassName = ['layout-shell', effectiveSideTheme, sidebarOpened ? 'openSidebar' : 'hideSidebar', isMobile ? 'mobile' : 'desktop'].join(
    ' '
  );

  const handleUserMenu = async (key: string) => {
    if (key === 'profile') navigate('/user/profile');
    if (key === 'layout') setSettingsOpen(true);
    if (key === 'logout') {
      try {
        await logout();
        navigate('/login');
      } catch {
        // 退出没有完成时，由路由守卫说明原因并提供重试
      }
    }
  };

  return (
    <Layout
      className={layoutClassName}
      style={{
        minHeight: '100vh',
        background: colorBgLayout,
        ['--current-color' as string]: themeColor,
        ['--menu-bg' as string]: dark ? colorBgContainer : undefined
      }}
    >
      {isMobile && sidebarOpened && <div className="layout-sider-mask" onClick={toggleSideBar} />}
      {!hideSidebar && (
        <Sider
          className="layout-sider"
          trigger={null}
          collapsible
          collapsed={!sidebarOpened}
          width={216}
          collapsedWidth={isMobile ? 0 : 56}
          theme={menuTheme}
        >
          {sidebarLogo && (
            <div className={`sidebar-logo-container ${sidebarOpened ? 'expand' : 'collapse'}`}>
              <img src={logo} alt="logo" className="sidebar-logo" />
              {sidebarOpened && (
                <span className="sidebar-title" style={{ color: menuTheme === 'dark' ? colorTextLightSolid : colorText }}>
                  {runtimeConfig.logoTitle || runtimeConfig.title}
                </span>
              )}
            </div>
          )}
          <Menu
            className="sidebar-menu"
            theme={menuTheme}
            mode="inline"
            selectedKeys={[menuPath]}
            // 收起后的弹出菜单由组件自己管理：收起时组件会清空展开的目录，不能影响再次展开后的状态
            {...(sidebarOpened && { openKeys, onOpenChange: setOpenKeys })}
            items={items}
            onClick={({ key }) => {
              openMenu(key);
              if (isMobile) toggleSideBar();
            }}
          />
        </Sider>
      )}
      <Layout className="layout-main">
        <Header
          className={`layout-header ${fixedHeader ? 'fixed-header' : ''}`}
          style={{
            background: colorBgContainer,
            borderBottom: dark ? 'none' : `1px solid ${colorBorderSecondary}`
          }}
        >
          <div className="layout-header-left">
            {!hideSidebar && (
              <Button
                className="hamburger-container"
                type="text"
                icon={sidebarOpened ? <MenuFoldOutlined /> : <MenuUnfoldOutlined />}
                aria-label={sidebarOpened ? '收起侧栏' : '展开侧栏'}
                aria-expanded={sidebarOpened}
                onClick={toggleSideBar}
              />
            )}
            <Breadcrumb data-testid="main-breadcrumb" items={crumbs.map((item) => ({ title: item.meta?.title }))} />
            {topNav && (
              <TopNav
                menus={visibleMenus(menus)}
                activePath={topPath}
                onSelect={(path) => {
                  // 有下级菜单的目录显示在侧栏，其余直接打开
                  if (menus.find((menu) => menu.path === path)!.children?.length) setSelected({ top: path, visit });
                  else openMenu(path);
                }}
              />
            )}
          </div>
          <div className="layout-right-menu">
            {!isMobile && (
              <>
                <SearchMenu />
                <NoticeBell />
                <InfoQGit />
                <ScreenFull />
                <LangSelect />
                <SizeSelect />
              </>
            )}
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'profile', label: t('navbar.personalCenter') },
                  { key: 'layout', label: t('navbar.layoutSetting') },
                  { type: 'divider' },
                  { key: 'logout', label: t('common.logout') }
                ],
                onClick: ({ key }) => void handleUserMenu(key)
              }}
            >
              <button type="button" className="avatar-container" aria-label="打开用户菜单" aria-haspopup="menu">
                <span className="avatar-wrapper" style={{ color: colorTextSecondary }}>
                  <Avatar className="user-avatar" shape="square" size={40} src={avatar || undefined} icon={<UserOutlined />} />
                  <CaretDownOutlined className="avatar-arrow" />
                </span>
              </button>
            </Dropdown>
          </div>
        </Header>

        {tagsView && <TagsViewBar activePath={activePath} />}

        <Content className="layout-content">
          <KeepAliveView activePath={activePath} noCache={page?.meta?.noCache} />
        </Content>
      </Layout>

      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </Layout>
  );
}
