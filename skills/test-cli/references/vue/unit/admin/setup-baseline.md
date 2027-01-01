# 基线准备（frontend-vue）

`vitest.config.ts` 分为两个项目：

| 项目 | 用例 | 准备文件 | 用途 |
| --- | --- | --- | --- |
| `pages` | `tests/pages/**` | `tests/support/setup.ts` | 页面、组件、布局、会话，以及与后端的对照 |
| `unit` | 其余 `tests/**` | `tests/setup.ts`（只提供内存存储） | 不需要界面的工具函数、路由与配置 |

`pages` 使用与生产构建相同的自动导入、组件解析和页面命名插件，不需要也不允许在用例中注册组件。

## `tests/support`

| 文件 | 内容 |
| --- | --- |
| `app.ts` | 打开页面，指定当前用户、权限、地址；提供字典数据；收集 Vue 警告 |
| `shell.ts` | 打开带菜单、标签页和顶部栏的主界面 |
| `backend.ts` | 登记后端应答、核对请求，按后端清单检查接口与权限 |
| `browser.ts` | 下载、外部跳转、SSE、WebSocket 等浏览器能力 |
| `screen.ts` | 按用户看到的名称查找与操作；等待界面稳定 |
| `form.ts` | 各页面共用的检查：长度上限、查询失败后恢复、校验提示清除 |

每条用例结束后自动检查：没有不应发出的请求，没有 Vue 警告。

## 覆盖率门槛

写在 `vitest.config.ts` 的 `coverage.thresholds`，由 `pnpm run test:unit:coverage` 检查，CI 使用同一命令。门槛只能提高，不能为通过而降低或增加排除项，见 `docs/CI_VALIDATION.md`。
