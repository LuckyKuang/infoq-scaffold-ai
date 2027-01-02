# AGENTS.md
|IMPORTANT: Prefer retrieval-led reasoning over pre-training-led reasoning for any project tasks. Read repository files before relying on framework pretraining data.
|Scope:本文件适用于 `frontend-vue` 及其子目录，用于把根规则收窄到 Vue admin 语境。
|Stack:Vue 3.5.48|TypeScript 6.0.3|Vite 8.4.6|Element Plus 2.14.10|Pinia 4.1.1|Vue Router 5.7.7|Vitest 5.1.2
|Workspace Layout:src/views|src/components|src/api|src/store|src/router|src/utils|src/plugins|tests
|Environment Baseline:Node 26.15.1|Docker builder 固定 node:26.15.1|pnpm >=12.31.0 <13|packageManager pnpm@12.31.0
|Runtime Config:Vue admin production 镜像是环境无关产物，运行期从同源 `/config.js` 读取 API、标题、客户端、开关与两组浏览器 RSA；部署期由受控配置渲染并挂载，target RSA 由 `tools/production_config.mjs check --scope deploy` 校验。|`VITE_APP_*` 只用于本地 dev/build 默认值，不得把生产密钥固化进镜像；后端请求私钥不得进入 `/config.js`。|浏览器协议私钥是公开内容，公网仍须 HTTPS，静态产物与运行时配置检查不能替代真实登录验收。
|Runtime Baseline:Vue admin 联调默认以后端 `http://127.0.0.1:8080` 为共享真值。|若开发者本地为避开冲突临时把 backend 改到 `8081` 或其他端口，必须显式设置 `VITE_APP_PROXY_TARGET` 或使用 test-cli 本地栈入口的 `--backend-port <port>` 对齐。|不得把一次性本地端口固化进共享默认配置。
|Browser Session:access token 仅内存，启动删除旧 Admin-Token；只记用户名，不读写持久密码。|专用同源资源使用 vue scope，bind 成功后才提交认证状态；restore 仅 HTTP401 进入匿名，403/503/网络错误显式失败；失效与退出收口动态路由、实时连接和晚到响应。|部署 Origin/Cookie Path/Secure 必须与代理一致；验证与反模式见 doc/browser-session-testing.md。
|Package And Formatting:默认使用 pnpm。|遵循本地 eslint 与 prettier 配置，前端使用 2-space formatting。|source、env、test files 保持 UTF-8。
|Working Directory:本文件中的命令默认从仓库根目录执行；若已在对应工作区内，请按命令中的显式路径自行调整。
|Commands:install=cd frontend-vue && pnpm install|dev=cd frontend-vue && pnpm run dev|test=cd frontend-vue && pnpm run test:unit|coverage=cd frontend-vue && pnpm run test:unit:coverage|lint=cd frontend-vue && pnpm run lint:eslint|lint:fix=cd frontend-vue && pnpm run lint:eslint:fix|build=cd frontend-vue && pnpm run build:prod|types=cd frontend-vue && pnpm run type-check
|OpenSpec Routing:分级执行。|L3(强制):Vue admin 新功能、API 契约变更、跨工作区交付，编码前先创建或定位 `openspec/changes/<change-id>/`。|L2(Lite):单 Vue admin 行为变更且不改 API 契约，至少维护 `proposal.md`+`tasks.md`。|L1(可豁免):单 Vue admin 小修复且不改契约、改动范围 <=3 files 可不建 OpenSpec，但必须先写 acceptance contract。|不确定分级时默认 L3。|OpenSpec 文档正文默认中文，路径名称/命令/文件名保持英文原样。|实现与验证以 full artifacts 或 Lite artifacts 为准。
|Component Boundary:优先使用 Element Plus 和现有 Vue patterns，再考虑自定义组件。|组件选型、API 与版本兼容核验遵循仓库根 `docs/DESIGN.md` 的「组件选型与 API 核验」章节，组件库版本以本工作区 `package.json` 与 lockfile 为准。|本工作区不要套用 React 或 Ant Design 规则。
|Testing Boundary:Vue admin 单测与 coverage 工作使用 test-cli；本工作区只加载其 Vue admin 相关参考。|`src/api/**/*.ts`、`src/plugins/**/*`、`src/router/**/*`、`src/utils/request*` 改动必须补 targeted tests。|页面与会话流程写在 `tests/pages`：使用真实 Element Plus、路由、Pinia、权限指令和请求封装，只用 `tests/support/backend.ts` 在网络边界替换后端；按用户看到的名称操作与断言，禁止 mock 接口模块、页面组件或调用组件内部方法；未登记的接口、Vue 警告和未处理异常都算失败。|其他单测保持 deterministic Vitest + Vue Test Utils 断言。|改动页面用例后运行 `pnpm run test:mutation <页面路径>` 核对用例能发现业务改动。
|Verification:Vue 行为变更先验证 main flow，再根据影响范围跑 targeted 或 full unit tests，然后 lint，最后 production build。|渲染流程如 `/login`、route guards、request interceptors、shared views 受影响时使用 test-cli。|本地 backend + Vue admin 栈启动或重启也归 test-cli，显式传 `--client vue`。|若本地临时改 backend 端口，运行态验证必须显式传递 override，不能假定 helper 会从共享配置文件自动猜出开发者私人端口。
|Boundaries:Vue admin 专属规则只留在本工作区；React admin 规则归 `frontend-react`。
|Doc Entrypoints:`README.md`|`doc/architecture.md`|`doc/data-flow.md`|`doc/browser-session-testing.md`|`src/README.md`|`src/api/README.md`|`src/router/README.md`|`src/store/README.md`|`src/views/README.md`
|Doc Sync Rule:工作区定位、全局守卫、动态路由装配、请求封装、页面分组或 Pinia 边界变更时，先更新离代码最近的 `src/*/README.md`，再同步 `README.md`、`doc/*.md` 与本文件；信息不足时回退为“当前实现说明”。
