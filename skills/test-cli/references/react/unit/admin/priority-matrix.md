# 优先级矩阵

## P0：行与分支必须 100%

清单以 `frontend-react/vitest.config.ts` 中的 `core` 为准。

| 范围 | 用例 |
| --- | --- |
| 登录、注册、找回密码、第三方登录、会话恢复、请求封装、动态菜单与路由守卫 | `tests/pages/session` |
| 用户、角色、菜单、部门、邀请码 | `tests/pages/system` |
| 定时任务 | `tests/pages/monitor/job.test.ts` |
| 权限判断、安全回跳、加密、会话接口 | `tests/utils`、`tests/api`、`tests/store`、`tests/router` |

## P1

- 其余系统与监控页面：`tests/pages/system`、`tests/pages/monitor`
- 布局、标签页与页面缓存、菜单搜索、实时推送：`tests/pages/layout`
- 上传、富文本、字典标签、下载等公共组件：`tests/pages/components`
- 与后端的对照：`tests/pages/contract`

## 单个页面的完成定义

- 列表：显示内容、全部查询条件、分页、重置、空数据、查询失败后可以继续操作。
- 表单：默认值、提交的完整内容、每条校验规则的边界（恰好通过与恰好不通过）、后端拒绝后保留输入、先修改再新增时表单为空。
- 删除等确认操作：确认、取消、后端拒绝。
- 权限：逐个权限检查能看到和能操作的内容。
- 导出：携带当前查询条件，文件名正确。
- `pnpm run test:mutation <页面>` 的检出率：核心页面不低于 90%；没有被发现的改动要么补断言，要么确认是多余代码并删除。

新增页面、表单或接口时，同步检查 `tests/pages/contract` 是否需要登记。
