# 架构总览

InfoQ-Scaffold-AI 当前由一个后端和两套管理端组成：Spring Boot 后端、Vue 管理端和 React 管理端。`docs/` 是用户文档真值源，`openspec/` 保存变更计划与模板，稳定规格真值在 `docs/specs/`。

## 1. 工作区

```text
infoq-scaffold-ai
├── backend
├── frontend-vue
├── frontend-react
├── deploy
├── sql
├── docs
├── openspec
├── skills
└── tools
```

| 工作区 | 职责 | 关键入口 |
| --- | --- | --- |
| `backend` | Spring Boot 4.2 多模块后端 | `infoq-admin/src/main/java/cc/infoq/admin/SysAdminApplication.java` |
| `frontend-vue` | Vue 3 + Element Plus 管理端 | `src/main.ts`、`src/router/index.ts` |
| `frontend-react` | React 19 + Ant Design 管理端 | `src/main.tsx`、`src/router/AppRouter.tsx` |

## 2. 技术基线

| 层次 | 版本与组件 |
| --- | --- |
| 后端 | Spring Boot 4.2.1、JDK 25、MyBatis-Plus 3.5.19、Spring Security、Redisson、Jackson 3 |
| Web 容器 | Spring Boot 官方默认 Tomcat |
| Vue 管理端 | Vue 3.5.48、Vite 8.4.6、Element Plus 2.14.10、Pinia 4.1.1、Vue Router 5.7.7、Vitest 5.1.2 |
| React 管理端 | React 19.3.1、Vite 8.4.6、Ant Design 6.7.5、Zustand、Vitest 5.1.2 |
| 基础设施 | MySQL 8、Redis 7、PGSTY Silo（MinIO 兼容）、Nginx |

前端本机开发、CI 和 Docker builder 统一使用 Node.js `26.15.1`。如需同时启动两套管理端，请先为其中一个 dev server 调整端口。

## 3. 后端由哪些模块组成

后端工作区是 `backend`，按"入口模块 + 核心模块 + 插件模块 + 业务模块"拆分。

| 模块 | 作用 |
| --- | --- |
| `infoq-admin` | Spring Boot 启动入口、全局配置加载、运行镜像构建 |
| `infoq-core` | BOM、通用常量、DTO、工具类、基础能力 |
| `infoq-plugin` | 加密、邮件、SSE、WebSocket、日志、OSS、文档、Redis 等插件 |
| `infoq-modules` | 业务模块，目前以 `infoq-system` 为主 |

### 3.1 关键配置文件

| 文件 | 用途 |
| --- | --- |
| `application.yml` | 全局基础配置：端口、日志、上传、Spring、Spring Security token、加密、Springdoc |
| `application-dev.yml` | 默认开发 profile 的数据库、Redis、邮件等 |
| `application-local.yml` | 本地 profile 的数据库、Redis、邮件等 |
| `application-prod.yml` | 生产部署使用的数据库、Redis、文件落盘等 |
| `logback-plus.xml` | 日志输出规则 |

profile 约定：

- `dev`：默认 Maven profile；构建时把 `application.yml` 的 `@profiles.active@` 过滤为 `dev`。用 `-P prod` 构建时默认值会变为 `prod`，运行参数仍可显式覆盖。
- `local`：运行 jar 时显式传 `--spring.profiles.active=local`。
- `prod`：部署和打包时使用。

`application-local.yml` 属于开发者本地配置，允许按个人调试环境指向本地或远端依赖。使用 `tools/resolve_backend_local_mcp_env.mjs` 的工具优先选择 local 配置，否则选 dev；CRUD E2E 则只接受 local。具体 profile、URL、env 覆盖以各入口解析器为准，不能把静态配置选择当作运行实例的真实配置。共享文档、示例命令和 skill 不得暴露个人测试环境的私有地址、账号或密码。

共享真值端口保持为 `8080`。若开发者本地为了避开已有服务冲突，临时把 backend 改到 `8081` 或其他端口，应通过 `--server.port=<port>` 或 test-cli 本地栈入口的 `--backend-port <port>` 显式覆盖，而不是长期改写共享默认值。

共享示例的推荐基线保持为本地可复现环境：

- MySQL：`127.0.0.1:3306/infoq`
- Redis：`127.0.0.1:6379/0`

## 4. 认证与登录链路

