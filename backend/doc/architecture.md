# backend 架构说明

本文档是对当前代码结构的保守描述。

浏览器恢复资源由 security 插件承载 opaque 映射、固定 React/Vue scope 与 Spring CSRF，system 模块提供控制器和退出审计，web 模块在 SecurityFilterChain 前处理严格资源 CORS。普通业务 API 不增加 cookie 认证，部署属性和事务撤销边界见 [浏览器恢复会话](./browser-session.md)。

- 只写仓库里已经能直接确认的模块关系和装配行为。
- 不把未验证的插件链路包装成“既定平台能力”。
- 如果未来模块边界变化，应把这里视为“当前实现说明”而不是长期真理。

## 0. 下钻阅读入口

如果你已经知道要看哪一层，不要只停留在这份架构摘要里：

- 启动、profile、打包入口：[`../infoq-admin/README.md`](../infoq-admin/README.md)
- 公共类型、实体、BO/VO、Mapper、XML：[`../infoq-core/README.md`](../infoq-core/README.md)
- 系统业务接口、runner、listener、monitor：[`../infoq-modules/README.md`](../infoq-modules/README.md)
- Web、安全、Redis、MyBatis、日志、SSE、WebSocket、Quartz、OSS、Excel：[`../infoq-plugin/README.md`](../infoq-plugin/README.md)

这份文档负责“关系梳理”，更贴近代码的真值说明在各父模块和叶子模块的 `README.md` 中。

## 1. 模块分层

```mermaid
flowchart TB
    admin[infoq-admin<br/>Spring Boot 启动与 API 聚合]
    system[infoq-modules/infoq-system<br/>登录 / 系统管理 / 监控]
    common[infoq-core-common<br/>常量 / DTO / 工具 / 基础配置]
    data[infoq-core-data<br/>实体 / BO / VO / Mapper / XML]

    mybatisPlugin[plugin-mybatis]
    logPlugin[plugin-log]
    sensitivePlugin[plugin-sensitive]
    translationPlugin[plugin-translation]
    excelPlugin[plugin-excel]
    jacksonPlugin[plugin-jackson]

    securityPlugin[plugin-security]
    oauthPlugin[plugin-oauth]
    redisPlugin[plugin-redis]
    webPlugin[plugin-web]
    ossPlugin[plugin-oss]
    docPlugin[plugin-doc]
    encryptPlugin[plugin-encrypt]
    ssePlugin[plugin-sse]
    pushPlugin[plugin-push]
    quartzPlugin[plugin-quartz]
    mailPlugin[plugin-mail]
    websocketPlugin[plugin-websocket]
    mqttPlugin[plugin-mqtt]
    elasticsearchPlugin[plugin-elasticsearch]

    admin --> system
    system --> common
    system --> data
    system --> securityPlugin
    system --> oauthPlugin
    system --> webPlugin
    system --> ossPlugin
    system --> docPlugin
    system --> encryptPlugin
    system --> ssePlugin
    system --> pushPlugin
    system --> quartzPlugin
    system --> mailPlugin
    system --> websocketPlugin
    system --> mqttPlugin
    system --> elasticsearchPlugin

    securityPlugin --> redisPlugin
    oauthPlugin --> redisPlugin
    pushPlugin --> ssePlugin
    pushPlugin --> websocketPlugin
    ossPlugin --> redisPlugin
    ssePlugin --> redisPlugin
    websocketPlugin --> redisPlugin
    ssePlugin --> securityPlugin
    websocketPlugin --> securityPlugin

    mybatisPlugin --> securityPlugin
    logPlugin --> securityPlugin

    data --> mybatisPlugin
    data --> logPlugin
    data --> sensitivePlugin
    data --> translationPlugin
    data --> excelPlugin
    data --> jacksonPlugin
```

上图对应的是当前 `pom.xml` 直接声明出来的依赖关系，而不是抽象的领域分层。

补充一个当前实现上的重要区别：

