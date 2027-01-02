# Mock 边界

原则：只替换浏览器和后端，不替换本项目的代码。页面用例运行真实的页面、子组件、Ant Design、路由、状态管理、权限判断、字典、请求封装和加密，因此一条用例失败就说明用户会遇到问题。

## 允许替换的内容

| 边界 | 位置 |
| --- | --- |
| 后端应答（axios、上传） | `tests/support/backend.ts` |
| jsdom 没有实现的浏览器能力：下载、外部跳转、SSE、WebSocket、布局尺寸 | `tests/support/browser.ts` |
| 当前日期与定时器 | `vi.useFakeTimers` / `vi.setSystemTime` |
| 需要 canvas 的第三方库，例如图表和图片裁剪 | 用例内 `vi.mock`，并断言传给它的参数 |

## 禁止

- mock `@/api/**`、store、router、hooks 或子组件；用桩代替 `Table`、`Form` 等组件。
- 直接修改 store 状态来制造界面，或通过类名判断业务结果。
- 取出拦截器的处理函数单独调用；应发起请求并检查实际发出的内容与结果。
- 关闭表单校验、控制台警告或未处理异常的检查。

## 写法

```ts
import DictPage from '@/pages/system/dict';
import { open } from '../../support/app';
import { backend, fail, page } from '../../support/backend';
import { messages } from '../../support/screen';

it('后端拒绝时保留已填写的内容', async () => {
  backend.on('GET /system/dict/type/list', page([])).on('POST /system/dict/type', fail('字典类型已存在'));
  const screen = await open(DictPage);

  await screen.click('新增');
  await screen.dialog().fill({ 字典名称: '性别', 字典类型: 'sys_user_sex' });
  await screen.dialog().click('确定');

  expect(messages()).toEqual(['字典类型已存在']);
  expect(screen.dialog().values('字典名称', '字典类型')).toEqual({ 字典名称: '性别', 字典类型: 'sys_user_sex' });
});
```

- `backend.on` 登记应答，`backend.last(...).body` / `.query` 核对实际提交的内容；未登记的接口会使用例失败。应答要与后端真实内容一致，包括值为 `null` 的字段。
- `open` 的 `permissions`、`roles` 指定当前用户，`permissions: null` 表示未登录；整个主界面用 `tests/support/shell.ts` 的 `openShell`。
- `Screen` 按按钮文字、表单标签、表头查找，找不到或不可点击时直接报错。
- 等待用 `settle`，它会等跳转、请求、渲染全部结束；不要写固定时长的等待。

## 权限与后端对照

`backend.ts` 按后端清单检查每次请求：接口不存在或当前用户没有权限时用例失败。React 没有权限指令，每个页面用 `itShowsOnlyPermitted` 列出“权限 → 可见按钮 → 调用的接口”，同时核对界面显示和后端要求的权限。

## 已知的坑

- Ant Design 在两个汉字的按钮中间插入空格，`Screen` 已统一处理；不要自行按文字查找。
- 校验提示比校验结果稍晚更新，用 `await form.errors()` 读取。
- 下拉框关闭后仍留在页面中，只是隐藏；查找选项时使用 `Field.options()`。
- 弹层中的点击会沿组件树传给触发元素的上级，菜单项需要阻止事件继续传递。
- `selectedRowKeys` 不会随翻页清空，页面需要在加载列表后自行清空。