当前登录链路以 `AuthController` 为核心，路径位于 `cc.infoq.system.controller.login.AuthController`。

### 4.1 认证接口

| 接口 | 作用 |
| --- | --- |
| `GET /auth/code` | 获取验证码 |
| `GET /auth/wechat-miniapp/enabled` | 查询微信小程序登录是否启用 |
| `POST /auth/login` | 登录 |
| `POST /auth/logout` | 退出登录 |
| `GET /auth/browser-session/csrf` | 同源浏览器 CSRF 引导 |
| `PUT /auth/browser-session` | 以显式 Bearer 绑定 HttpOnly 恢复 cookie |
| `POST /auth/browser-session` | 恢复原 JWT，不续期 |
| `DELETE /auth/browser-session` | 撤销浏览器会话并清当前 scope cookie |
| `POST /auth/register` | 注册 |
| `POST /auth/email/code` | 发送自助认证邮件验证码 |
| `POST /auth/forgot-password` | 重置密码 |
| `GET /auth/invite/code/check` | 校验邀请码 |
| `GET /auth/oauth/providers` | 查询公开 OAuth Provider |
| `GET /auth/oauth/{provider}/authorize` | 发起 OAuth 授权 |
| `GET /auth/oauth/{provider}/callback` | 处理 Provider 回调 |
| `POST /auth/oauth/ticket` | 消费短期登录 ticket |

`/auth/logout` 需要当前会话，不能作为免登录探针。公开注册、邮件、忘记密码和 OAuth 的可用性受后端配置控制；`GET /auth/code` 同时返回验证码及公开能力位。

双管理端只记用户名，access token 仅内存。浏览器会话专用资源按 `clientid` 与
`X-InfoQ-Browser-Session: react|vue` 隔离；写方法由框架 CSRF 与精确 Origin
保护，普通业务 API 仍只认 Bearer。首载恢复、用户和动态路由完成后才建立实时
连接；只有恢复 POST 的 HTTP401 进入匿名，403/503/网络故障显式失败并等待重试。
生产 Origin 来自 `INFOQ_PUBLIC_BASE_URL`，Cookie Path 必须对应外部 API
前缀，生产 Secure/HTTPS；配置和错误合同见 [认证规范](specs/auth/spec.md)。

### 4.2 登录做了什么

`POST /auth/login` 的关键行为：

1. 请求体按 JSON 解析。
2. 提取 `clientId` 和 `grantType`。
3. 查 `sys_client`，验证客户端存在、状态正常、授权类型匹配。
4. 调用对应认证策略执行登录。
5. 登录成功后，通过 `ScheduledExecutorService` 延迟触发欢迎消息；如果 `sse` 插件开启，会向当前用户推送登录欢迎信息。

### 4.3 和前端的配套约定

- 管理端默认使用 `VITE_APP_CLIENT_ID`。
- 管理端默认使用各自 `.env.development` 中的客户端配置。
- 当前代码里登录请求默认 `grantType=password`。
- 如果你改了 `sys_client`、`clientId`、加密开关或 RSA 密钥，React 与 Vue 管理端也必须同步调整。

## 5. 菜单、权限与路由来源

管理端不是把所有路由硬编码在前端，而是走"后端菜单数据 -> 前端动态路由"的模式。

### 5.1 菜单真值

- 表：`sys_menu`
- 初始数据：`sql/infoq_scaffold_3.0.0.sql`
- 前端获取接口：`GET /system/menu/getRouters`

### 5.2 当前核心菜单

- 系统管理：用户、角色、菜单、部门、岗位、字典、参数、通知、文件、客户端、邀请码
- 系统监控：在线用户、登录日志、操作日志、定时任务、任务日志、缓存、服务监控、连接池监控
  连接池监控基于 `Hikari + dynamic-datasource` 原生实现，但对外接口已收敛为安全摘要字段，不向前端返回 JDBC URL、账号、驱动类和连接池实现细节。

### 5.3 这意味着什么

- 新增后台页面时，通常不只要写 Controller / Service / 前端页面，还要补菜单数据和权限标识。
- `sys_menu.component` 的值必须和管理端可解析的组件路径约定一致，例如 `system/user/index`、`monitor/cache/index`、`monitor/server/index`、`monitor/dataSource/index`。

## 6. 控制器能力地图

从 `infoq-system` 当前控制器可以看到主要边界如下：

