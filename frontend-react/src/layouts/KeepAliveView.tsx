import type { ReactNode } from 'react';
import { useRef } from 'react';
import type { Location } from 'react-router-dom';
import { UNSAFE_LocationContext as LocationContext, useLocation, useNavigationType, useOutlet } from 'react-router-dom';
import { useTagsViewStore } from '@/store/modules/tagsView';

type KeepAliveViewProps = {
  activePath: string;
  noCache?: boolean;
};

type Slot = { element: ReactNode; location: Location; noCache?: boolean };

/** 保留已打开标签页的内容，切换时只隐藏。 */
export default function KeepAliveView({ activePath, noCache }: KeepAliveViewProps) {
  const slots = useRef(new Map<string, Slot>()).current;
  const visitedViews = useTagsViewStore((state) => state.visitedViews);
  const outlet = useOutlet();
  const location = useLocation();
  const navigationType = useNavigationType();
  const findView = (path: string) => visitedViews.find((view) => view.path === path);

  // 标签页已关闭，或设置为不缓存的页面，离开后释放
  for (const [path, slot] of slots) if (slot.noCache || !findView(path)) slots.delete(path);
  slots.set(activePath, { element: outlet, location, noCache });

  return [...slots].map(([path, slot]) => (
    <div key={`${path}#${findView(path)?.version ?? 0}`} style={{ display: path === activePath ? 'block' : 'none' }}>
      {/* 隐藏的页面仍按自己的地址显示，不受当前地址影响 */}
      <LocationContext.Provider value={{ location: slot.location, navigationType }}>{slot.element}</LocationContext.Provider>
    </div>
  ));
}
