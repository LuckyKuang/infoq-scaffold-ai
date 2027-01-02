# CI 验证覆盖

本文件说明仓库当前的 CI 工作流、覆盖范围、本地等价命令与发布门禁。工作流文件是
执行真值；本文件只描述约定与维护边界。

## 1. 工作流

| 工作流 | 触发 | 作用 |
| --- | --- | --- |
| `.github/workflows/ci.yml` | push / PR / 手动 | UTF-8、README 同步、版本一致性、文档链接、后端构建与单测、双管理端 lint/test/build |
| `.github/workflows/linux-docker-acceptance.yml` | 手动 | 全新 owned project 的真实受控构建、TLS/鉴权/浏览器/私有对象、备份恢复、应用回滚与清理 |
| `.github/workflows/security-scan.yml` | push `master`/`main` / PR / 每周 / 手动 | CodeQL（Java、JavaScript/TypeScript）与依赖审查 |
| `.github/workflows/backend-mutation.yml` | 每周 / 手动 | 逐处改坏后端核心模块，确认单测至少发现 90% |
| `.github/workflows/release.yml` | `v*` tag | 版本门禁、后端验证；RC 源码预览 / 正式双管理端受控产物与 GitHub Release |

## 2. 维护检查

`ci.yml` 的 `repository-gates` job 是所有构建 job 的前置门禁：

- `node tools/validate_utf8.mjs`
- `node tools/check_readme_sync.mjs`
- `node tools/check_release_version.mjs`
- `node tools/check_doc_links.mjs`

后端 job：

```bash
node tools/backend_mvn.mjs -- -B -ntp -DskipTests=false clean verify -P dev,coverage
node tools/backend_mvn.mjs -- -B -ntp -DskipTests=false clean package -P prod
```

Surefire groups 跟随 Maven profile：`dev` 执行完整业务单测，`prod` 执行真实生产过滤配置的日志回归。两轮必须分别通过，不能把 `prod` 组的配置测试当作完整业务测试；精确安全/Push logger 的 INFO 须在真实 Logback 中有效，其余业务仍保持 WARN。测试日志统一写入 `tmp/`。

黑盒测试按类名首字母分三组依次运行，每组 4 个进程；任何一组接近 60 秒上限时继续拆分，不得提高超时。用 `-Dtest` 指定测试时不分组。

黑盒测试默认使用 H2。涉及 SQL、字符集、时间精度或锁的改动，还要在真实 MySQL 8.4 上跑同一套用例：准备一个可丢弃的 MySQL（启动参数与 `deploy/docker/docker-compose.yml` 一致，只监听本机端口），设置环境变量后照常构建：

```bash
export BLACKBOX_DATABASE_DRIVER=com.mysql.cj.jdbc.Driver
export BLACKBOX_DATABASE_USERNAME=root BLACKBOX_DATABASE_PASSWORD='<password>'
export BLACKBOX_DATABASE_URL='jdbc:mysql://127.0.0.1:33306/blackbox_${PID}?createDatabaseIfNotExist=true&serverTimezone=GMT%2B8&rewriteBatchedStatements=true&allowPublicKeyRetrieval=true&nullCatalogMeansCurrent=true'
node tools/backend_mvn.mjs -- -B -ntp -DskipTests=false clean verify -P dev,coverage
```

`${PID}` 由 Spring 替换为进程号，必须用单引号原样传入，使每个测试进程使用独立的库，结束后自动删除。用例会清空整个库，因此只接受名称以 `blackbox_` 开头的空库，连到其他库会直接报错。

`coverage` profile 在 `infoq-admin` 的 `verify` 阶段合并全部模块的 JaCoCo 执行数据并检查门槛；黑盒测试在 `infoq-admin` 运行却覆盖其他模块，单模块报告不能代表真实覆盖。门槛只能提高，不能为通过而降低或增加排除项：

