# frontend-react 关键数据流

本文档只记录当前 React admin 代码能直接追到的几条主链路：

- 登录与用户信息初始化
- 登录前公开认证能力与自助认证页
- 后端菜单到动态页面装配
- 典型页面请求与统一错误处理

## 0. 链路下钻入口

- 工作区总览：[`../README.md`](../README.md)
- 请求层：[`../src/api/README.md`](../src/api/README.md)
- 路由层：[`../src/router/README.md`](../src/router/README.md)
- 状态层：[`../src/store/README.md`](../src/store/README.md)

## 1. 登录与用户信息初始化

登录链路的入口分散在三个位置：

- 页面入口：`src/pages/login.tsx`
- API 入口：`src/api/login.ts`
- 状态入口：`src/store/modules/user.ts`

当前主链路可以直接概括为：

```text
LoginPage
-> userStore.login()
-> api/login.ts login()
-> utils/request.ts
-> POST /auth/login
-> GET /auth/browser-session/csrf
-> PUT /auth/browser-session（显式新Bearer + CSRF）
-> setToken()（仅内存，绑定失败则撤销新Bearer）
```

OAuth 登录沿用同一个 token 落地路径，但授权发起和回调多两段公开接口：

```text
LoginPage
-> getOAuthProviders()
-> GET /auth/oauth/providers
-> browser redirect /auth/oauth/{provider}/authorize
-> OAuthCallbackPage
-> userStore.loginByOAuthTicket()
-> exchangeOAuthTicket()
-> POST /auth/oauth/ticket
-> GET /auth/browser-session/csrf
-> PUT /auth/browser-session（显式新Bearer + CSRF）
-> setToken()（仅内存，绑定失败则撤销新Bearer）
```

登录成功后，真正把当前用户资料和动态菜单装进前端状态的动作并不发生在登录页面本身，而是在 `AuthGuard.tsx`：

```text
AuthGuard
-> userStore.bootstrapSession()（共享in-flight）
-> userStore.getInfo()
-> permissionStore.generateRoutes()
-> userStore.initializeRealtimeChannels()
-> MainLayout / BackendRouteView
```

因此当前 React admin 的登录闭环是“两段式”的：先拿 token，再由守卫补齐用户信息与动态路由。

在提交密码、离开页面发起 OAuth 或兑换一次性 ticket 前，页面先校验已解析的 `redirect`。缺省为 `/index`，非法值显式拒绝且不创建会话。守卫保留 pathname/query/hash；授权和绑定 API 使用 `/react/user/profile` 等安全站内浏览器路径，返回后移除当前前缀一次交给 Router，保留 query 中的 `%26` 等原始编码。
刷新后内存为空，`AuthGuard` 先 GET csrf → POST `/auth/browser-session` 恢复，再装载用户和动态路由，成功后启动实时连接。401进入匿名并保留redirect回登录；403/503/网络错误清本地状态、显示错误和显式重试，不假装匿名。旧 `Admin-Token` 在模块启动删除，不读取或迁移。

## 1.1 登录前公开认证能力与自助认证页

登录页、注册页和忘记密码页共享同一个公开能力探针：

```text
login / register / forgot-password page
-> api/login.ts getCodeImg()
-> GET /auth/code
-> captchaEnabled + registerEnabled + forgotPasswordEnabled + mailEnabled
```

这条链路决定三件事：

- 登录页是否展示“立即注册”“忘记密码”入口
- 注册页是否允许继续停留
- 忘记密码页是否允许继续停留

邮件验证码相关的公开自助链路继续收敛在 `src/api/login.ts`：

```text
RegisterPage / ForgotPasswordPage
-> sendEmailCode()
-> POST /auth/email/code
-> register() or forgotPassword()
-> POST /auth/register or POST /auth/forgot-password
```

## 2. 后端菜单到动态页面装配

当前菜单链路的关键入口是 `usePermissionStore().generateRoutes()`：

```text
getRouters()
-> res.data
-> buildMenus()
-> reportRouteConflicts()
-> indexMenus()
-> menus / pages
```

页面真正渲染时，`BackendRouteView.tsx` 会按以下顺序解析：

1. 用 `getPage(pathname)` 查找菜单中分配的页面，先精确匹配，再匹配带参数的地址（如 `/system/user-auth/role/:userId`）
2. 目录（`Layout`、`ParentView`）跳转到第一个可显示的子菜单，`InnerLink` 显示内嵌网页
3. 其余用 `resolvePageComponent(componentName)` 懒加载页面
4. 菜单中没有的地址显示 404，不按地址推测页面

这意味着当前前端“菜单是什么”和“页面组件在哪里”的桥梁，不是单一文件，而是 `permission store + route transform + BackendRouteView` 三段协作。

## 3. 典型页面请求链路

以 `src/pages/system/*` 和 `src/pages/monitor/*` 下的大多数列表页为代表，当前请求链路遵循同一模式：

```text
Page Component
-> src/api/system/* or src/api/monitor/*
-> utils/request.ts
-> backend API
-> 成功时更新页面本地状态
-> 失败时统一弹 toast / notification
```

API 模块本身主要承担：

- URL 与方法声明
- 返回类型绑定
- 个别接口的请求头开关

重复提交拦截、加密、401 处理、下载流处理都在 `utils/request.ts` 统一完成。

## 4. 401 与重新登录链路

`utils/request.ts` 的响应拦截器在收到 `401` 时会：

```text
先记录当前 fullPath（由 router-utils 跟踪）
-> 立即 userStore.invalidateSession()
-> 清内存、权限、路由、标签、消息和owned实时连接
-> modal.confirm(...)
-> navigateTo('/login?redirect=<fullPath>')（已在 /login 时沿用当前 URL）
```

401立即停止使用旧Bearer，弹窗用于提示重登。专用恢复资源不经过此拦截器；绑定失败的新Bearer清理请求也不触发再次logout的循环。

## 5. 登出与消息通道关闭

登出不只是清 token：

```text
userStore.logout()
-> closeSSE()
-> closeWebSocket()
-> invalidateSession()（先清内存、路由、标签、消息）
-> GET csrf + DELETE /auth/browser-session（无Bearer）
-> 失败明确报告，不能声称服务端已撤销
-> 同scope/clientId通知其他tab清内存
```

因此当前登录态相关的副作用资源都挂在 `user` store 生命周期上。
登录成功与刷新后守卫启动共用 `userStore.initializeRealtimeChannels()`，避免登录路径和刷新路径出现不同的 SSE/WebSocket 行为。

## 6. 已知边界

- 页面内部局部状态和表单交互没有在这里逐页展开；需要时继续下钻到对应页面文件。
- 文档只记录当前已经能由代码直接证实的动态路由与消息链路，不推断未来页面扩展方案。

## 7. 身份关系与持久化消息

个人中心加载后从 `/system/user/profile/oauth/identities` 读取当前用户身份。绑定先请求 `/system/user/profile/oauth/{provider}/bind/authorize` 并进入现有浏览器 OAuth 回调链路，解绑请求始终由当前登录用户和服务端最后凭证规则校验。

管理端消息主链路不再把 SSE/WebSocket 文本当作消息存储：

```text
NoticeBell / MessageCenter
-> /system/message/list + /system/message/unread-count
-> 服务端持久化收件箱

SSE / WebSocket { type: "message", messageId }
-> useNoticeStore.refresh()
-> 再请求服务端消息真值
```

因此关闭实时通道、用户离线或刷新页面都不影响既有消息的读取、已读和删除。