- 登录与基础入口：`AuthController`、`BrowserSessionController`、`CaptchaController`、`OAuthController`、`IndexController`
- 系统管理：`SysUserController`、`SysRoleController`、`SysMenuController`、`SysDeptController`、`SysPostController`、`SysDictTypeController`、`SysDictDataController`、`SysConfigController`、`SysNoticeController`、`SysOssController`、`SysOssConfigController`、`SysClientController`、`SysProfileController`、`SysInviteCodeController`、`SysOauthIdentityController`、`SysMessageController`
- 监控：`SysUserOnlineController`、`SysLoginInfoController`、`SysOperLogController`、`SysJobController`、`SysJobLogController`、`CacheController`、`ServerController`、`DataSourceController`、`HealthController`

其中：

- `GET /monitor/server` 返回 CPU、内存、JVM、服务器信息和磁盘状态。
- `GET /monitor/dataSource` 返回 Hikari 连接池运行态数据；实现基于本项目 `Hikari + dynamic-datasource`，并支持开发环境 `p6spy` 包装链解包，不接 `Druid` 控制台。

## 7. 插件与可配置能力

插件目录位于 `infoq-plugin`，但它们不是都"默认强启"。当前可按配置控制的关键能力包括：

| 能力 | 关键配置 |
| --- | --- |
| API 接口加密 | `api-decrypt.enabled` |
| 字段或数据加密 | `mybatis-encryptor.enable` |
| 邮件 | `mail.enabled` |
| SSE | `sse.enabled` |
| WebSocket | `websocket.enabled` |
| 接口文档 | `springdoc.api-docs.enabled` |

插件治理的详细矩阵见 [Skills 与插件](./SKILLS.md) 的插件目录章节。

> 接口文档使用 `io.github.vpelikh:springdoc-openapi-starter-webmvc-api:5.1.0`，其 Swagger 链路基于 Jackson 3；业务 JSON、Redis、MVC 与 OpenAPI 文档统一使用 Jackson 3。

## 8. 当前默认的基础安全与校验策略

从 `application.yml` 和公共代码可确认：

- `spring.jackson.deserialization.fail_on_unknown_properties = true`，Jackson 3 遇到未知字段会显式失败，统一规则由 `infoq-plugin-jackson` 配置。
- `xss.enabled = true`，默认启用 XSS 过滤。
- `captcha.enable = true`，默认开启验证码。
- `api-decrypt.enabled = true`，默认开启接口加密。
- `springdoc.api-docs.enabled = true`，默认启用接口文档能力。

这几项都直接影响联调体验：

- 关闭前端加密但保留后端加密，会导致登录失败。
- 直接给后端发结构不对的 JSON，不会被静默吞掉。
- 验证码接口异常时，登录链路大概率一起异常。

## 9. 管理端共通机制

Vue 与 React 管理端共享同一套后端、同一套菜单权限和大部分业务模块，只在技术栈、目录组织和页面实现方式上不同。

### 9.1 登录与授权

- 先请求 `GET /auth/code` 获取验证码。
- 再调用 `POST /auth/login` 进行登录。
- 默认会携带 `clientId` 和 `grantType=password`。
- 登录成功后请求 `/system/user/getInfo` 和 `/system/menu/getRouters`。

### 9.2 动态菜单

- 菜单真值来自后端 `sys_menu`。
- 前端不会把所有业务路由写死在本地。
- 新增页面时，除了前端组件，还要考虑菜单数据和权限标识。

### 9.3 请求封装

两套管理端的请求层都做了这些事：

- 自动带 token 和 `clientid`
- 给 GET 请求拼 query string
- 拦截短时间重复的 POST / PUT
- 根据开关对请求体和响应体做 RSA + AES 加解密
- 统一处理 401、超时、服务端错误、文件下载

### 9.4 `/dev-api` 代理

- `.env.development` 中 `VITE_APP_BASE_API` 默认是 `/dev-api`
- `vite.config.ts` 里会把它代理到 `VITE_APP_PROXY_TARGET` 或默认的 `http://localhost:8080`
- 共享默认后端端口是真值 `8080`；如果开发者本地为了避冲突临时改成 `8081`，必须同步显式覆盖 `VITE_APP_PROXY_TARGET`，不要把 `8081` 固化进共享配置

如果代理目标没配对，页面能打开，但所有接口都会失败。

