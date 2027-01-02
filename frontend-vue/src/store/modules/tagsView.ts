import { RouteLocationNormalized } from 'vue-router';
import { defineStore } from 'pinia';
import { ref } from 'vue';

/** 打开的标签页；标题取打开时的页面标题 */
type TagView = RouteLocationNormalized & { title: string };

const titled = (view: RouteLocationNormalized): TagView => ({ ...view, title: view.meta.title || 'no-name' });

export const useTagsViewStore = defineStore('tagsView', () => {
  const visitedViews = ref<TagView[]>([]);
  const cachedViews = ref<string[]>([]);
  const iframeViews = ref<RouteLocationNormalized[]>([]);

  const getVisitedViews = (): TagView[] => {
    return visitedViews.value as TagView[];
  };

  const addVisitedView = (view: RouteLocationNormalized): void => {
    if (visitedViews.value.some((item) => item.path === view.path)) return;
    visitedViews.value.push(titled(view));
  };

  const addCachedView = (view: RouteLocationNormalized): void => {
    const name = view.name as string;
    if (view.meta.noCache || cachedViews.value.includes(name)) return;
    cachedViews.value.push(name);
  };

  const addView = (view: RouteLocationNormalized) => {
    addVisitedView(view);
    addCachedView(view);
  };

  const updateVisitedView = (view: RouteLocationNormalized): void => {
    const opened = visitedViews.value.find((item) => item.path === view.path);
    if (opened) Object.assign(opened, view);
  };

  const addIframeView = (view: RouteLocationNormalized): void => {
    if (iframeViews.value.some((item) => item.path === view.path)) return;
    iframeViews.value.push(titled(view));
  };

  const delIframeView = (view: RouteLocationNormalized): void => {
    iframeViews.value = iframeViews.value.filter((item) => item.path !== view.path);
  };

  const delCachedView = (view: RouteLocationNormalized): void => {
    cachedViews.value = cachedViews.value.filter((name) => name !== view.name);
  };

  /** 关闭标签页：固定的标签页始终保留；不再打开的页面同时释放缓存和内嵌网页，再次打开时重新加载。 */
  const keepViews = (keep: (view: RouteLocationNormalized, index: number) => boolean) => {
    const kept = getVisitedViews().filter((view, index) => view.meta.affix || keep(view, index));
    visitedViews.value = kept;
    cachedViews.value = cachedViews.value.filter((name) => kept.some((view) => view.name === name));
    iframeViews.value = iframeViews.value.filter((frame) => kept.some((view) => view.path === frame.path));
    return [...kept];
  };
  const indexOf = (view: RouteLocationNormalized) => visitedViews.value.findIndex((item) => item.path === view.path);

  const delView = (view: RouteLocationNormalized) => keepViews((item) => item.path !== view.path);
  const delOthersViews = (view: RouteLocationNormalized) => keepViews((item) => item.path === view.path);
  const delAllViews = () => keepViews(() => false);
  const delLeftTags = (view: RouteLocationNormalized) => {
    const current = indexOf(view);
    return keepViews((_item, index) => index >= current);
  };
  const delRightTags = (view: RouteLocationNormalized) => {
    const current = indexOf(view);
    return keepViews((_item, index) => current < 0 || index <= current);
  };

  const resetSessionViews = () => {
    visitedViews.value = [];
    cachedViews.value = [];
    iframeViews.value = [];
  };

  return {
    visitedViews,
    cachedViews,
    iframeViews,

    getVisitedViews,

    addVisitedView,
    addView,
    updateVisitedView,
    addIframeView,
    delIframeView,
    delCachedView,
    delView,
    delOthersViews,
    delAllViews,
    delLeftTags,
    delRightTags,
    resetSessionViews
  };
});
