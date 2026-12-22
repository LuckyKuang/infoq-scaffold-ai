#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {
  buildSmokeChecks,
  DOCKER_COMMANDS,
  normalizeBindHost,
  parseArgs,
  parseAppleEnv,
  parsePort,
  readDeployEnv,
  repoRoot,
  resolveRuntime,
  smoke,
} from './deploy_cli.mjs';

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push({name, error});
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

test('Apple env preserves literal protocol keys without executing expressions', () => {
  const env = parseAppleEnv('APP_PORT=19090\nPASSWORD="literal $() value"  \n');
  assert.equal(env.APP_PORT, '19090');
  assert.equal(env.PASSWORD, '"literal $() value"  ');
  assert.throws(() => parseAppleEnv('NOT_AN_ASSIGNMENT'), /Invalid env line/u);
  assert.throws(() => parseAppleEnv('1BAD=value'), /Invalid env key/u);
  assert.throws(() => parseAppleEnv('PASSWORD=one\nPASSWORD=two'), /Duplicate/u);
});

test('parseArgs treats --help as help', () => {
  assert.deepEqual(parseArgs(['--help']), {command: 'help', flags: {}, values: {}});
  assert.deepEqual(parseArgs([]), {command: 'help', flags: {}, values: {}});
});

test('parseArgs accepts up flags and value options', () => {
  assert.deepEqual(parseArgs(['up', '--recreate', '--no-build']), {
    command: 'up',
    flags: {recreate: true, 'no-build': true},
    values: {},
  });
  assert.deepEqual(parseArgs(['logs', '--service', 'mysql', '--follow']), {
    command: 'logs',
    flags: {follow: true},
    values: {service: 'mysql'},
  });
  assert.deepEqual(parseArgs(['smoke', '--base-url=http://127.0.0.1:19090', '--timeout-ms', '500']), {
    command: 'smoke',
    flags: {},
    values: {'base-url': 'http://127.0.0.1:19090', 'timeout-ms': '500'},
  });
});

test('parseArgs rejects unknown commands, options, and positional arguments', () => {
  assert.throws(() => parseArgs(['deploy']), /Unknown command/u);
  assert.throws(() => parseArgs(['status', '--bogus']), /Unknown argument/u);
  assert.throws(() => parseArgs(['status', '--base-url']), /Missing value/u);
  assert.throws(() => parseArgs(['status', '--', 'extra']), /pass-through/u);
});

test('CLI rejects ignored, empty and duplicate options and preserves equals in values', () => {
  assert.equal(parseArgs(['smoke', '--base-url=http://127.0.0.1/?probe=expected']).values['base-url'], 'http://127.0.0.1/?probe=expected');
  assert.throws(() => parseArgs(['down', '--volumes']), /not supported for down/u);
  assert.throws(() => parseArgs(['smoke', '--base-url=']), /Missing value/u);
  assert.throws(() => parseArgs(['smoke', '--json', '--json']), /Duplicate option/u);
  assert.throws(() => parseArgs(['smoke', '--timeout-ms', '100', '--timeout-ms=200']), /Duplicate option/u);
});

test('parsePort rejects invalid configured ports instead of probing a different service', () => {
  assert.equal(parsePort('19090', 1), 19090);
  assert.throws(() => parsePort('0', 19090), /Invalid TCP port/u);
  assert.throws(() => parsePort('65536', 19090), /Invalid TCP port/u);
  assert.throws(() => parsePort('19090oops', 19090), /Invalid TCP port/u);
  assert.throws(() => parsePort('', 19090), /Invalid TCP port/u);
  assert.equal(parsePort(undefined, 19090), 19090);
});

test('normalizeBindHost maps wildcard binds to loopback probes', () => {
  assert.equal(normalizeBindHost('0.0.0.0'), '127.0.0.1');
  assert.equal(normalizeBindHost('::'), '127.0.0.1');
  assert.equal(normalizeBindHost('192.168.1.10'), '192.168.1.10');
  assert.equal(normalizeBindHost(undefined), '127.0.0.1');
});

