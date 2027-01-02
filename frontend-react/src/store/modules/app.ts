import { create } from 'zustand';

export type DeviceType = 'desktop' | 'mobile';
export type AppSize = 'large' | 'middle' | 'small';

const SIZES = ['large', 'middle', 'small'];
const isSidebarOpened = () => localStorage.getItem('sidebarStatus') !== '0';

/** 用户上次选择的语言、界面尺寸和侧栏状态。 */
export const readPreferences = () => {
  const size = localStorage.getItem('size') ?? '';
  return {
    sidebarOpened: isSidebarOpened(),
    language: localStorage.getItem('language') || 'zh_CN',
    size: (SIZES.includes(size) ? size : 'middle') as AppSize
  };
};

type AppState = ReturnType<typeof readPreferences> & {
  device: DeviceType;
  toggleSideBar: () => void;
  /** 窄屏时收起侧栏；回到宽屏时恢复用户在宽屏上的选择。 */
  setDevice: (device: DeviceType) => void;
  changeLanguage: (language: string) => void;
  setSize: (size: AppSize) => void;
};

export const useAppStore = create<AppState>((set, get) => ({
  ...readPreferences(),
  device: 'desktop',
  toggleSideBar: () => {
    const { device, sidebarOpened } = get();
    if (device === 'desktop') localStorage.setItem('sidebarStatus', sidebarOpened ? '0' : '1');
    set({ sidebarOpened: !sidebarOpened });
  },
  setDevice: (device) => set({ device, sidebarOpened: device === 'desktop' && isSidebarOpened() }),
  changeLanguage: (language) => {
    localStorage.setItem('language', language);
    set({ language });
  },
  setSize: (size) => {
    localStorage.setItem('size', size);
    set({ size });
  }
}));