## 10. 管理端差异

| 维度 | Vue 管理端 | React 管理端 |
| --- | --- | --- |
| 工作区 | `frontend-vue` | `frontend-react` |
| UI 组件库 | Element Plus | Ant Design |
| 路由入口 | `src/router/index.ts` | `src/router/AppRouter.tsx` |
| 动态路由转换 | Vue Router 原生路由对象 | `route-transform.ts` + `BackendRouteView.tsx` |
| 状态管理 | Pinia | Zustand |
| 主要页面目录 | `src/views` | `src/pages` |
| 公共能力目录 | `src/plugins`、`src/utils` | `src/utils`、`src/hooks`、`src/layouts` |
| 测试命令 | `pnpm run test:unit` | `pnpm run test` |

## 11. Vue 管理端

### 11.1 关键目录

| 目录 | 作用 |
| --- | --- |
| `src/views` | 页面级视图 |
| `src/components` | 复用组件 |
| `src/api` | API 封装 |
| `src/router` | 常量路由和动态路由入口 |
| `src/store` | Pinia store |
| `src/plugins` | `auth`、`cache`、`download`、`modal`、`svgicon`、`tab` 等 |
| `src/utils` | 请求、加密、权限、字典、工具函数 |

### 11.2 固定路由

`src/router/index.ts` 声明 `/login`、`/oauth/callback`、`/register`、`/forgot-password`、`/index`、`/user/profile`、`/message-center`、`/401`、`/redirect/:path(.*)` 和 catch-all 404。`/404` 只是触发 catch-all 的测试地址。固定定义不等于免登录，`src/permission.ts` 的公开认证白名单决定访问边界；剩余业务路由依赖后端动态菜单。

### 11.3 请求层特性

`src/utils/request.ts` 里的关键行为：

- 自动补 `Authorization` 和 `clientid`
- 写入 `Content-Language`
- 开启重复提交保护
- 根据 `isEncrypt` 和 `VITE_APP_ENCRYPT` 决定是否加密
- 登录过期时通过对话框引导重新登录

## 12. React 管理端

### 12.1 关键目录

| 目录 | 作用 |
| --- | --- |
| `src/pages` | 页面级组件 |
| `src/layouts` | 主框架布局 |
| `src/api` | API 封装 |
| `src/router` | 路由入口、守卫、动态路由转换、组件映射 |
| `src/store` | Zustand store |
| `src/hooks` | 自定义 hooks |
| `src/utils` | 请求、鉴权、缓存、弹窗、工具函数 |

### 12.2 固定路由

`src/router/AppRouter.tsx` 固定声明 `/login`、`/oauth/callback`、`/register`、`/forgot-password`、`/401`、`/redirect/*`、`/index`、`/user/profile`、`/message-center` 与 catch-all。首页、个人中心和消息中心位于 `AuthGuard` 内；受保护布局内的其他路径由 `BackendRouteView` 解析，无法匹配页面时展示 404。

`BrowserRouter` 使用 `import.meta.env.BASE_URL` 设置 `basename`，与 Vite 构建 base 同源。OAuth API 的 redirect 是不含 origin、带部署前缀一次的安全站内浏览器路径，进入 Router navigate 前移除一次前缀，再由 basename 添加。只有未提供 redirect 才默认 `/index`；非法输入在登录、授权或 ticket 交换前明确失败。组件回归与目标环境的刷新、代理链路验收分别记录，见[测试政策](./TESTING.md)。

### 12.3 动态路由转换

`src/router/route-transform.ts` 会负责：

- 补全各级菜单的地址，生成侧栏、顶部导航、面包屑和搜索共用的菜单
- 保留外部网址并在新窗口打开，`InnerLink` 在系统内显示
- 检查重复路由名称 / 路径冲突并提示，不阻断进入系统
- 构造"地址 -> 页面"索引；菜单中没有的地址显示 404，不按地址推测页面

这层存在的意义是：后端菜单字段沿用统一约定，React 端再把这些字段解释成 React Router 可用的结构。

### 12.4 请求层特性

`src/utils/request.ts` 的整体能力和 Vue 基本一致：自动带 token、`clientid`；重复提交防抖；可选加密；401 弹窗重登录；统一错误提示；文件下载。

### 12.5 构建与分包真值

React admin 的分包真值在 `frontend-react/vite.config.ts` 的 `build.rollupOptions.output.manualChunks`：

