import type { ComponentType } from 'react';
import { expect, it, vi } from 'vitest';
import { open, type OpenOptions } from './app';
import { backend, endpointOf, offline } from './backend';
import type { Screen } from './screen';

const COMMON = ['搜索', '重置', '显示搜索', '隐藏搜索', '刷新', '显示/隐藏列'];

/** 当前用户在页面上能做的操作：工具栏按钮和第一行的操作。 */
export const actions = (screen: Screen) => ({
  toolbar: screen.buttons().filter((name) => !COMMON.includes(name)),
  row: screen.rows()[0].buttons()
});

export interface Guard {
  toolbar?: string[];
  row?: string[];
  /** 这些操作调用的接口；接口要求的权限必须就是这个权限。 */
  calls: string[];
}

/**
 * 逐个权限检查页面：只有基础查询权限和该权限时，可见的操作正好是表中所列，
 * 并且这些操作调用的接口在后端要求同一个权限。always 是任何人都能看到的工具栏按钮。
 * 只有超级管理员才能使用的页面，通过 roles 指定角色。
 */
export const itShowsOnlyPermitted = (
  Page: ComponentType<any>,
  base: string,
  guards: Record<string, Guard>,
  { always = [], roles = ['common'], ...options }: OpenOptions & { always?: string[] } = {}
) => {
  it.each(Object.entries<Guard>({ [base]: { calls: [] }, ...guards }))('只有 %s 权限时只显示对应操作', async (permission, guard) => {
    for (const call of guard.calls) {
      const [method, path] = call.split(' ');
      expect([call, endpointOf(method, path)?.permission]).toEqual([call, permission]);
    }

    const screen = await open(Page, { ...options, permissions: [base, permission], roles });

    const shown = actions(screen);
    expect(shown.toolbar.filter((name) => !always.includes(name))).toEqual(guard.toolbar ?? []);
    expect(shown.toolbar.filter((name) => always.includes(name))).toEqual(always);
    expect(shown.row).toEqual(guard.row ?? []);
  });
};

/** 检查长度上限：恰好达到上限时通过，多一个字时在对应输入框下提示。 */
export const expectLimits = async (form: Screen, limits: Record<string, [number, string]>) => {
  for (const extra of [0, 1]) {
    for (const [label, [max]] of Object.entries(limits)) {
      await form.field(label).fill('a'.repeat(max + extra));
      await form.field(label).leave();
    }
    expect(await form.errors()).toEqual(extra ? Object.fromEntries(Object.entries(limits).map(([label, [, message]]) => [label, message])) : {});
  }
};

/** 界面是否很快出现某种状态，用于检查请求进行中的显示。 */
export const appears = (check: () => unknown) =>
  vi.waitFor(() => (check() ? true : Promise.reject(new Error('没有出现'))), { interval: 2, timeout: 1000 }).catch(() => false);

/** 查询期间显示加载中；网络中断后恢复，可以继续操作。 */
export const expectListRecovers = async (screen: Screen, route: string, action = '刷新') => {
  let loading = false;
  backend.on(route, async () => {
    loading = await appears(screen.isLoading);
    return offline();
  });
  await screen.click(action);
  expect(loading).toBe(true);
  expect(screen.isLoading()).toBe(false);
};

/** 关闭带有校验提示的表单后再次打开，提示不再显示。 */
export const expectErrorsCleared = async (screen: Screen) => {
  await screen.click('新增');
  await screen.dialog().click('确定');
  expect(await screen.dialog().errors()).not.toEqual({});
  await screen.dialog().close();
  await screen.click('新增');
  expect(await screen.dialog().errors()).toEqual({});
};

/** 翻页或查询后，原来选中的行已不在页面上，不能再对它们操作。 */
export const expectSelectionCleared = async (screen: Screen, action: string) => {
  await screen.rows().at(-1)!.select();
  expect(screen.isDisabled(action)).toBe(false);
  await screen.goToPage(2);
  expect(screen.isDisabled(action)).toBe(true);
};

/** 翻页后刷新停在当前页；重新查询从第一页开始，之后刷新仍是第一页。 */
export const expectPageKept = async (screen: Screen, route: string, search: (screen: Screen) => Promise<unknown>) => {
  const pageAfterRefresh = async () => {
    await screen.click('刷新');
    return backend.last(route).query.pageNum;
  };
  await screen.goToPage(2);
  expect(await pageAfterRefresh()).toBe('2');
  await search(screen);
  expect(await pageAfterRefresh()).toBe('1');
};

/** 保存期间不能重复提交；网络中断后对话框还在，可以再次保存。 */
export const expectSavesOnce = async (form: Screen, route: string, button = '确定') => {
  let saving: unknown;
  backend.on(route, async () => {
    saving = await appears(() => form.find('.ant-btn-loading'));
    return offline();
  });
  await form.click(button);
  expect(saving).toBe(true);
  expect(form.isDisabled(button)).toBe(false);
};

/** 选择的条件可以清空，清空后不再按它查询；filters 为“条件名称 → [选项, 参数名]”。 */
export const expectFiltersClear = async (screen: Screen, route: string, filters: Record<string, [string, string]>) => {
  const labels = Object.keys(filters);
  const sent = () =>
    Object.values(filters)
      .map(([, param]) => param)
      .filter((param) => param in backend.last(route).query);
  for (const label of labels) await screen.fill({ [label]: filters[label][0] });
  await screen.click('搜索');
  expect(sent()).toHaveLength(labels.length);

  for (const label of labels) await screen.field(label).clear();
  await screen.click('搜索');
  expect(sent()).toEqual([]);
};