- `plugin-web`、`plugin-security`、`plugin-oauth`、`plugin-redis`、`plugin-mybatis`、`plugin-doc`、`plugin-encrypt`、`plugin-log`、`plugin-mail`、`plugin-quartz`、`plugin-sse`、`plugin-push`、`plugin-websocket`、`plugin-mqtt`、`plugin-elasticsearch`、`plugin-jackson`、`plugin-translation` 通过 `AutoConfiguration.imports` 注册配置入口；是否创建运行时客户端或暴露业务能力仍受各自开关控制。
- `plugin-oss`、`plugin-excel`、`plugin-sensitive` 当前更像库模块，由业务层或数据层直接调用，而不是单独靠自动装配开放端点。

## 2. 各模块当前职责

| 模块 | 当前职责 | 当前证据 |
| --- | --- | --- |
| `infoq-admin` | 单体应用启动、打包、对外暴露 Spring 容器 | `infoq-admin/pom.xml`、`SysAdminApplication` |
| `infoq-system` | 登录、注册、验证码、系统管理、监控接口、业务服务实现 | `controller/login`、`controller/system`、`controller/monitor`、`service/impl` |
| `infoq-core-common` | 常量、通用 DTO、异常、工具、线程池/校验/应用配置 | `common/constant/*`、`common/config/*` |
| `infoq-core-data` | 系统实体、BO/VO、Mapper 接口、Mapper XML | `system/domain/*`、`system/mapper/*`、`resources/mapper/system/*` |
| `plugin-jackson` | Jackson 3 大数、日期定制、JSON 工具与校验注解 | `Jackson3Customizer`、`JsonUtils`、`JsonPatternValidator` |
| `plugin-security` | Spring Security 过滤链、JWT access token、Redis session / revocation / online index、当前用户上下文、401/403 处理 | `SpringSecurityAutoConfiguration`、`SecurityTokenService`、`CurrentUserService` |
| `plugin-oauth` | OAuth/OIDC provider、state/PKCE 与一次性 ticket；本地用户和系统 token 仍由业务层处理 | `OAuthAutoConfiguration`、`OAuthFlowService`、`OAuthLoginTicketService` |
| `plugin-web` | Web 基础自动配置与全局异常处理 | `FilterConfig`、`ResourcesConfig`、`CaptchaConfig`、`GlobalExceptionHandler` |
| `plugin-mybatis` | Mapper 扫描、分页、数据权限、乐观锁、填充策略 | `MybatisPlusConfig` |
| `plugin-redis` | Redisson 编解码、缓存、限流、防重提交异常处理 | `RedisConfig`、`CacheConfig`、`RateLimiterConfig`、`IdempotentConfig` |
| `plugin-log` | `@Log` AOP 与操作日志事件 | `LogAspect`、`OperLogEvent` |
| `plugin-doc` | SpringDoc 自动配置 | `SpringDocConfig` |
| `plugin-encrypt` | MyBatis 字段加解密与 API 请求解密 | `EncryptorAutoConfiguration`、`ApiDecryptAutoConfiguration` |
| `plugin-translation` | 返回值翻译，补齐部门、字典、用户、OSS 展示值 | `TranslationConfig`、`*TranslationImpl` |
| `plugin-sensitive` | 字段脱敏注解与 Jackson 脱敏序列化处理 | `Sensitive`、`SensitiveHandler` |
| `plugin-excel` | Excel 导入导出注解、监听器、转换器与工具类 | `ExcelUtil`、`DefaultExcelListener`、`Excel*Convert` |
| `plugin-oss` | OSS 客户端、工厂与上传结果封装 | `OssFactory`、`OssClient`、`OssProperties` |
| `plugin-sse` | SSE 自动配置，供业务侧可选调用 | `SseAutoConfiguration`、`OptionalSseHelper` |
| `plugin-push` | 提交后实时刷新契约与 SSE / WebSocket 通道选择，默认关闭 | `PushAutoConfiguration`、`DefaultPushService` |
| `plugin-quartz` | Quartz 托管任务自动配置 | `QuartzAutoConfiguration` |
| `plugin-mail` | 邮件发送自动配置，当前由 `OptionalMailHelper` 反射调用 | `MailConfig`、`OptionalMailHelper` |
| `plugin-websocket` | WebSocket 自动配置，当前配置默认关闭 | `WebSocketConfig` |
| `plugin-mqtt` | MQTT 3.1.1/MQTT 5 条件自动配置，当前配置默认关闭 | `MqttAutoConfiguration`、`MqttClientRegistry` |
| `plugin-elasticsearch` | Elastic Java API Client 条件自动配置，当前配置默认关闭 | `ElasticsearchAutoConfiguration`、`ElasticsearchOperations` |

