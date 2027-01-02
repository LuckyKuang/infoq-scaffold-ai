import { useNavigate } from 'react-router-dom';
import { usePermissionStore } from '@/store/modules/permission';
import { isHttp } from '@/utils/validate';

const toSearch = (query?: string) => {
  if (!query) return '';
  try {
    return `?${new URLSearchParams(JSON.parse(query))}`;
  } catch {
    console.error(`菜单的路由参数不是 JSON：${query}`);
    return '';
  }
};

/** 打开侧栏、顶部导航或搜索结果中的菜单：外部网址使用新窗口，其余附加菜单的路由参数。 */
export default function useOpenMenu() {
  const navigate = useNavigate();
  return (path: string) => {
    if (isHttp(path)) window.open(path, '_blank', 'noopener,noreferrer');
    else navigate(path + toSearch(usePermissionStore.getState().pages[path].query));
  };
}
