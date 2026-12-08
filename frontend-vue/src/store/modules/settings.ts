import { defineStore } from 'pinia';
import defaultSettings from '@/settings';
import { useDynamicTitle } from '@/utils/dynamicTitle';
import { useStorage } from '@vueuse/core';
import { ref } from 'vue';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/**
 * 校验持久化的布局设置。
 * localStorage 的 layout-setting 与 React 端共用同一个键，字段集合可能不同，
 * 任意字段都可能缺失或为空；缺省时回退默认值，避免 theme 为 undefined 时
 * 在 handleThemeStyle 里抛错、tagsView 为 undefined 导致标签栏不渲染。
 */
const normalizeLayoutSetting = (raw: Partial<LayoutSetting> | undefined | null): LayoutSetting => {
  const source = raw ?? {};
  const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
  return {
    topNav: bool(source.topNav, defaultSettings.topNav),
    tagsView: bool(source.tagsView, defaultSettings.tagsView),
    tagsIcon: bool(source.tagsIcon, defaultSettings.tagsIcon),
    fixedHeader: bool(source.fixedHeader, defaultSettings.fixedHeader),
    sidebarLogo: bool(source.sidebarLogo, defaultSettings.sidebarLogo),
    dynamicTitle: bool(source.dynamicTitle, defaultSettings.dynamicTitle),
    sideTheme: source.sideTheme === 'theme-light' || source.sideTheme === 'theme-dark' ? source.sideTheme : defaultSettings.sideTheme,
    theme: typeof source.theme === 'string' && HEX_COLOR.test(source.theme.trim()) ? source.theme.trim() : defaultSettings.theme
  };
};

export const useSettingsStore = defineStore('setting', () => {
  const storageSetting = useStorage<LayoutSetting>('layout-setting', normalizeLayoutSetting(undefined));
  const initial = normalizeLayoutSetting(storageSetting.value);
  const title = ref<string>(defaultSettings.title);
  const theme = ref<string>(initial.theme);
  const sideTheme = ref<string>(initial.sideTheme);
  const showSettings = ref<boolean>(defaultSettings.showSettings);
  const topNav = ref<boolean>(initial.topNav);
  const tagsView = ref<boolean>(initial.tagsView);
  const tagsIcon = ref<boolean>(initial.tagsIcon);
  const fixedHeader = ref<boolean>(initial.fixedHeader);
  const sidebarLogo = ref<boolean>(initial.sidebarLogo);
  const dynamicTitle = ref<boolean>(initial.dynamicTitle);
  const animationEnable = ref<boolean>(defaultSettings.animationEnable);
  const dark = ref<boolean>(defaultSettings.dark);

  const setTitle = (value: string) => {
    title.value = value;
    useDynamicTitle();
  };
  return {
    title,
    theme,
    sideTheme,
    showSettings,
    topNav,
    tagsView,
    tagsIcon,
    fixedHeader,
    sidebarLogo,
    dynamicTitle,
    animationEnable,
    dark,
    setTitle
  };
});
