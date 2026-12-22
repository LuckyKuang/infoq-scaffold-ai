# AGENTS.md
|IMPORTANT: Prefer retrieval-led reasoning over pre-training-led reasoning for any project tasks. Read repository files before relying on framework pretraining data.
|Scope:本文件适用于 `frontend-vue` 及其子目录，用于把根规则收窄到 Vue admin 语境。
|Stack:Vue 3.5.48|TypeScript 6.0.3|Vite 8.4.5|Element Plus 2.14.10|Pinia 4.1.1|Vue Router 5.7.6|Vitest 5.1.2
|Workspace Layout:src/views|src/components|src/api|src/store|src/router|src/utils|src/plugins|tests
|Environment Baseline:Node 26.15.1|Docker builder 固定 node:26.15.1|pnpm >=12.30.1 <13|packageManager pnpm@12.30.1
|Build Secrets:当 `VITE_APP_ENCRYPT=true` 时，Vue admin dev/build 环境必须提供 `VITE_APP_RSA_PUBLIC_KEY` 与 `VITE_APP_RSA_PRIVATE_KEY`。|production build 使用 INFOQ_PRODUCTION_CONFIG_FILE 指定受控配置，或显式 INFOQ_CONFIG_SOURCE=managed-environment，并由 tools/production_config.mjs 交叉校验两组独立2048位以上 RSA；后端请求私钥只参与校验，禁止进入前端产物或构建层。|临时 fixture 构建不等于生产配置验收；浏览器协议私钥是公开内容，公网仍须 HTTPS。
|Runtime Baseline:Vue admin 联调默认以后端 `http://127.0.0.1:8080` 为共享真值。|若开发者本地为避开冲突临时把 backend 改到 `8081` 或其他端口，必须显式设置 `VITE_APP_PROXY_TARGET` 或使用 test-cli 本地栈入口的 `--backend-port <port>` 对齐。|不得把一次性本地端口固化进共享默认配置。
|Browser Session:access token 仅内存，启动删除旧 Admin-Token；只记用户名，不读写持久密码。|专用同源资源使用 vue scope，bind 成功后才提交认证状态；restore 仅 HTTP401 进入匿名，403/503/网络错误显式失败；失效与退出收口动态路由、实时连接和晚到响应。|部署 Origin/Cookie Path/Secure 必须与代理一致；验证与反模式见 doc/browser-session-testing.md。
|Package And Formatting:默认使用 pnpm。|遵循本地 eslint 与 prettier 配置，前端使用 2-space formatting。|source、env、test files 保持 UTF-8。
|Working Directory:本文件中的命令默认从仓库根目录执行；若已在对应工作区内，请按命令中的显式路径自行调整。
|Commands:install=cd frontend-vue && pnpm install|dev=cd frontend-vue && pnpm run dev|test=cd frontend-vue && pnpm run test:unit|coverage=cd frontend-vue && pnpm run test:unit:coverage|lint=cd frontend-vue && pnpm run lint:eslint|lint:fix=cd frontend-vue && pnpm run lint:eslint:fix|build=cd frontend-vue && pnpm run build:prod
|OpenSpec Routing:分级执行。|L3(强制):Vue admin 新功能、API 契约变更、跨工作区交付，编码前先创建或定位 `openspec/changes/<change-id>/`。|L2(Lite):单 Vue admin 行为变更且不改 API 契约，至少维护 `proposal.md`+`tasks.md`。|L1(可豁免):单 Vue admin 小修复且不改契约、改动范围 <=3 files 可不建 OpenSpec，但必须先写 acceptance contract。|不确定分级时默认 L3。|OpenSpec 文档正文默认中文，路径名称/命令/文件名保持英文原样。|实现与验证以 full artifacts 或 Lite artifacts 为准。
|Component Boundary:优先使用 Element Plus 和现有 Vue patterns，再考虑自定义组件。|组件选型、API 与版本兼容核验遵循仓库根 `docs/DESIGN.md` 的「组件选型与 API 核验」章节，组件库版本以本工作区 `package.json` 与 lockfile 为准。|本工作区不要套用 React 或 Ant Design 规则。
|Testing Boundary:Vue admin 单测与 coverage 工作使用 test-cli；本工作区只加载其 Vue admin 相关参考。|`src/api/**/*.ts`、`src/plugins/**/*`、`src/router/**/*`、`src/utils/request*` 改动必须补 targeted tests。|优先 deterministic Vitest + Vue Test Utils 断言，并 mock Element Plus、router、storage、env 依赖。
|Verification:Vue 行为变更先验证 main flow，再根据影响范围跑 targeted 或 full unit tests，然后 lint，最后 production build。|渲染流程如 `/login`、route guards、request interceptors、shared views 受影响时使用 test-cli。|本地 backend + Vue admin 栈启动或重启也归 test-cli，显式传 `--client vue`。|若本地临时改 backend 端口，运行态验证必须显式传递 override，不能假定 helper 会从共享配置文件自动猜出开发者私人端口。
|Boundaries:Vue admin 专属规则只留在本工作区；React admin 规则归 `frontend-react`。
|Doc Entrypoints:`README.md`|`doc/architecture.md`|`doc/data-flow.md`|`doc/browser-session-testing.md`|`src/README.md`|`src/api/README.md`|`src/router/README.md`|`src/store/README.md`|`src/views/README.md`
|Doc Sync Rule:工作区定位、全局守卫、动态路由装配、请求封装、页面分组或 Pinia 边界变更时，先更新离代码最近的 `src/*/README.md`，再同步 `README.md`、`doc/*.md` 与本文件；信息不足时回退为“当前实现说明”。
