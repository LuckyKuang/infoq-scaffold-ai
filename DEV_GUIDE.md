# Developer Guide

This guide covers local setup, common commands, and troubleshooting. Mandatory
repository rules are in [`AGENTS.md`](AGENTS.md). Command selection and review
flow are in [`CONTRIBUTING.md`](CONTRIBUTING.md).

Commands start from the repository root. Each workspace `cd` example is a
separate session; return to the root before running another root-relative command.

## Toolchain

Use the versions declared by the repository. Do not copy tool versions into
extra policy documents.

- JDK 25: `backend/pom.xml`
- Maven 3.10.x: root `AGENTS.md`; `.tool-versions` pins 3.10.3
- Node.js `26.15.1`: `.node-version` and `.nvmrc`
- pnpm `12.31.0`: root `package.json` `packageManager`, mirrored by each workspace
- pnpm settings (`overrides`/`allowBuilds`/`permissions`): each workspace `pnpm-workspace.yaml`; never write them back into `package.json` `pnpm`

## Local Services

Development requires MySQL 8 and Redis 7. Use configured local services, or follow
the environment and directory preparation in [`deploy/README.md`](deploy/README.md)
and [`deploy/DOCKER.md`](deploy/DOCKER.md) for Compose. Copying `.env.example`
alone is insufficient: Redis needs the prepared `redis.conf`, credentials must be
set, and Compose uses host-mounted data/configuration directories. Restrict
published dependency ports to trusted local access.

Keep local credentials in ignored `.env` or profile files. Do not add developer
machine paths, passwords, or production data to tracked documentation.

For a fresh host-managed database, import the frozen baseline before the first
login (from the repository root):

```bash
mysql --host=127.0.0.1 --port=3306 --user=root --password infoq < sql/infoq_scaffold_3.0.0.sql
```

Create the database first if it does not exist. Fresh-environment login data
comes from that SQL file; do not guess passwords for an existing environment.
Compose initializes a fresh MySQL data directory from the mounted `sql/` files;
do not re-import the baseline into an initialized database. SQL changes and
data recovery follow [`docs/DATA-OPS.md`](docs/DATA-OPS.md).

## Install and Build

```bash
node tools/backend_mvn.mjs -- clean install -DskipTests

pnpm --dir frontend-vue install
pnpm --dir frontend-react install
```

The root Makefile also provides:

```bash
make build
make test-docs
```

## Run in Development

Backend:

```bash
java -jar backend/infoq-admin/target/infoq-admin.jar --spring.profiles.active=local
```

The default Maven `dev` build selects the Spring `dev` profile unless overridden
at runtime; a `prod` build selects `prod`. `application-local.yml` is an
ignored, developer-owned file, not a bundled profile with usable credentials.
Prepare it from the relevant `application-dev.yml` sections, set local datasource
and Redis values, then select `local` explicitly. Do not assume it inherits
`dev` dependencies or point it at production services.
Rebuild the jar after adding or changing the source resource, or load the file
explicitly with Spring external configuration; selecting `local` alone does not
read the source tree from an already packaged jar.

Vue admin:

```bash
pnpm --dir frontend-vue run dev
```

React admin:

```bash
pnpm --dir frontend-react run dev
```

Both admin apps default to port `80` and proxy `/dev-api` to
`http://localhost:8080`. Override with `VITE_APP_PORT` and
`VITE_APP_PROXY_TARGET`. `VITE_APP_ENCRYPT`, RSA keys, and backend decrypt
settings must match, and `clientId` must match initialized `sys_client` data.
When `VITE_APP_ENCRYPT=true`, provide both `VITE_APP_RSA_PUBLIC_KEY` and
`VITE_APP_RSA_PRIVATE_KEY` to dev/build, matching the backend protocol. Repository
example keys are for isolated development; production needs controlled keys and
HTTPS. Keys in browser bundles are visible to browser users.

Browser reload recovery requires a same-origin API proxy. Admin access tokens
stay in memory; do not seed `Admin-Token` in browser storage. For local HTTP set
`INFOQ_DEPLOY_MODE=development`, explicit loopback
`INFOQ_BROWSER_SESSION_ORIGINS` matching the frontend origin (including its port),
`INFOQ_BROWSER_SESSION_COOKIE_PATH=/dev-api/auth/browser-session`, and
`INFOQ_BROWSER_SESSION_SECURE=false` on the backend. A changed `VITE_APP_PORT`
also requires updating the allowed origin. The test-cli owned local stack sets
these values for its selected port. Production uses the HTTPS public origin and
`/prod-api/auth/browser-session`; see [production configuration](deploy/PRODUCTION.md).

Production frontend builds are environment-independent. Both apps read deployment
settings from `/vue/config.js` or `/react/config.js`, rendered from the controlled
`INFOQ_ENV_FILE` at install/deploy time. Do not put RSA, API origin, title, clientId
or `config.js` into the generic image.

