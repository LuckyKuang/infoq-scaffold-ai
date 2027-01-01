# Mock 边界

原则：只替换浏览器和后端，不替换本项目的代码。页面用例运行真实的页面、子组件、Element Plus、路由、Pinia、权限指令、字典、请求封装和加密，因此一条用例失败就说明用户会遇到问题。

## 允许替换的内容

| 边界 | 位置 |
| --- | --- |
| 后端应答（axios、fetch、上传用的 XMLHttpRequest） | `tests/support/backend.ts` |
| jsdom 没有实现的浏览器能力：下载、外部跳转、SSE、WebSocket、布局尺寸 | `tests/support/browser.ts` |
| 当前日期与定时器 | `vi.useFakeTimers` / `vi.setSystemTime` |
| 需要 canvas 的第三方库，例如 `vue-cropper` | 用例内 `vi.mock`，并断言传给它的参数 |

## 禁止

- mock `@/api/**`、store、router、插件、指令或子组件；用桩代替 `el-table`、`el-form` 等组件。
- 调用组件内部方法、读取 `wrapper.vm`，或通过类名判断业务结果。
- 取出拦截器的处理函数单独调用；应发起请求并检查实际发出的内容与结果。
- 关闭表单校验、过渡动画、Vue 警告或未处理异常的检查。

## 写法

```ts
import DictPage from '@/views/system/dict/index.vue';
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

- `backend.on` 登记应答，`backend.last(...).body` / `.query` 核对实际提交的内容；未登记的接口会使用例失败。
- `open` 的 `permissions`、`roles` 指定当前用户，`permissions: null` 表示未登录；整个主界面用 `tests/support/shell.ts` 的 `openShell`。
- `Screen` 按按钮文字、表单标签、表头查找，找不到或不可点击时直接报错。
- 等待用 `settle`，它会等跳转、请求、渲染和动画全部结束；不要写固定时长的等待。

## 权限与后端对照

`backend.ts` 按后端清单检查每次请求：接口不存在、当前用户没有权限，或写操作所需的权限与所点按钮的 `v-hasPermi` 不一致，用例都会失败。

操作由 `v-if`、`checkPermi` 或上级页面控制时，工具无法从按钮得知权限，用 `backend.guardedBy(['system:user:import'])` 说明，并另写一条用例证明没有该权限时不能操作。

## 已知的坑

- `element-plus` 必须由 Vitest 内联，否则 `async-validator` 按 CommonJS 加载失败，所有表单校验都会“通过”。
- 校验提示比校验结果晚 100 毫秒显示，用 `await form.errors()` 读取。
- 日期固定时，Vue 会忽略与事件绑定同一时刻的点击；`settle` 已推进 1 毫秒。
- 同一用例里登记的路由 `name` 不能重复，否则其中一个页面会变成 404。
