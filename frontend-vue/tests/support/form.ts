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
