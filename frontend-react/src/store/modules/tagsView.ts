import { create } from 'zustand';

export interface TagView {
  path: string;
  /** 最后一次访问的地址，包含查询参数。 */
  fullPath: string;
  title: string;
  icon?: string;
  /** 固定的标签页不能关闭。 */
  affix?: boolean;
  /** 刷新次数；改变后重新加载页面。 */
  version?: number;
}

type TagsViewState = {
  visitedViews: TagView[];
  addView: (view: TagView) => void;
  refreshView: (path: string) => void;
  /** 关闭符合条件的标签页，返回实际关闭的。 */
  closeViews: (matches: (view: TagView, index: number) => boolean) => TagView[];
};

const replace = (views: TagView[], path: string, change: (view: TagView) => TagView) =>
  views.map((view) => (view.path === path ? change(view) : view));

export const useTagsViewStore = create<TagsViewState>((set, get) => ({
  visitedViews: [],
  addView: (view) =>
    set(({ visitedViews }) => ({
      visitedViews: visitedViews.some((item) => item.path === view.path)
        ? replace(visitedViews, view.path, (item) => ({ ...item, ...view }))
        : [...visitedViews, view]
    })),
  refreshView: (path) =>
    set(({ visitedViews }) => ({ visitedViews: replace(visitedViews, path, (item) => ({ ...item, version: (item.version ?? 0) + 1 })) })),
  closeViews: (matches) => {
    const closed = get().visitedViews.filter((view, index) => !view.affix && matches(view, index));
    set(({ visitedViews }) => ({ visitedViews: visitedViews.filter((view) => !closed.includes(view)) }));
    return closed;
  }
}));