- 当前策略使用 `vendor-react`、`vendor-shared`、`vendor-media`；ECharts 按 `vendor-echarts-charts`、`vendor-echarts-components`、`vendor-echarts-core`、`vendor-echarts-render` 分组，另有 `vendor-antd-infra`、`vendor-rc-table`、`vendor-rc-picker`、`vendor-rc-form`、`vendor-rc-tree`、`vendor-rc-overlay`。这些是配置中的分组名称，实际 chunk 以构建结果为准。
- `src/router/AppRouter.tsx` 中守卫、布局、动态页面入口及登录、自助认证、OAuth 回调、首页、消息中心、错误和重定向页面均使用 `lazy()`；业务页面还通过组件映射懒加载。
- 处理 chunk warning 时保留「按路由边界拆 + 按 rc 重模块拆」的思路，不要回到按 `antd/es/*` 或 `antd/lib/*` 细粒度手工拆包；旧策略容易触发 circular chunk warning。
- 审查 `pnpm --dir frontend-react run build:prod` 的真实输出，定位 circular chunk 与大 chunk 警告；脚本没有把所有 warning 自动转换为失败。构建成功不能代替浏览器加载、路由和性能验证，也不能靠提高阈值消除问题。

## 13. 如何新增一个后台页面

建议按这个顺序做：

1. 后端先补接口和权限。
2. 如需出现在左侧菜单，补 `sys_menu` 数据或菜单管理配置。
3. Vue 端在 `src/views/...` 新建页面，React 端在 `src/pages/...` 新建页面。
4. 保证后端菜单里的 `component` 字段沿用现有路径约定，例如 `system/user/index`。
5. 如果页面有表格、表单、导出、权限控制，复用当前请求层、字典能力和上传 / 下载工具。
6. 跑对应单测和构建。

## 14. 调试与排障建议

### 14.1 启动失败

优先看：

- `application-*.yml` 是否选对 profile
- 数据库 / Redis 是否可连
- `logback-plus.xml` 输出的异常栈

### 14.2 登录失败

优先检查：

- `/auth/code` 是否正常
- `sys_client` 中的 `clientId`、`grantType`、`status`
- 前端和后端加密开关是否一致
- 验证码、账号状态、密码是否正确

### 14.3 菜单不显示

优先检查：

- `/system/menu/getRouters` 返回值
- `sys_menu` 数据
- 用户角色 / 权限
- 前端页面组件路径是否和 `component` 字段一致

## 15. 本地入口与最小闭环

| 服务 | 默认地址或命令 |
| --- | --- |
| 后端 | `http://127.0.0.1:8080` |
| Vue 管理端 | `pnpm --dir frontend-vue run dev` |
| React 管理端 | `pnpm --dir frontend-react run dev` |
| Nginx 聚合入口 | `/vue/`、`/react/`、`/prod-api/` |

配置与验证入口：

- 后端环境配置位于 `backend/infoq-admin/src/main/resources/`。
- Vue 环境变量位于 `frontend-vue/.env.*`。
- React 环境变量位于 `frontend-react/.env.*`。
- 使用 `node tools/validate_utf8.mjs` 做仓库编码校验。
- 后端使用 `node tools/backend_mvn.mjs -- ...`，前端使用 pnpm 执行测试、lint 和构建。

后端开发最小闭环：

1. 修改 Controller / Service / Mapper / Entity 或配置。
2. 先本地跑主流程，确认接口能调用。
3. 跑定向 Maven 测试。
4. 再做打包或更大范围验证。

```bash
node tools/backend_mvn.mjs -- clean install -DskipTests
java -jar backend/infoq-admin/target/infoq-admin.jar --spring.profiles.active=dev
java -jar backend/infoq-admin/target/infoq-admin.jar --spring.profiles.active=local
node tools/backend_mvn.mjs -- -pl infoq-modules/infoq-system -am -DskipTests=false test
node tools/backend_mvn.mjs -- clean package -P prod -pl infoq-admin -am
```

## 16. 相关文档

- 本地搭建与验证：[开发指南](../DEV_GUIDE.md)
- 部署参数：[部署指南](../deploy/README.md)
- 插件治理矩阵：[Skills 与插件](./SKILLS.md)
- 稳定需求规格：[docs/specs](./specs/README.md)