test('Docker direct API probes stay on local HTTP when the public gateway uses HTTPS or a custom port', () => {
  const checks = buildSmokeChecks({runtime: 'docker', baseUrl: 'https://example.com:8443', frontendTarget: 'react'});
  assert.equal(checks[0].url, 'http://127.0.0.1:9090/monitor/health/readiness');
  assert.equal(checks[2].url, 'https://example.com:8443/prod-api/monitor/health/readiness');
  assert.equal(checks[3].url, 'https://example.com:8443/');
});

test('buildSmokeChecks covers Apple readiness, liveness, and captcha', () => {
  const checks = buildSmokeChecks({runtime: 'apple', baseUrl: 'http://127.0.0.1:19090/'});
  assert.deepEqual(checks.map((check) => check.url), [
    'http://127.0.0.1:19090/monitor/health/readiness',
    'http://127.0.0.1:19090/monitor/health/liveness',
    'http://127.0.0.1:19090/auth/code',
  ]);
});

test('buildSmokeChecks selects Docker frontend targets', () => {
  const all = buildSmokeChecks({runtime: 'docker', baseUrl: 'http://127.0.0.1', frontendTarget: 'all'});
  assert.ok(all.some((check) => check.name === 'vue-console'));
  assert.ok(all.some((check) => check.name === 'react-console'));
  assert.ok(all.every((check) => check.url.startsWith('http://127.0.0.1')));

  const vue = buildSmokeChecks({runtime: 'docker', baseUrl: 'http://127.0.0.1', frontendTarget: 'vue'});
  assert.ok(vue.some((check) => check.name === 'vue-console'));
  assert.ok(!vue.some((check) => check.name === 'react-console'));
  assert.equal(vue.find((check) => check.name === 'vue-console').url, 'http://127.0.0.1/');
  assert.equal(all.find((check) => check.name === 'vue-console').url, 'http://127.0.0.1/vue/');
  assert.equal(all.find((check) => check.name === 'react-console').url, 'http://127.0.0.1/react/');
  assert.throws(() => buildSmokeChecks({runtime: 'docker', baseUrl: 'http://127.0.0.1', frontendTarget: 'typo'}), /INFOQ_FRONTEND_TARGET/u);
});

test('Docker probes follow custom safe prefixes and reject ambiguous mounts', () => {
  const checks = buildSmokeChecks({runtime: 'docker', baseUrl: 'https://app.example', vueContextPath: '/admin/vue/', reactContextPath: '/admin/react/'});
  assert.equal(checks.find(check => check.name === 'vue-console').url, 'https://app.example/admin/vue/');
  assert.equal(checks.find(check => check.name === 'react-console').url, 'https://app.example/admin/react/');
  for (const reactContextPath of ['/admin/vue/', '/admin/vue/child/', '//evil/']) {
    assert.throws(() => buildSmokeChecks({runtime: 'docker', baseUrl: 'https://app.example', vueContextPath: '/admin/vue/', reactContextPath}));
  }
});

