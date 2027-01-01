import { runtimeConfig } from '@/config/runtime';
import defaultSettings from '@/settings';
import { useSettingsStore } from '@/store/modules/settings';

/**
 * 动态修改标题
 */
export const useDynamicTitle = () => {
  const { dynamicTitle, title } = useSettingsStore();
  document.title = dynamicTitle ? `${title} - ${runtimeConfig.title}` : defaultSettings.title;
};