| 范围 | 行 | 分支 | 粒度 |
| --- | --- | --- | --- |
| 核心：`infoq-system`、`infoq-core-data` 的 Mapper、`infoq-plugin-security`/`oauth`/`quartz`/`mybatis` | 100% | 100% | 逐类 |
| 其余后端模块 | 95% | 90% | 合计 |

自动生成的转换类与 `domain` 下的纯数据对象不计入。未达标时构建失败并列出类名，明细见 `backend/infoq-admin/target/site/coverage/`。门槛需要全部模块的单测数据，不能与 `-pl`、`-Dtest`、`-DskipTests` 组合使用。

覆盖率只说明代码被执行过。`backend-mutation.yml` 每周用 PIT 逐处改坏核心模块（范围同上表第一行），确认至少 90% 的改动会让某个单测失败；耗时较长，不阻断 PR。本地执行：

```bash
node tools/backend_mvn.mjs -- -B -ntp clean test -P dev,mutation
node tools/check_mutation_report.mjs --min 90 --survivors
```

同一处改动可能由模块单测或 `infoq-admin` 的黑盒测试发现，因此各模块分别运行，再由 `check_mutation_report.mjs` 合并判断；缺少任一模块报告即失败。只核对部分类时加 `-Dmutation.classes=cc.infoq.system.service.impl.SysUser*`。修改该脚本时先运行 `node tools/test_mutation_report.mjs`。存活的改动要么补业务断言，要么确认与原代码等价（例如条件已由逻辑删除或数据库约束保证），不得降低门槛。

CI 与 Release 的 backend job 在 JDK 25 setup 后运行 `node tools/setup_ci_maven.mjs`，从 Apache Maven Central 下载固定 Maven `3.10.3` 并核验仓库内固定 SHA-512；解压产物只放在 `tmp/ci-maven/`，实际执行版本验证成功后才写入 Actions 的 `GITHUB_ENV`/`GITHUB_PATH`。任何网络、校验、解压、权限或版本错误均阻止后续构建，不使用 runner 浮动默认 Maven；`backend_mvn.mjs` 的 JDK 25 与 Maven 3.10.x 检查保持有效。安全扫描 `build-mode: none` 不运行 Maven，故无需安装。

修改 Maven 安装入口或工作流构建环境时，先运行 `node tools/test_setup_ci_maven.mjs`：真实固定发行包安装与版本探测必须通过，HTTP/网络/坏 SHA-512/损坏归档/缺失或不可执行命令/错版本须失败且不写入环境文件。测试依赖 Maven Central 下载能力与本机可用 Java，证据写入 `tmp/ci-maven-tests/`；缺失依赖须明确报告，不能放宽版本或哈希校验。Repository Gates 执行该回归，实际 backend job 还使用仓库 runner dry-run 记录选中的 JDK/Maven。

双管理端矩阵：

| 工作区 | 检查 |
| --- | --- |
| `frontend-vue` | `pnpm run test:unit:coverage`、`pnpm run lint:eslint`、`pnpm run build:prod`、`pnpm run type-check` |
| `frontend-react` | `pnpm run test:coverage`、`pnpm run lint`、`pnpm run build:prod`、`pnpm run type-check` |

两端的覆盖率门槛写在各自的 `vitest.config.ts`，标准与后端一致，未达标时命令失败。门槛只能提高，不能为通过而降低或增加排除项：

| 范围 | 行 | 分支 |
| --- | --- | --- |
| 核心：登录、注册、找回密码、第三方登录、会话与权限，以及用户、角色、菜单、部门、邀请码、定时任务页面（清单为配置中的 `core`） | 100% | 100% |
| 全部源文件合计 | 95% | 90% |

只排除静态资源、类型声明和启动入口（`src/main.ts`、`src/main.tsx`）。用例能否发现页面被改坏，用 `pnpm run test:mutation` 手动核对，见 [TESTING.md](./TESTING.md) 第 6.2 节；耗时较长，不进入 CI。