const fixturesRoot = path.join(repoRoot, 'tmp', 'deploy-cli-tests');
fs.mkdirSync(fixturesRoot, {recursive: true});
const fixture = fs.mkdtempSync(path.join(fixturesRoot, 'env-'));
const envFile = path.join(fixture, 'deploy.env');
fs.writeFileSync(envFile, "INFOQ_PUBLIC_BASE_URL='https://gateway.example:8443'\nINFOQ_FRONTEND_TARGET='react'\n", 'utf8');
fs.chmodSync(envFile, 0o600);
try {
  test('runtime env uses the explicitly selected file with the same precedence as shell helpers', () => {
    const env = readDeployEnv('docker', {INFOQ_ENV_FILE: envFile, INFOQ_FRONTEND_TARGET: 'vue'});
    assert.equal(env.INFOQ_FRONTEND_TARGET, 'react');
    assert.equal(env.INFOQ_PUBLIC_BASE_URL, 'https://gateway.example:8443');
    assert.throws(() => readDeployEnv('docker', {INFOQ_ENV_FILE: path.join(fixture, 'missing')}), /does not exist/u);
    // Apple shell helpers use literal KEY=value, including quote characters.
    assert.equal(readDeployEnv('apple', {INFOQ_ENV_FILE: envFile}).INFOQ_FRONTEND_TARGET, "'react'");
    assert.doesNotThrow(() => readDeployEnv('docker', {INFOQ_ENV_FILE: path.join(fixture, 'new-install')}, true));
  });

  test('Docker env overlays the private build source without evaluating shell text', () => {
    const configFile = path.join(fixture, 'controlled.env');
    const selectedFile = path.join(fixture, 'selected.env');
    fs.writeFileSync(configFile, 'INFOQ_FRONTEND_TARGET="all"\nINFOQ_REACT_CONTEXT_PATH="/admin/react/"\nREDIS_PASSWORD="literal$(never-execute)"\n', {encoding: 'utf8', mode: 0o600});
    fs.writeFileSync(selectedFile, `INFOQ_PRODUCTION_CONFIG_FILE=${JSON.stringify(configFile)}\nINFOQ_FRONTEND_TARGET=vue\n`, {encoding: 'utf8', mode: 0o600});
    const env = readDeployEnv('docker', {INFOQ_ENV_FILE: selectedFile});
    assert.equal(env.INFOQ_FRONTEND_TARGET, 'all');
    assert.equal(env.INFOQ_REACT_CONTEXT_PATH, '/admin/react/');
    assert.equal(env.REDIS_PASSWORD, 'literal$(never-execute)');
    fs.writeFileSync(configFile, 'INFOQ_FRONTEND_TARGET=all\nINFOQ_FRONTEND_TARGET=react\n', 'utf8');
    assert.throws(() => readDeployEnv('docker', {INFOQ_ENV_FILE: selectedFile}), /重复/u);
    if (process.platform !== 'win32') {
      fs.chmodSync(selectedFile, 0o644);
      assert.throws(() => readDeployEnv('docker', {INFOQ_ENV_FILE: selectedFile}), /权限/u);
    }
  });

  const originalFetch = globalThis.fetch;
  const originalEnvFile = process.env.INFOQ_ENV_FILE;
  try {
    process.env.INFOQ_ENV_FILE = envFile;
    for (const status of [200, 201, 204, 302, 304, 503]) {
      const requested = [];
      globalThis.fetch = async (url) => {
        requested.push(url);
        return {status};
      };
      const result = await smoke('docker');
      test(`smoke loads Docker env and treats HTTP ${status} accurately`, () => {
        assert.equal(result.passed, status === 200);
        assert.equal(result.baseUrl, 'https://gateway.example:8443');
        assert.equal(requested.at(-1), 'https://gateway.example:8443/');
        assert.equal(requested.length, 4);
      });
    }
    globalThis.fetch = async () => { throw new Error('connection refused'); };
    const failed = await smoke('docker');
    test('smoke reports connection failures without claiming success', () => {
      assert.equal(failed.passed, false);
      assert.ok(failed.checks.every((check) => check.error === 'connection refused'));
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalEnvFile === undefined) delete process.env.INFOQ_ENV_FILE;
    else process.env.INFOQ_ENV_FILE = originalEnvFile;
  }
} finally {
  fs.rmSync(fixture, {recursive: true});
}

test('installer output protects secrets by default', () => {
  const source = fs.readFileSync(path.join(repoRoot, 'deploy', 'install.sh'), 'utf8');
  const credentialsDir = fs.mkdtempSync(path.join(fixturesRoot, 'credentials-'));
  const credentialsFile = path.join(credentialsDir, 'credentials.txt');
  fs.writeFileSync(credentialsFile, 'Generated credentials:\n  private-fixture-password\n', 'utf8');
  const env = {...process.env, INFOQ_DEPLOY_MODE: 'development', INFOQ_FRONTEND_TARGET: 'all', INFOQ_PUBLIC_BASE_URL: 'http://127.0.0.1', INFOQ_OSS_PUBLIC_ORIGIN: 'http://oss.localhost', INFOQ_CREDENTIALS_FILE: credentialsFile};
  delete env.INFOQ_PRINT_SECRETS;
  try {
    // Exercise only the reporting function; never run the installer lifecycle.
    const script = source.replace(/\nmain "\$@"\s*$/u, '\nprint_summary\n');
    assert.notEqual(script, source);
    const scriptFile = path.join(credentialsDir, 'install-summary.sh');
    fs.writeFileSync(scriptFile, script, 'utf8');
    const result = spawnSync('bash', [scriptFile], {env, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!result.stdout.includes('private-fixture-password'));
    assert.ok(result.stdout.includes(`Credentials saved to ${credentialsFile}`));
    assert.ok(result.stdout.includes('MinIO OSS:       http://oss.localhost/'));
    const explicit = spawnSync('bash', [scriptFile], {env: {...env, INFOQ_PRINT_SECRETS: '1'}, encoding: 'utf8'});
    assert.equal(explicit.status, 0, explicit.stderr);
    assert.ok(!explicit.stdout.includes('private-fixture-password'));
    const guarded = source.replace(/\nmain "\$@"\s*$/u, '\nrequire_root() { :; }\nmain\n');
    const guardedFile = path.join(credentialsDir, 'install-guarded.sh');
    fs.writeFileSync(guardedFile, guarded, 'utf8');
    const rejected = spawnSync('bash', [guardedFile], {env: {...env, INFOQ_PRINT_SECRETS: '1'}, encoding: 'utf8'});
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /禁止将部署凭据输出/u);
    assert.ok(!rejected.stdout.includes('private-fixture-password'));
  } finally {
    fs.rmSync(credentialsDir, {recursive: true});
  }
});

test('Apple image build stages its jar under repo tmp without touching a runtime', () => {
  const buildFixture = fs.mkdtempSync(path.join(fixturesRoot, 'apple-build-'));
  try {
    const deployDir = path.join(buildFixture, 'deploy');
    const jarDir = path.join(buildFixture, 'backend', 'infoq-admin', 'target');
    fs.mkdirSync(deployDir, {recursive: true});
    fs.mkdirSync(jarDir, {recursive: true});
    fs.writeFileSync(path.join(jarDir, 'infoq-admin.jar'), 'isolated fixture jar', 'utf8');
    const source = fs.readFileSync(path.join(repoRoot, 'deploy', 'apple-container.sh'), 'utf8');
    const declarations = source.replace(/\nmain "\$@"\s*$/u, '\n');
    assert.notEqual(declarations, source);
    const fixtureScript = path.join(deployDir, 'apple-container.sh');
    fs.writeFileSync(fixtureScript, declarations, 'utf8');
    const result = spawnSync('bash', ['-c', `
source "$INFOQ_TEST_SCRIPT"
ensure_system() { :; }
prepare_environment() { :; }
container() { printf '%s\\n' "$@" > "$INFOQ_TEST_CONTAINER_ARGS"; }
ADMIN_IMAGE=fixture-only
cmd_build --from-existing-jar
`], {
      env: {...process.env, INFOQ_TEST_SCRIPT: fixtureScript, INFOQ_TEST_CONTAINER_ARGS: path.join(buildFixture, 'container-args.txt')},
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.equal(result.status, 0, result.stderr);
    const context = path.join(buildFixture, 'tmp', 'deploy-cli', 'apple-build');
    assert.equal(fs.readFileSync(path.join(context, 'app.jar'), 'utf8'), 'isolated fixture jar');
    assert.equal(fs.existsSync(path.join(deployDir, '.apple-build')), false);
    const args = fs.readFileSync(path.join(buildFixture, 'container-args.txt'), 'utf8').trimEnd().split('\n');
    const normalizePath = (value) => process.platform === 'win32'
      ? value.replace(/\\/gu, '/').replace(/^\/([a-z])\//iu, '$1:/').toLowerCase()
      : value;
    assert.equal(args[0], 'build');
    assert.equal(normalizePath(args.at(-1)), normalizePath(context));
  } finally {
    fs.rmSync(buildFixture, {recursive: true, force: true});
  }
});

test('manual Nginx examples define each React route once', () => {
  for (const name of ['infoq-http.conf', 'infoq-https.conf']) {
    const source = fs.readFileSync(path.join(repoRoot, 'deploy', 'examples', 'nginx', name), 'utf8');
    assert.equal([...source.matchAll(/location = \/react \{/gu)].length, 1, name);
    assert.equal([...source.matchAll(/location \^~ \/react\/ \{/gu)].length, 1, name);
  }
});

test('interactive uninstall choices return only the normalized answer', () => {
  const source = fs.readFileSync(path.join(repoRoot, 'deploy', 'uninstall.sh'), 'utf8');
  const start = source.indexOf('normalize_choice() {');
  const end = source.indexOf('normalize_frontend_target() {', start);
  assert.ok(start >= 0 && end > start);
  const functions = source.slice(start, end);
  for (const [input, answer] of [['y\n', 'yes'], ['n\n', 'no'], ['\n', 'no']]) {
    const result = spawnSync('bash', ['-c', `${functions}\nchoice=$(choice_from_env_or_prompt INFOQ_UNINSTALL_APPS 'Remove apps?' no)\nprintf '%s' "$choice"\n`], {
      input,
      encoding: 'utf8',
      env: {...process.env, INFOQ_UNINSTALL_APPS: ''},
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, answer);
    assert.ok(result.stderr.includes('Remove apps? [y/N]'));
  }
});

test('Docker command gate only allows supported lifecycle commands', () => {
  assert.deepEqual([...DOCKER_COMMANDS].sort(), ['down', 'logs', 'up']);
  assert.equal(DOCKER_COMMANDS.has('up'), true);
  assert.equal(DOCKER_COMMANDS.has('build'), false);
  assert.equal(DOCKER_COMMANDS.has('restart'), false);
  assert.equal(DOCKER_COMMANDS.has('destroy'), false);
});

test('resolveRuntime follows the supported platform matrix', () => {
  assert.equal(resolveRuntime('darwin'), 'apple');
  assert.equal(resolveRuntime('linux'), 'docker');
  assert.equal(resolveRuntime('win32'), 'wsl2');
  assert.throws(() => resolveRuntime('freebsd'), /Unsupported platform/u);
});

test('Docker dry-run preserves lifecycle state and does not fabricate stopped', () => {
  const fixture = fs.mkdtempSync(path.join(fixturesRoot, 'dry-run-'));
  try {
    const copy = (relativePath, transform = (source) => source) => {
      const target = path.join(fixture, relativePath);
      fs.mkdirSync(path.dirname(target), {recursive: true});
      fs.writeFileSync(target, transform(fs.readFileSync(path.join(repoRoot, relativePath), 'utf8')), 'utf8');
    };
    fs.writeFileSync(path.join(fixture, 'AGENTS.md'), 'isolated fixture\n', 'utf8');
    copy('skills/deploy-cli/scripts/deploy_cli.mjs', (source) => {
      const patched = source.replace('export function resolveRuntime(platform = process.platform) {', "export function resolveRuntime(platform = 'linux') {");
      assert.notEqual(patched, source);
      return patched;
    });
    copy('tools/lib/skill_runtime.mjs');
    copy('tools/production_config.mjs');
    copy('deploy/bin/render-gateway.mjs');
    const envFile = path.join(fixture, 'deploy.env');
    fs.writeFileSync(envFile, 'INFOQ_FRONTEND_TARGET=all\n', {encoding: 'utf8', mode: 0o600});
    const stateFile = path.join(fixture, 'tmp', 'deploy-cli', 'state.json');
    fs.mkdirSync(path.dirname(stateFile), {recursive: true});
    fs.writeFileSync(stateFile, `${JSON.stringify({status: 'running', pid: 4242, port: 9090, runtime: 'docker', dryRun: false})}\n`, 'utf8');
    const cli = path.join(fixture, 'skills', 'deploy-cli', 'scripts', 'deploy_cli.mjs');
    const run = () => spawnSync(process.execPath, [cli, 'up'], {
      cwd: fixture,
      encoding: 'utf8',
      timeout: 10000,
      env: {...process.env, INFOQ_ENV_FILE: envFile, INFOQ_PRODUCTION_CONFIG_FILE: ''},
    });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /Dry-run plan for up/u);
    const preserved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(preserved.status, 'running');
    assert.equal(preserved.pid, 4242);
    assert.equal(preserved.dryRun, true);

    fs.unlinkSync(stateFile);
    const second = run();
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /Dry-run plan for up/u);
    const empty = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(empty.dryRun, true);
    assert.equal(Object.hasOwn(empty, 'status'), false);
    assert.equal(Object.hasOwn(empty, 'pid'), false);

    fs.unlinkSync(envFile);
    const missing = run();
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /Deployment env file does not exist/u);
    assert.doesNotMatch(missing.stdout, /Dry-run plan for up/u);
  } finally {
    fs.rmSync(fixture, {recursive: true, force: true});
  }
});

if (failures.length > 0) {
  console.error(`\n${failures.length} test(s) failed, ${passed} passed`);
  process.exit(1);
}
console.log(`\nAll ${passed} deploy-cli tests passed`);
