import { nextTick } from 'vue';
import { backend, offline } from './backend';
import { Screen } from './screen';

const COMMON = ['搜索', '重置', '显示搜索', '隐藏搜索', '刷新'];

/** 当前用户在页面上能做的操作：工具栏按钮和第一行的操作。 */
export const actions = (screen: Screen) => ({
  toolbar: screen.buttons().filter((name) => name && !COMMON.includes(name)),
  row: screen.rows()[0].buttons()
});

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

/** 查询期间显示加载中；网络中断后恢复，可以继续操作。 */
export const expectListRecovers = async (screen: Screen, route: string) => {
  let loading = false;
  backend.on(route, async () => {
    await nextTick();
    loading = Boolean(screen.find('.el-loading-mask'));
    return offline();
  });
  await screen.click('刷新');
  expect(loading).toBe(true);
  await screen.loaded();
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
