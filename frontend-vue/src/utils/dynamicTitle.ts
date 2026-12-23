import { runtimeConfig } from '@/config/runtime';
import defaultSettings from '@/settings';
import { useSettingsStore } from '@/store/modules/settings';

/**
 * 动态修改标题
 */
export const useDynamicTitle = () => {
  const settingsStore = useSettingsStore();
  const appTitle = runtimeConfig.title || '';
  if (settingsStore.dynamicTitle) {
    document.title = appTitle ? settingsStore.title + ' - ' + appTitle : settingsStore.title;
  } else {
    document.title = (defaultSettings.title || '') as string;
  }
};