The runtime file must use `VITE_APP_ENCRYPT=true` and two independent RSA pairs of
at least 2048 bits: frontend `VITE_APP_RSA_PUBLIC_KEY` matches backend
`INFOQ_API_REQUEST_PRIVATE_KEY`; frontend `VITE_APP_RSA_PRIVATE_KEY` matches backend
`INFOQ_API_RESPONSE_PUBLIC_KEY`. Backend request private keys must never enter the
browser or image layers. Browser-held response private keys remain protocol material
and require HTTPS; they are not a server secret.

```bash
node deploy/bin/test-runtime-config.mjs
node tools/production_config.mjs check-artifact --dir frontend-vue/dist
node tools/production_config.mjs check-artifact --dir frontend-react/dist
```

See [release configuration](docs/RELEASING.md#51-通用镜像与部署期配置) and the
[deployment guide](deploy/README.md) for controlled runtime rendering and TLS.
Admin E2E scripts manage their own local stack (start, verify, then close owned ports).
Set `LOGIN_CANDIDATES` to an authorized isolated test account list first:

```bash
node skills/test-cli/scripts/run_admin_e2e.mjs --client vue --route-limit 1 --login-candidates "$LOGIN_CANDIDATES"
node skills/test-cli/scripts/run_admin_e2e.mjs --client react --route-limit 1 --login-candidates "$LOGIN_CANDIDATES"
```

## Verification

Backend:

```bash
node tools/backend_mvn.mjs -- test
node tools/backend_mvn.mjs -- -pl infoq-modules/infoq-system -am test
```

Vue:

```bash
pnpm --dir frontend-vue run lint:eslint
pnpm --dir frontend-vue run test:unit
pnpm --dir frontend-vue run build:prod
pnpm --dir frontend-vue run type-check
```

React:

```bash
pnpm --dir frontend-react run lint
pnpm --dir frontend-react run test
pnpm --dir frontend-react run build:prod
pnpm --dir frontend-react run type-check
```

Encoding and README sync:

```bash
node tools/validate_utf8.mjs
node tools/check_readme_sync.mjs
node tools/check_doc_links.mjs
```

GitHub `CI Build` runs the repository gates (UTF-8, README structure, release
version, documentation links), backend package, and admin frontend checks on
pull requests and pushes. Security Scan adds CodeQL and dependency review. Deployment runtime
verification uses `deploy-cli`; Docker-specific steps are in
`deploy/VERIFICATION.md`.

## Common Problems

### Frozen lockfile failure

If a frontend `package.json` changes, run `pnpm install` in that workspace and
commit the resulting `pnpm-lock.yaml`. If pnpm is unavailable, npm is the fallback
allowed by the root rules; restore pnpm and validate the authoritative lockfile
before delivering dependency changes. Do not substitute Yarn.

### Maven runner cannot find JDK or Maven

`node tools/backend_mvn.mjs` prefers `.idea` Maven settings, then local
candidates. It requires JDK 25 and Maven 3.10.x.

### UTF-8 encoding

Repository text files must be UTF-8 without BOM:

```bash
node tools/validate_utf8.mjs
```

On Windows PowerShell 5.1, `Get-Content` / `Select-String` must pass
`-Encoding UTF8`. Do not use `>`, `>>`, `Out-File`, or `Set-Content` to write
repository text files.

### Database migration failure

Do not edit an applied baseline or incremental script to repair it. Restore the
released content and add a compensating `sql/infoq_scaffold_update_YYYYMMDD.sql`.
See [`AGENTS.md`](AGENTS.md).

### Redis connection failure

Check `application-local.yml` or `application-dev.yml`:

```yaml
spring:
  data:
    redis:
      host: 127.0.0.1
      port: 6379
```

Start Redis before the backend.

### Frontend cannot reach the backend

Confirm the backend is on `http://127.0.0.1:8080` and `/auth/code` responds.
Proxy config lives in each admin `vite.config.ts`.

## Repository Layout

```text
infoq-scaffold-ai/
├── backend/       Spring Boot backend
├── frontend-vue/  Vue 3 admin
├── frontend-react/ React 19 admin
├── deploy/                       Installer, Compose assets, and deployment guides
├── sql/                          Frozen baseline and incremental scripts
├── docs/                         User documentation and spec truth
├── openspec/                     Change templates and local change plans
├── skills/                       Agent Skills SOP library (all agents)
├── tools/                        Repository validation and MCP helper scripts
└── .codex/                       Codex-specific config and custom agents
```

## Related Documents

- [Contributing](CONTRIBUTING.md)
- [Documentation index](docs/README.md)
- [Deployment guide](deploy/README.md)
- [Apple container](deploy/APPLE_CONTAINER.md)
- [Deployment lifecycle](deploy/DEPLOYMENT_LIFECYCLE.md)
- [Release process](docs/RELEASING.md)
- [CI validation](docs/CI_VALIDATION.md)
- [AGENTS.md](AGENTS.md)
- [FAQ](docs/FAQ.md)