> `plugin-doc` 使用 `io.github.vpelikh:springdoc-openapi-starter-webmvc-api:5.1.0`，其 Swagger 链路基于 Jackson 3；业务 JSON、Redis、MVC 与 OpenAPI 文档统一使用 Jackson 3。

如果要继续确认这些职责的入口类、配置项和边界，请继续下钻到 [`../infoq-plugin/README.md`](../infoq-plugin/README.md) 与对应叶子模块 README。

## 3. 启动与装配路径

### 3.1 应用入口

[SysAdminApplication](../infoq-admin/src/main/java/cc/infoq/admin/SysAdminApplication.java) 是唯一启动入口：

- 使用 `@SpringBootApplication(scanBasePackages = "cc.infoq")` 收拢所有模块，并排除 `UserDetailsServiceAutoConfiguration`。
- 应用成功启动后会输出 `infoq-scaffold-backend started successfully`。

### 3.2 配置分层

当前后端的配置由"通用 `application.yml` + 当前激活 profile"两层叠加构成。凡是提到"默认配置"时都必须按这两层一起读。

#### 3.2.1 通用 `application.yml`

[application.yml](../infoq-admin/src/main/resources/application.yml) 承载通用运行时行为配置，当前明确表达了这些关键事实：

- Web 容器使用 Tomcat（Spring Boot 4.x 默认，配置在 `application.yml`）。
- 默认开启验证码校验（`captcha.enable=true`）。
- `spring.profiles.active=@profiles.active@`，实际激活值由 Maven profile 注入。
- `spring.jackson.deserialization.fail_on_unknown_properties=true`，Jackson 3 对请求字段不匹配显式失败，统一规则由 `Jackson3Customizer` 配置。
- Spring Security token：`Authorization: Bearer <token>`，通过 `security.token.secret` 外部化配置签名密钥。
- `api-decrypt.enabled=true`，请求解密头标识是 `encrypt-key`。
- `springdoc.api-docs.enabled=true`。
- `sse.enabled=true`，`websocket.enabled=false`。
- `infoq.mqtt.enabled=false`、`infoq.elasticsearch.enabled=false`；两者只有显式启用并注入连接配置后才创建外部客户端。
- `infoq.quartz.enabled=true`；Quartz 使用 JDBC 持久化，表前缀是 `QRTZ_`（位于 `spring.quartz.properties.org.quartz.jobStore.tablePrefix`）。
- 同时还包含 MyBatis-Plus、`mybatis-encryptor`、`xss`、`lock4j`、`security.excludes` 排除路径、`infoq.quartz.bootstrap` 默认值等行为配置。

它不承载 datasource、Redis、Redisson 或 mail 的实际环境连接参数；这些由 profile 文件补充。

#### 3.2.2 Profile 文件 `application-{dev,prod,local}.yml`

仓库受管 profile 文件为 `application-dev.yml` 和 `application-prod.yml`；`application-local.yml` 是可选、被 Git 忽略的本机文件。`pom.xml` 的 Maven `dev` profile 默认激活并过滤 `@profiles.active@`，所以默认构建的 jar 在没有运行时 override 时使用 `dev`；若构建选择 `-P prod` / `-P local`，或运行时指定 `--spring.profiles.active` / `SPRING_PROFILES_ACTIVE`，则以相应选择为准。本地联调脚本会在存在 `application-local.yml` 时优先选择 `local`。