依赖安装统一 `pnpm install --frozen-lockfile`，Node 由 `.node-version` 固定为
`26.15.1`，pnpm 由根 `package.json` 的 `packageManager` 固定为 `12.31.0`；
CI 通过 `pnpm/action-setup` 的 `package_json_file` 直接读取该字段。

`admin-frontend` 的 CI 构建是通用构建：Vue/React 不读取生产 RSA/env，也不内嵌 `config.js`；构建后由 `production_config.mjs check-artifact` 核验 `production-build.json` 的 `runtimeConfig=true`、固定 context path、入口完整和镜像未内置运行时配置。CI fixture 仅用于隔离验证，不进入 Release。正式镜像由 tag workflow 构建，部署时再从受控环境渲染 `config.js`。

## 3. 本地等价入口

| CI 覆盖 | 本地命令 |
| --- | --- |
| UTF-8 | `node tools/validate_utf8.mjs` |
| README 结构 | `node tools/check_readme_sync.mjs` |
| 版本一致性 | `node tools/check_release_version.mjs` |
| 文档链接 | `node tools/check_doc_links.mjs` |
| 后端构建与单测 | 依次运行 `node tools/backend_mvn.mjs -- -B -ntp -DskipTests=false clean verify -P dev,coverage` 与 `node tools/backend_mvn.mjs -- -B -ntp -DskipTests=false clean package -P prod` |
| Vue | `pnpm --dir frontend-vue run test:unit:coverage && pnpm --dir frontend-vue run lint:eslint && pnpm --dir frontend-vue run build:prod && pnpm --dir frontend-vue run type-check` |
| React | `pnpm --dir frontend-react run test:coverage && pnpm --dir frontend-react run lint && pnpm --dir frontend-react run build:prod && pnpm --dir frontend-react run type-check` |

`Makefile` 的 `test-docs` 覆盖上表的 UTF-8、README、版本与文档链接检查，并追加 `shortcut:` 欠账台账（`node tools/check_shortcut_debt.mjs --strict`）；`test-backend` 只跑单测，不包含 CI 的 clean/package，`test-vue`、`test-react` 覆盖各端 lint/test/build。本地 production build 输出通用产物，不要求前端构建凭据；真实登录与加密必须在部署后通过运行时 `config.js` 验证。常规 PR CI 不执行部署，手动 Linux workflow 执行隔离实机验收。

## 4. 平台覆盖

