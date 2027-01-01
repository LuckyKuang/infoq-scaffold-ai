import router from '@/router';
import { RouteLocationNormalized, RouteLocationRaw } from 'vue-router';
import { useTagsViewStore } from '@/store/modules/tagsView';

const current = () => router.currentRoute.value;

export default {
  /**
   * 刷新tab页签，默认刷新当前页签
   * @param view 标签对象
   */
  async refreshPage(view: RouteLocationNormalized = current()) {
    useTagsViewStore().delCachedView(view);
    await router.replace({ path: '/redirect' + view.path, query: view.query });
    // 已离开原地址，此时移除内嵌网页，返回后重新加载
    useTagsViewStore().delIframeView(view);
  },
  // 关闭当前tab页签，打开新页签
  closeOpenPage(target: RouteLocationRaw) {
    useTagsViewStore().delView(current());
    return router.push(target);
  },
  /**
   * 关闭tab页签，默认关闭当前页签；当前页签被关闭后回到最后一个页签
   * @param view 标签对象
   */
  async closePage(view: RouteLocationNormalized = current()) {
    return leaveClosed(useTagsViewStore().delView(view));
  },
  // 关闭所有tab页签
  async closeAllPage() {
    return leaveClosed(useTagsViewStore().delAllViews());
  },
  // 关闭左侧tab页签
  async closeLeftPage(view: RouteLocationNormalized = current()) {
    return leaveClosed(useTagsViewStore().delLeftTags(view));
  },
  // 关闭右侧tab页签
  async closeRightPage(view: RouteLocationNormalized = current()) {
    return leaveClosed(useTagsViewStore().delRightTags(view));
  },
  // 关闭其他tab页签
  async closeOtherPage(view: RouteLocationNormalized = current()) {
    return leaveClosed(useTagsViewStore().delOthersViews(view));
  },
  /**
   * 打开tab页签
   * @param url 路由地址
   * @param title 标题
   * @param query 参数
   */
  openPage(url: string, title?: string, query?: Record<string, unknown>) {
    return router.push({ path: url, query: { ...query, title } as Record<string, string> });
  },
  /**
   * 修改tab页签
   * @param view 标签对象
   */
  updatePage(view: RouteLocationNormalized) {
    useTagsViewStore().updateVisitedView(view);
  }
};

/** 当前页签仍然打开时留在原处，否则转到剩余的最后一个页签。 */
const leaveClosed = async (remaining: RouteLocationNormalized[]) => {
  if (remaining.some((view) => view.path === current().path)) return;
  await router.push(remaining.at(-1)?.fullPath ?? '/');
};
