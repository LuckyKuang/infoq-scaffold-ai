# Admin 命令

各代码块独立从仓库根目录开始。页面用例用目录或文件名筛选，不需要写完整路径。

## 定向运行

```bash
cd frontend-vue
pnpm exec vitest --config vitest.config.ts --run tests/pages/system/user.test.ts     # 一个页面
pnpm exec vitest --config vitest.config.ts --run tests/pages/layout                  # 布局、标签页、实时推送
pnpm exec vitest --config vitest.config.ts --run tests/pages/session                 # 登录、会话、请求封装、动态菜单
pnpm exec vitest --config vitest.config.ts --run tests/pages/contract                # 与后端权限、字段规则、接口地址的对照
pnpm exec vitest --config vitest.config.ts --run --project unit                      # 不需要界面的工具函数
```

## 改坏检查

修改页面或用例后核对用例能否发现错误，选项说明见 `tests/tools/run-page-mutations.mjs` 开头。核心页面检出率不低于 90%。

```bash
cd frontend-vue
pnpm run test:mutation system/user/index login
pnpm run test:mutation src/store/modules/tagsView.ts src/plugins/tab.ts --tests=layout
```

它占用较多 CPU，不与全量单测同时运行，用 `--jobs=N` 限制数量。

## 全量质量门禁

```bash
cd frontend-vue
pnpm run test:unit:coverage
pnpm run lint:eslint
pnpm run build:prod
pnpm run type-check
```

`test:unit:coverage` 同时检查覆盖率门槛，只运行部分用例时不要加 `--coverage`。构建前先从仓库根目录执行 `node tools/validate_utf8.mjs`。production 构建保持环境无关，不读取目标环境 RSA，也不内嵌 `config.js`；构建后运行 `production_config.mjs check-artifact`。完整前置与验收边界见 `docs/TESTING.md`。

## 运行态后续验证

回到仓库根目录执行；以下命令会写 Redis 验证码种子与会话，只用于已授权测试环境。先设置 `LOGIN_CANDIDATES` 为已授权的隔离测试账号列表。

```bash
node skills/test-cli/scripts/run_admin_e2e.mjs --client vue --route-limit 1 --login-candidates "$LOGIN_CANDIDATES"
node skills/test-cli/scripts/captcha_login.mjs --backend-url http://127.0.0.1:8080 --json --login-candidates "$LOGIN_CANDIDATES"
node skills/test-cli/scripts/playwright_cli.mjs admin-route-probe --list-routes
```

`captcha_login.mjs` 需配置 `INFOQ_TEST_REDIS_*` 或 `--redis-*`，并与后端使用同一 Redis。

`run_admin_e2e.mjs` 自管本地栈，状态写入 `tmp/test-cli/e2e/stack/vue/state.json`，完成、失败或中断后按状态文件收口 owned 端口；手动启动的进程由开发者自行收口。详见 `references/runtime/admin-commands.md`。
