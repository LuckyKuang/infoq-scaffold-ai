#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolveRepoRoot, resolveTmpPath} from '../../../tools/lib/skill_runtime.mjs';

const repoRoot = resolveRepoRoot(path.dirname(fileURLToPath(import.meta.url)));
const fixture = resolveTmpPath(repoRoot, 'test-cli', 'options-fixture', `run-${process.pid}-${Date.now()}`);

function copyModules(source, target) {
  fs.mkdirSync(target, {recursive: true});
  for (const entry of fs.readdirSync(source, {withFileTypes: true})) {
    if (entry.name === 'node_modules') continue;
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) copyModules(from, to);
    else if (entry.isFile() && entry.name.endsWith('.mjs')) fs.copyFileSync(from, to);
  }
}

function run(script, args) {
  const env = {...process.env};
  for (const name of ['USERNAME', 'PASSWORD', 'LOGIN_CANDIDATES', 'PROFILE']) delete env[name];
  return spawnSync(process.execPath, [path.join(fixture, 'skills', 'test-cli', 'scripts', script), ...args], {
    cwd: fixture,
    env,
    encoding: 'utf8',
    timeout: 10000,
  });
}

try {
  copyModules(path.join(repoRoot, 'tools'), path.join(fixture, 'tools'));
  copyModules(path.join(repoRoot, 'skills', 'test-cli', 'scripts'), path.join(fixture, 'skills', 'test-cli', 'scripts'));
  fs.writeFileSync(path.join(fixture, 'AGENTS.md'), '# isolated fixture\n', 'utf8');
  fs.mkdirSync(path.join(fixture, 'backend', 'infoq-admin', 'src', 'main', 'resources'), {recursive: true});

  const help = run('run_admin_e2e.mjs', ['--help']);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Usage:/u);

  const missingConfig = run('run_admin_e2e.mjs', ['--client', 'vue', '--no-start-stack', '--login-candidates', 'fixture:secret']);
  assert.notEqual(missingConfig.status, 0);
  assert.match(missingConfig.stderr, /missing backend config file/u);

  const missingCredentials = run('run_admin_e2e.mjs', ['--client', 'vue', '--no-start-stack', '--profile', 'local']);
  assert.notEqual(missingCredentials.status, 0);
  assert.match(missingCredentials.stderr, /Provide --login-candidates/u);

  const missingCrudCredentials = run('run_admin_crud_e2e.mjs', ['--client', 'vue']);
  assert.notEqual(missingCrudCredentials.status, 0);
  assert.match(missingCrudCredentials.stderr, /Provide --login-candidates/u);

  const missingCaptchaCredentials = run('captcha_login.mjs', ['--run-dir', 'tmp/captcha-no-creds']);
  assert.notEqual(missingCaptchaCredentials.status, 0);
  assert.match(missingCaptchaCredentials.stderr, /No login candidates configured/u);

  console.log('[admin-e2e-options] PASS: help, missing config, and explicit credential requirements');
} finally {
  fs.rmSync(fixture, {recursive: true, force: true});
}
