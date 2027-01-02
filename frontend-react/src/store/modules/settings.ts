import { create } from 'zustand';

export type LayoutSetting = {
  theme: string;
  sideTheme: string;
  topNav: boolean;
  tagsView: boolean;
  tagsIcon: boolean;
  fixedHeader: boolean;
  sidebarLogo: boolean;
  dynamicTitle: boolean;
  dark: boolean;
};

export const defaultLayoutSettings: LayoutSetting = {
  theme: '#1F6FD0',
  sideTheme: 'theme-dark',
  topNav: false,
  tagsView: true,
  tagsIcon: false,
  fixedHeader: false,
  sidebarLogo: true,
  dynamicTitle: false,
  dark: false
};

export const normalizeThemeColor = (theme?: string | null): string => {
  if (!theme) {
    return defaultLayoutSettings.theme;
  }

  const value = theme.trim();
  const hexMatch = value.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const normalized =
      hexMatch[1].length === 3
        ? hexMatch[1]
            .split('')
            .map((char) => char + char)
            .join('')
        : hexMatch[1];
    return `#${normalized.toUpperCase()}`;
  }

  const rgbMatch = value.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i);
  if (rgbMatch) {
    const hex = rgbMatch
      .slice(1, 4)
      .map((channel) => Math.max(0, Math.min(255, Number(channel))))
      .map((channel) => channel.toString(16).padStart(2, '0').toUpperCase())
      .join('');
    return `#${hex}`;
  }

  return defaultLayoutSettings.theme;
};

/** 用户保存的布局设置；缺失或类型不符的项使用默认值。 */
export const readLayoutSettings = (): LayoutSetting => {
  let saved: Partial<LayoutSetting> = {};
  try {
    saved = JSON.parse(localStorage.getItem('layout-setting') ?? '{}') ?? {};
  } catch {
    // 内容损坏时全部使用默认值
  }
  const valid = Object.entries(defaultLayoutSettings).map(([name, initial]) => {
    const value = saved[name as keyof LayoutSetting];
    return [name, typeof value === typeof initial ? value : initial];
  });
  const settings = Object.fromEntries(valid) as LayoutSetting;
  return { ...settings, theme: normalizeThemeColor(settings.theme) };
};

type SettingsState = LayoutSetting & {
  /** 修改后立即生效并保存。 */
  update: (changes: Partial<LayoutSetting>) => void;
};

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...readLayoutSettings(),
  update: (changes) => {
    set(changes);
    localStorage.setItem('layout-setting', JSON.stringify(get()));
  }
}));