- [application-dev.yml](../infoq-admin/src/main/resources/application-dev.yml) 补充/覆写开发环境基础设施：
  - `spring.datasource`（HikariCP + dynamic-datasource，默认 `master` 指向本地 MySQL）。
  - `spring.data.redis`（单机配置，默认 `localhost:6379`）。
  - `redisson`（连接池、`keepAlive`、订阅连接等）。
  - `spring.quartz.overwrite-existing-jobs=true`，`jobStore.isClustered=false`。
  - `infoq.quartz.bootstrap` 开发环境差异（`reconcile-enabled=true`、`production-guard-enabled=false`、`marker-enabled=false`）。
  - `mail.enabled=false` 与 SMTP 示例值。
- [application-prod.yml](../infoq-admin/src/main/resources/application-prod.yml) 补充/覆写生产环境 graceful shutdown、`api-decrypt` 密钥与 `security.browser-session` 环境注入、七个会话/Push logger 的 INFO 级别、datasource、Redis、Redisson、`spring.quartz`、`infoq.quartz.bootstrap`、mail。
- `application-local.yml` 的具体覆盖项取决于本机文件，不属于所有 checkout 都具备的配置；运行 local 前须确认文件存在且已随构建打包，或通过外部配置加载。

因此本文档其余章节里出现的"`api-decrypt.enabled=true`"、"`sse.enabled=true`"、"Quartz 表前缀 `QRTZ_`"等具体值，来自通用 `application.yml`；datasource、Redis、Redisson、mail 等连接信息来自当前激活 profile。

### 3.3 自动配置拼装

当前后端不是在 `infoq-system` 里手写所有配置，而是由插件模块把基础设施装进容器：

- `plugin-security` 注入 Spring Security 过滤链、token 解析/校验、当前用户上下文和 401/403 异常出口。
- `plugin-encrypt` 在 `api-decrypt.enabled=true` 时注册 `CryptoFilter`，并在 `mybatis-encryptor.enable=true` 时装配 MyBatis 字段加解密拦截器。
- `plugin-mybatis` 负责 `@MapperScan("${mybatis-plus.mapperPackage}")`、分页、数据权限、乐观锁。
- `plugin-redis` 负责 Redisson codec、线程、key prefix 和 Redis 异常处理。
- `plugin-mail` 通过 `MailConfig` 和 `MailProperties` 提供邮件发送所需的自动配置与工具类。
- `plugin-web` 负责 Web 层公共配置与统一异常出口。
- `plugin-log` 把 `@Log` 注解变成 `OperLogEvent`。
- `plugin-doc`、`plugin-encrypt`、`plugin-sse`、`plugin-quartz`、`plugin-websocket`、`plugin-mqtt`、`plugin-elasticsearch` 分别装配文档、加密、SSE、定时任务、WebSocket、MQTT、Elasticsearch 能力；后两者受各自的 `enabled` 配置控制。

其中 `plugin-redis` 对 `infoq-system` 来说主要是传递依赖：

- `plugin-security -> plugin-redis`
- `plugin-oss -> plugin-redis`
- `plugin-sse -> plugin-security + plugin-redis`
- `plugin-websocket -> plugin-security + plugin-redis`

## 4. 请求处理主干

### 4.1 从 HTTP 到业务

当前大多数管理端接口都沿着下面这条路径运行：

```text
HTTP Request
-> CryptoFilter(当 api-decrypt.enabled=true 时先经过；带 @ApiEncrypt 的 POST/PUT 会在这里校验 encrypt-key)
-> Spring Security token filter
-> Controller
-> Service
-> Mapper(MyBatis-Plus / XML)
-> MySQL
-> ApiResult / TableDataInfo 返回
```

这个主干在多个控制器中都能看到，例如：

- 登录：`AuthController -> AuthStrategy -> SysLoginServiceImpl / SysUserMapper`
- 菜单：`SysMenuController -> SysMenuServiceImpl -> SysMenuMapper`
- 用户：`SysUserController -> SysUserServiceImpl -> SysUserMapper + 关联 Mapper`
- 监控：`CacheController / DataSourceController / ServerController`

对于 `POST/PUT`，只要提供 `encrypt-key` 就会进入解密；只有没有该头且未标注 `@ApiEncrypt` 时才透传。带注解的 `POST/PUT` 缺头会被拒绝。其他 HTTP 方法不执行请求体解密；响应是否加密另由 `@ApiEncrypt(response=true)` 决定。

