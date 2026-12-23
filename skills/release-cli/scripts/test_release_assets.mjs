#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolveRepoRoot} from '../../../tools/lib/skill_runtime.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const root = resolveRepoRoot(scripts);
const base = path.join(root, 'tmp/documentation-reaudit');
fs.mkdirSync(base, {recursive: true});
const assets = fs.mkdtempSync(path.join(base, 'release-assets-'));
const version = '3.0.0';
const expected = ['SHA256SUMS', 'infoq-admin.jar', `infoq-deploy-${version}.tar.gz`];
function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
function resetAssets() {
  for (const name of expected.slice(1)) fs.writeFileSync(path.join(assets, name), `fixture ${name}\n`, 'utf8');
  fs.writeFileSync(path.join(assets, 'SHA256SUMS'), expected.slice(1).reverse().map((name) => `${sha256(path.join(assets, name))}  ${name}`).join('\n') + '\n', 'utf8');
}
resetAssets();
function run(status, targetVersion = version, directory = assets) {
  const result = spawnSync(process.execPath, [path.join(scripts, 'verify_release_assets.mjs'), directory, '--version', targetVersion], {encoding: 'utf8'});
  fs.appendFileSync(path.join(base, `${path.basename(assets)}.log`), `${targetVersion} exit=${result.status}\n${result.stdout}${result.stderr}\n`, 'utf8');
  assert.equal(result.status, status, result.stdout + result.stderr);
  return result;
}

run(0);
assert.match(run(1, '3.0.0-rc1').stderr, /RC 源码发布禁止附加资产/u);
for (const name of expected) {
  const file = path.join(assets, name);
  const held = path.join(base, `held-${path.basename(assets)}-${name}`);
  fs.renameSync(file, held);
  assert.match(run(1).stderr, /资产集合错误/u);
  fs.renameSync(held, file);
  fs.writeFileSync(file, '', 'utf8');
  assert.match(run(1).stderr, /非空普通文件/u);
  fs.unlinkSync(file);
  fs.mkdirSync(file);
  assert.match(run(1).stderr, /非空普通文件/u);
  fs.rmdirSync(file);
  resetAssets();
}
fs.writeFileSync(path.join(assets, 'infoq-deploy-3.0.0-rc1.tar.gz'), 'wrong version\n', 'utf8');
assert.match(run(1).stderr, /资产集合错误/u);
fs.unlinkSync(path.join(assets, 'infoq-deploy-3.0.0-rc1.tar.gz'));
if (process.platform !== 'win32') {
  const file = path.join(assets, 'infoq-admin.jar');
  fs.unlinkSync(file);
  fs.symlinkSync(path.join(assets, 'SHA256SUMS'), file);
  assert.match(run(1).stderr, /非空普通文件/u);
  fs.unlinkSync(file);
  resetAssets();
}
fs.appendFileSync(path.join(assets, 'infoq-admin.jar'), 'tampered\n', 'utf8');
assert.match(run(1).stderr, /SHA256SUMS 校验失败：infoq-admin\.jar/u);
resetAssets();
fs.writeFileSync(path.join(assets, 'SHA256SUMS'), 'malformed\n', 'utf8');
assert.match(run(1).stderr, /SHA256SUMS 必须恰好包含/u);
resetAssets();
fs.writeFileSync(path.join(assets, 'SHA256SUMS'), `${sha256(path.join(assets, 'infoq-admin.jar'))}  infoq-admin.jar\n`, 'utf8');
assert.match(run(1).stderr, /SHA256SUMS 必须恰好包含/u);
resetAssets();
run(0);

const sourceOnly = fs.mkdtempSync(path.join(base, 'release-source-'));
run(0, '3.0.0-rc1', sourceOnly);
assert.match(run(1, version, sourceOnly).stderr, /资产集合错误/u);
for (const name of ['infoq-admin.jar', 'production.env', '.secret']) {
  const file = path.join(sourceOnly, name);
  fs.writeFileSync(file, 'unexpected\n', 'utf8');
  assert.match(run(1, '3.0.0-rc1', sourceOnly).stderr, /RC 源码发布禁止附加资产/u);
  fs.unlinkSync(file);
}
for (const invalid of ['3.0.0-rc0', '3.0.0-rc01', '3.0.0-beta1', 'v3.0.0', '3.0.0+build']) {
  assert.match(run(1, invalid, sourceOnly).stderr, /无效 --version/u);
}
console.log(`[release-assets-test] PASS stable exact jar/archive/checksums with content verification, source-only RC, non-empty/nonregular contracts and invalid versions; fixtures: ${assets}, ${sourceOnly}`);
