import { type ReactNode, useEffect, useMemo } from 'react';
import { App as AntdApp, ConfigProvider, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import enUS from 'antd/locale/en_US';
// 日期控件的星期和月份名称
import 'dayjs/locale/zh-cn';
import AntdAppBridge from '@/components/AntdAppBridge';
import ErrorBoundary from '@/components/ErrorBoundary';
import { useAppStore } from '@/store/modules/app';
import { useSettingsStore } from '@/store/modules/settings';

const FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif';

export default function RootProviders({ children }: { children: ReactNode }) {
  const language = useAppStore((state) => state.language);
  const size = useAppStore((state) => state.size);
  const dark = useSettingsStore((state) => state.dark);
  const primary = useSettingsStore((state) => state.theme);
  const antdTheme = useMemo(
    () => ({
      token: {
        colorPrimary: primary,
        borderRadius: 6,
        borderRadiusLG: 10,
        fontFamily: FONT_FAMILY,
        ...(dark ? {} : { colorBgLayout: '#f5f7f9' })
      },
      algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm
    }),
    [dark, primary]
  );
  const designToken = useMemo(() => theme.getDesignToken(antdTheme), [antdTheme]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.dataset.themeMode = dark ? 'dark' : 'light';
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    document.documentElement.style.setProperty('--current-color', primary);
    document.documentElement.style.setProperty('--table-header-bg', dark ? designToken.colorBgContainer : '#f8f8f9');
    document.documentElement.style.setProperty('--table-header-text', dark ? designToken.colorText : '#515a6e');
    // 实心按钮底色统一取主色本身：暗色下 colorPrimaryBg 是浅底 token，
    // 用作实心面会让按钮变成浅色块并削弱白字对比度
    document.documentElement.style.setProperty('--btn-primary-bg', designToken.colorPrimary);
    document.documentElement.style.setProperty('--btn-primary-border', designToken.colorPrimary);
    document.documentElement.style.setProperty('--btn-primary-hover-bg', designToken.colorPrimaryHover);
    document.documentElement.style.setProperty('--btn-primary-hover-border', designToken.colorPrimaryHover);
    document.body.style.backgroundColor = designToken.colorBgLayout;
    document.body.style.color = designToken.colorText;
    document.body.style.fontFamily = FONT_FAMILY;
  }, [
    dark,
    designToken.colorBgContainer,
    designToken.colorBgLayout,
    designToken.colorPrimary,
    designToken.colorPrimaryBg,
    designToken.colorPrimaryBgHover,
    designToken.colorPrimaryBorder,
    designToken.colorPrimaryBorderHover,
    designToken.colorPrimaryHover,
    designToken.colorText,
    primary
  ]);

  return (
    <ConfigProvider componentSize={size} locale={language === 'en_US' ? enUS : zhCN} theme={antdTheme} form={{ colon: false }}>
      <ErrorBoundary>
        <AntdApp>
          <AntdAppBridge />
          {children}
        </AntdApp>
      </ErrorBoundary>
    </ConfigProvider>
  );
}