### 4.2 控制器分组

`infoq-system` 当前按目录把 API 分成三组：

- `controller/login`: 登录、注册、验证码、OAuth 登录、浏览器恢复会话、首页。
- `controller/system`: 用户、角色、菜单、部门、岗位、配置、通知、个人消息、邀请码、字典、OSS、个人资料、OAuth 身份关系、客户端等后台管理接口。
- `controller/monitor`: 在线用户、登录日志、操作日志、缓存、数据源、服务器、任务、健康检查等运行态接口。

## 5. 安全、权限与数据权限

### 5.1 URL 匹配与拦截

[SpringSecurityAutoConfiguration](../infoq-plugin/infoq-plugin-security/src/main/java/cc/infoq/common/security/config/SpringSecurityAutoConfiguration.java) 注册统一安全过滤链：

- `security.excludes` 与默认 public matcher 共同决定公开路径；另独立精确公开 `GET /auth/wechat-miniapp/enabled`，POST 和未知小程序路径仍受严格认证。
- 受保护路径默认要求 `Authorization: Bearer <token>`。
- token filter 校验 JWT、Redis session、revocation marker、active timeout 和请求头或 query 里的 `clientId`。

这意味着当前系统不是单纯“带 token 就能访问”，而是显式把“token 属于哪个 clientId”也纳入运行时约束。

需要注意的是，方法级权限校验之前，请求已经先经过 Servlet Filter。当前默认配置里，带 `@ApiEncrypt` 的 `POST/PUT` 会先由 `CryptoFilter` 判断是否携带 `encrypt-key` 头，再决定是否放行到控制器。

### 5.2 权限来源

权限模型当前由 `SysPermissionServiceImpl` 组装：

- 角色权限来自 `SysRoleService`。
- 菜单权限来自 `SysMenuService`。
- 超级管理员走硬编码兜底：角色 `superadmin`、菜单权限 `*:*:*`。

控制器侧通过 Spring Security method security 与 `SecurityAuthorizationService` 落地校验。

### 5.3 数据权限

MyBatis 层由 `MybatisPlusConfig` 注入 `PlusDataPermissionInterceptor` 和 `DataPermissionPointcutAdvisor`。

业务代码里也能看到显式绕过场景，例如 `SysUserController.getInfo()` 使用 `DataPermissionHelper.ignore(...)` 获取当前登录人的完整信息，说明当前系统的数据权限并不完全隐式，而是允许局部按需绕过。

## 6. 数据与状态承载

### 6.1 MySQL 侧

从 Mapper、实体和 XML 可以确认当前系统至少围绕这些表族运转：

- 用户与组织：`sys_user`、`sys_dept`、`sys_post`
- 权限关系：`sys_role`、`sys_menu`、`sys_user_role`、`sys_role_menu`、`sys_user_post`
- OAuth-like 客户端：`sys_client`
- 审计：`sys_login_info`、`sys_oper_log`
- 调度：`QRTZ_*`

其中 `sys_user` 的复杂查询仍使用 XML，例如 [SysUserMapper.xml](../infoq-core/infoq-core-data/src/main/resources/mapper/system/SysUserMapper.xml) 里的导出、已分配/未分配角色查询。

### 6.2 Redis 侧

当前代码能直接确认的关键 Redis 状态包括：

- `global:captcha_codes:*`：图形验证码
- `global:email_codes:*`：邮箱验证码
- `pwd_err_cnt:*`：登录失败计数
- `online_tokens:*`：在线用户态
- `security:token:session:*`、`security:token:revoked:*`：以 token digest 索引的会话和撤销标记
- `security:token:login:*`、`security:token:user:*`、`security:token:role:*`：按登录身份、用户和角色组织的 token digest 集合
- `global:repeat_submit:*`：防重提交
- `global:rate_limit:*`：限流
- `global:sys_client#30d` 等缓存组：客户端与系统缓存