- `node-cli-platforms` 在 `ubuntu-latest`、`macos-latest`、`windows-latest` 运行 `test_production_ops.mjs` 与 `test_linux_acceptance.mjs`：验证跨平台参数/编排/文件边界与实际回环 HTTP；Docker/S3 使用明确 fixture。POSIX job 另跑 `node tools/test_production_config.mjs`；该测试在 macOS 固定使用 `/bin/bash` 并验证 3.2 基线，真实执行隔离安装/RSA/受控配置加载和失败完成标记，不只做语法检查。证据记录实际 shell 版本；该最小闭环不启动 Docker daemon 或真实业务栈。
- 同一矩阵以固定 Node/pnpm 安装 `skills/test-cli/scripts` 的 frozen 依赖和 Playwright Chromium，再运行 `node skills/test-cli/scripts/test_chrome_devtools_runtime.mjs`。该测试真实验证已安装 MCP 的 STDIO、四项显式审批工具的 schema、隔离页面诊断及客户端 stdin EOF 后的正常退出码、owned 进程退出和端口释放；失败即阻断，fixture 状态与日志作为失败 artifact 留存。本地命令相同，Chromium 前置安装见 [MCP工具升级SOP](MCP-SERVERS.md#2-与-repo-owned-cli-的边界)；本机通过不替代三个远程平台的实际结果。
- Windows job 额外显式使用 `shell: powershell` 并断言 major=5，执行 Node help/preview。只有实际远程该 job 通过才有原生 PowerShell 5.1 证据；WSL 不替代原生 Windows。
- Shell/容器生命周期只在支持的 POSIX 平台运行；矩阵不启动 Apple/WSL/Windows Docker，也不宣称覆盖其真实部署。
- `Linux Docker Isolated Acceptance` 只在手动 job 调用 `node tools/verify/linux_acceptance.mjs --run-id ci-<run> --execute`，具体检查和输入见 [生产运维](PRODUCTION-OPS.md)。完整性/cleanup state 不通过则 job 失败。
- 该 runner 将 MySQL/Redis/MinIO 数据目录转换为 owned named volumes；UID/GID 写入检查不覆盖生产 bind mount 新空目录初始化。独立入口 `tools/verify/first_install_acceptance.mjs` 已在 Colima 原生 ext4 完成真实 `install.sh`、bind 权限/读写与重启持久性验收；目标生产文件系统仍须复验，不能因 named volume workflow 通过而关闭。
- 2026-10-18 的 Colima 证据属于旧构建期配置/根+子路径架构，不能证明当前通用前端镜像、部署期 config.js 与随机管理员安装。当前候选必须在 Linux Docker 的固定 /vue/、/react/、管理员轮换、登录/加密和 owned 清理上重新执行；旧整栈与本地 CLI 结果不能替代新 tag 的真实 workflow。

版本发布工具回归由 Repository Gates 执行：`test_release_cli.mjs`、`test_bump_version.mjs`、`test_check_release_version.mjs`、`test_release_assets.mjs`、`test_release_policy.mjs`。Node CLI 三平台矩阵还实际运行 `test_release_cli.mjs`。本地 `push-cli check --profile ci|full` 同步包含发布检查；它不能替代远端三平台运行和安全扫描。

## 5. 发布门禁

tag workflow 复用与 CI 相同的版本门禁，并额外要求：

- `node tools/check_release_version.mjs --tag "$GITHUB_REF_NAME"` 通过。
- 后端先以 `-P dev` 完整执行业务单测，再以 `-P prod` 验证生产配置并打包；两轮均不得跳过或伪称测试覆盖。
- 正式版并行推送后端、Vue、React 三组 `linux/amd64,linux/arm64` 通用镜像到 GHCR；前端镜像不接收生产 RSA/env，运行时挂载部署期 `config.js`。
- RC 不构建或推送镜像，不上传 jar/部署包，不读取生产凭据；只创建 prerelease、non-latest、零附加资产的源码 Release。
- 正式版发布前由 `verify_release_assets.mjs` 校验精确三件资产：`infoq-admin.jar`、`infoq-deploy-<version>.tar.gz`、`SHA256SUMS`；逐项要求非空普通文件，并重新计算两个文件摘要，拒绝篡改、额外或缺失资产。
- 发布策略仅在 verify success 且 RC 的 publish-images skipped，或 verify success 且正式版 publish-images success 时放行；任何失败或取消都不创建 Release。
- 版本门禁拒绝空值、尾部垃圾、重复参数和冲突的 `--tag`/`--expect`；隔离回归：`node tools/test_check_release_version.mjs`。

Release 创建前使用 `publish --dry-run` 拒绝已有 Release，避免重跑覆盖；创建后自动执行 `release_cli verify` 读取实际 tag SHA、渠道、Latest 与资产元数据。资产内容摘要由发布前校验器负责，`verify` 的元数据结果不能替代下载或生产验收。

CI 不负责创建 tag；正式版 workflow 负责多架构镜像与 Release，生产部署仍由受控部署入口执行。发布 tag 由 `release-cli tag --version <version>`（`x.y.z` 或 `x.y.z-rcN`）默认预览，显式 `--execute` 才创建并推送；推送后自动 workflow 负责 Release，不能并发手工 `publish`。前端配置边界见 `docs/RELEASING.md` 第 5.1 节。
## 6. 安全扫描

- CodeQL Java/Kotlin 使用 `build-mode: none`，避免在扫描中重复 Maven 构建。
- CodeQL JavaScript/TypeScript 覆盖两个管理端源码。
- `Dependency Review` job 在安全工作流各触发场景对两个管理端及 `skills/test-cli/scripts` 运行完整 `pnpm audit --audit-level high`，包含运行时与 dev 依赖，不需要安装 node_modules；`high`/`critical` 或 registry 错误均阻断。先固定 Node/pnpm 基线再审计，不使用 registry-error 豁免或 advisory allowlist。工作区锁文件必须存在。
- PR 上再由 Dependency Review action 检查相对默认分支的依赖差异，`high` 及以上严重度阻断；增量图谱存在更新延迟，不能替代上述完整审计。push/定时/手动场景仅跳过比较 action，不跳过完整审计。
- Dependency Review 要求仓库启用 Dependency Graph；本仓库已开启图谱与 Dependabot alerts，自动安全升级 PR 未开启。实际 compare/job 失败仍按失败处理，不用配置开关代替运行证据。
- 本地对应命令为 `pnpm --dir frontend-react audit --audit-level high`、`pnpm --dir frontend-vue audit --audit-level high` 与 `pnpm --dir skills/test-cli/scripts audit --audit-level high`；`push-cli check --profile ci/full` 不包含远端安全扫描，发布前仍须单独运行这三项及等待当前 SHA 的 Security Scan。`--json` 用于留存完整分级报告，不能将其默认遇低级漏洞的非零退出码误判为 registry 失败，也不能把 API 错误解释成零漏洞。
- 修复依赖审计时，先保留官方公告、实际父链和共同安全版本，再选择上游允许范围内的最小可用补丁，核对 npm deprecation、peer 和锁文件完整性；用于生成候选的临时约束只留 `tmp/`，不得变成无必要的永久 override。无补丁的依赖优先通过上游安全版本或移除不必要的依赖链解决；若调整 lint 包装，须比较有效规则/parser/options/ignores并保留真实违规仍被拒绝的证据，不能删规则换取通过。之后 frozen install、完整 audit、相关测试/lint/受控构建和实际运行验收依次通过，再推送复验。
- Security Scan 默认只读 `contents`，仅两个 CodeQL job 获得 `security-events: write` 与 `actions: read`；Dependency Review 不继承写权限。
- 安全扫描失败按真实失败处理，不得通过关闭 job 或降低严重度阈值绕过。
- 1024 位 RSA 专用于验证生产预检必须拒绝弱密钥的 Node/Java 负例；保留生成与拒绝断言。对 `tools/test_production_config.mjs` 和 `ProductionApiKeyValidatorTest.java` 的两条对应告警已逐条按 `used in tests` 分类，证据保留在本地 `tmp/`。不得由此排除整个测试目录或关闭查询；后续告警须重新核对实际数据流。
- `.github/dependabot.yml` 每周检查 GitHub Actions、`backend` Maven、两个管理端及 `skills/test-cli/scripts` npm/pnpm；Actions 更新分组，其他生态的 open PR 上限各为 5。它不覆盖 Docker 镜像、工具安装器或根目录开发依赖，不能当作完整供应链审计。升级 PR 仍须遵守固定 Node/pnpm 基线并通过 lockfile 与相应检查。

### Dependabot 冷缓存与发布冷却期

触发条件：Dependabot 报 `ERR_PNPM_NO_MATURE_MATCHING_VERSION`，而本地更新成功。先保存远端完整命令、目标依赖、锁定版本及 `minimum-release-age`，将 package/lock/patches 复制到新的 `tmp/` 目录，并将 `npm_config_store_dir`、`npm_config_cache_dir`、`npm_config_state_dir` 指向三个新的隔离目录，使用固定 Node/pnpm 重放原命令。热元数据缓存可能保留过新锁定版本，本地退出0不能替代冷缓存复现。核对官方 registry 发布时间、父依赖允许范围和安全公告，再以 pnpm 在副本中生成满足同一冷却期的最小传递解析；不能关闭冷却期、加排除项或更新无关父包。

例如本次远端使用72小时，即 `--config.minimum-release-age=4320`；先在冷缓存副本重放 `pnpm update globals@17.13.0 --lockfile-only --no-save -r --config.minimum-release-age=4320`，定位 browserslist 允许范围内的 electron-to-chromium 锁定版本。候选必须再用各自全新缓存验证这条命令和另一条原命令 `pnpm update @vue/compiler-sfc@3.5.44 --lockfile-only --no-save -r --config.minimum-release-age=4320`，以及 `pnpm install --frozen-lockfile --config.minimum-release-age=4320` 和完整 `pnpm audit --json --audit-level low`。同步 live 锁后还须相关单测/lint/受控构建与新产物运行验证，最后核对新 SHA 的实际远端工作流；不要把隔离候选、旧 SHA 失败重跑或仅安装通过当作交付完成。

## 7. 失败处理

- 失败即阻断；不得通过削弱断言、放宽 mock、压警告或提高阈值让 job 变绿。
- 首次新增工作流或修改 action 版本后，必须观察一次真实运行结果。
- 工作流权限遵循最小化原则：普通 CI 只读；Release 仅在发布 job 写 `contents`。
- 工作流是远端执行真值；若本地等价矩阵不一致，先定位实际差异，再同步两侧，不能以本地成功覆盖远端失败。
- `push-cli` 的 `docs/full` 额外检查 agents 与 active OpenSpec，`ci` 对齐本文件 CI 检查内容；本地执行前需自行安装依赖并提供正确构建环境，不包含 runner 初始化。

## 8. 残余风险

- 已观察真实 PR CI/安全扫描：发现 runner Maven 浮动版本、macOS Bash 3.2 heredoc、Dependency Graph 未启用及 CodeQL 提示。修复须在新候选 SHA 重新完成全部 job 和 CodeQL aggregate 核验，单个语言扫描 job 成功不表示没有告警。
- Apple container、WSL2 Docker 的真实差异由部署验证覆盖；Linux Docker 有手动隔离 workflow，新增不代表已运行通过。
- 正式版 workflow 会推送 GHCR 多架构镜像；本机未运行 Docker/GHCR 时不能宣称镜像可用，必须核对实际 tag workflow 与镜像 manifest。
- 合并须满足实际默认分支保护；本仓库采用下述单人维护门禁，不要求独立人工批准。其他仓库若设置了独立或 CODEOWNER 审核，仍必须满足，不得用管理员权限绕过。本地通过或已启用安全配置均不代替当前 SHA 的远端结果。完整生产可信证书/秘密、Provider、告警接收和容量/RTO/RPO另需目标环境证据。

## 9. 单人维护合并门禁

本仓库 `master` 保留 PR 合并路径，人工必需批准数为 **0**，不要求 CODEOWNER 审核；管理员同样受保护，禁止直接推送、强推、删除分支或使用 `--admin` 绕过。启用自动合并，分支必须保持最新，以下 **11** 项检查按来源 GitHub App 设为必需：

| GitHub App | 必需检查 |
| --- | --- |
| `github-actions` | `Repository Gates`、`Backend Build`、`Admin Frontend (react)`、`Admin Frontend (vue)` |
| `github-actions` | `Node CLI (ubuntu-latest)`、`Node CLI (macos-latest)`、`Node CLI (windows-latest)` |
| `github-actions` | `CodeQL (Java/Kotlin)`、`CodeQL (JavaScript/TypeScript)`、`Dependency Review` |
| `github-advanced-security` | `CodeQL` |

这是 GitHub 远端设置，工作流 YAML 不会自动创建分支保护。更改 job 名称或新增合并门禁时，必须同步实际保护并回读检查来源、strict、审批数和管理员约束。执行合并仍需核对当前 SHA 的全部工作流及 CodeQL 聚合结果，不能只看到一个同名 check 成功就合并；有失败、取消、未完成或不可解释的跳过时停止。发布 tag 只指向后续验证通过的默认分支合并提交。
