#!/usr/bin/env node
// check_mutation_report 回归测试：合并规则、门槛，以及缺报告、空报告不得当作通过。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolveRepoRoot, resolveTmpPath} from './lib/skill_runtime.mjs';

const repoRoot = resolveRepoRoot(path.dirname(fileURLToPath(import.meta.url)));
const checker = path.join(repoRoot, 'tools', 'check_mutation_report.mjs');
const fixtures = resolveTmpPath(repoRoot, 'mutation-report', `fixture-${Date.now()}`);
let index = 0;

function mutation(line, status, className = 'cc.infoq.system.A') {
  return `<mutation detected='${status === 'KILLED'}' status='${status}' numberOfTestsRun='1'><sourceFile>A.java</sourceFile><mutatedClass>${className}</mutatedClass>`
    + `<mutatedMethod>run</mutatedMethod><methodDescription>()V</methodDescription><lineNumber>${line}</lineNumber><mutator>M</mutator>`
    + `<indexes><index>${line}</index></indexes><description>removed call</description></mutation>`;
}

function check(modules, ...args) {
  index += 1;
  const root = path.join(fixtures, String(index));
  for (const [name, {enabled = true, mutations}] of Object.entries(modules)) {
    const directory = path.join(root, 'backend', name);
    fs.mkdirSync(path.join(directory, 'target', 'pit-reports'), {recursive: true});
    fs.writeFileSync(path.join(directory, 'pom.xml'), `<project><properties><mutation.skip>${!enabled}</mutation.skip></properties></project>`);
    if (mutations !== undefined) fs.writeFileSync(path.join(directory, 'target', 'pit-reports', 'mutations.xml'), mutations);
  }
  const result = spawnSync(process.execPath, [checker, '--root', root, ...args], {encoding: 'utf8'});
  return {status: result.status, output: result.stdout + result.stderr};
}

const report = (...mutations) => `<?xml version="1.0"?>\n<mutations partial="true">${mutations.join('\n')}</mutations>\n`;

// 同一处改动在一个模块存活、在另一个模块被发现，只计一次且算发现。
let result = check({unit: {mutations: report(mutation(1, 'SURVIVED'), mutation(2, 'KILLED'))}, admin: {mutations: report(mutation(1, 'KILLED'), mutation(2, 'NO_COVERAGE'))}}, '--min', '100');
assert.equal(result.status, 0, result.output);
assert.match(result.output, /OK: 发现 100\.0% \(2\/2\)/u);

// 刚好达到门槛通过，差一个就失败，并能列出没被发现的位置。
const lines = Array.from({length: 10}, (_, line) => mutation(line + 1, line === 0 ? 'SURVIVED' : 'KILLED'));
assert.equal(check({admin: {mutations: report(...lines)}}).status, 0);
result = check({admin: {mutations: report(...lines.slice(0, 9))}}, '--survivors');
assert.equal(result.status, 1);
assert.match(result.output, /SURVIVED cc\.infoq\.system\.A:1 removed call/u);
assert.match(result.output, /FAIL: 发现 88\.9%/u);

// 超时说明改动造成死循环，算发现；没有测试执行到不算。
assert.match(check({admin: {mutations: report(mutation(1, 'TIMED_OUT'), mutation(2, 'NO_COVERAGE'))}}).output, /发现 50\.0%/u);

// 漏跑、空报告、写了一半的报告和没有启用任何模块都必须失败。
for (const [modules, reason] of [
  [{admin: {mutations: report(mutation(1, 'KILLED'))}, unit: {}}, /缺少变异检查报告：.*unit/u],
  [{admin: {mutations: report()}}, /没有任何改动/u],
  [{admin: {mutations: `<mutations>${mutation(1, 'KILLED')}`}}, /报告不完整/u],
  [{admin: {enabled: false, mutations: report(mutation(1, 'KILLED'))}}, /没有模块启用/u]
]) {
  result = check(modules);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, reason);
}
for (const args of [['--min'], ['--min', '101'], ['--min', 'abc'], ['--unknown']]) assert.equal(check({admin: {mutations: report(mutation(1, 'KILLED'))}}, ...args).status, 1);

console.log('[mutation-test] pass: merge, threshold, missing/empty/partial reports');