这些 key 前缀来自 `GlobalConstants`、`CacheConstants`、`CacheNames` 和 `SecurityAuthNames`；配置的 Redisson key prefix 还会影响实际物理键名。`online_tokens:*` 的写入与删除由 `SecurityTokenStore` 负责，`UserActionListener` 只构建元数据和记录登录审计。

## 7. 异常处理与显式失败

主要错误出口如下，具体边界应以各处理器为准：

- `GlobalExceptionHandler` 统一处理 `ServiceException`、校验异常、JSON 解析异常、请求体不可读异常、SpEL 异常等。
- 用户/角色会话撤销的 Redis 失败在 security 边界转换为 common `SecurityDependencyException`，web 显式返回 HTTP/业务码 503；日志只保留 operation、type、requestId，不携原消息或 cause，数据库事务回滚但不复活已撤销 JWT。
- Spring Security 的 `SecurityAuthenticationEntryPoint` 与 `SecurityAccessDeniedHandler` 统一把未登录和无权限转换成 `401/403` 语义的 `ApiResult`；方法级鉴权在 MVC 内抛出的同类异常由 `SecurityExceptionAdvice`（最高优先级）委托这两个 handler 处理，HTTP 状态同样为 401/403。
- `application.yml` 显式开启 `fail_on_unknown_properties`，避免前端传错字段时被静默忽略。

SSE 连接断开有独立处理：

- `GlobalExceptionHandler` 对 SSE 的 `IOException` 和超时做了特殊处理，避免把浏览器关闭连接当成真正系统故障刷屏。

## 8. 日志与监控切入点

### 8.1 文件日志

[logback-plus.xml](../infoq-admin/src/main/resources/logback-plus.xml) 默认使用相对进程工作目录的 `../logs/`。从 `backend/` 启动才对应仓库根 `logs/`；从仓库根运行 jar 时须显式指定 `INFOQ_LOG_PATH`。容器场景使用 `INFOQ_LOG_PATH=/infoq/server/logs`：

- `sys-console.log`
- `sys-info.log`
- `sys-error.log`

### 8.2 审计日志

当前有两条非常明确的审计链路：

1. 登录日志
   `SysLoginServiceImpl/UserActionListener -> LoginInfoEvent -> SysLoginInfoServiceImpl -> sys_login_info`
2. 操作日志
   `@Log -> LogAspect -> OperLogEvent -> SysOperLogServiceImpl -> sys_oper_log`

### 8.3 运行态监控接口

`controller/monitor` 当前已经暴露了多组运维入口：

- `/monitor/cache`
- `/monitor/dataSource`
- `/monitor/server`
- `/monitor/online`
- `/monitor/loginInfo`
- `/monitor/operLog`
- `/monitor/job`
- `/monitor/jobLog`

此外 `HealthController` 暴露了 `/monitor/health`、`/monitor/health/liveness`、`/monitor/health/readiness` 与 `/monitor/health/optional`。其中 readiness 会探测 MySQL 与 Redis，失败时返回非 2xx；optional 只返回已装配 MQTT、Elasticsearch 等可选 provider 的内存状态快照，不主动探测外部服务，也不改变 readiness 结果；Spring Security public matcher 显式放行 `/monitor/health` 及其子路径。

## 9. 当前可确认的可选链路

只记录代码能直接证实的内容：

- SSE：
  `sse.enabled=true`，登录成功后会由 `AuthController` 延迟 5 秒向当前用户推送欢迎消息；真正发送动作通过 `OptionalSseHelper` 反射调用插件能力。
- 邮件验证码：
  `CaptchaController` 暴露了场景化的 `POST /auth/email/code` 与兼容旧客户端的 `GET /resource/email/code`，但真正可用还取决于 `mail.enabled` 和邮件插件是否就绪。
- WebSocket：
  自动配置类存在，但 `application.yml` 当前 `websocket.enabled=false`。

这些链路在文档里应始终被视为“当前实现可选项”，而不是无条件在线能力。

生产 OAuth callback 映射、翻译显式失败、Push 通道分类、内部 OSS endpoint/外部签名 origin 和生产 RSA 注入，参见 [生产边界回归](./production-verification.md) 与对应插件叶子文档。
