#!/usr/bin/env node
// 合并各核心模块的变异检查结果：同一处改动只要有任一模块的测试发现就算发现，达不到门槛即失败。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalizeForwardedArgs, resolveRepoRoot} from './lib/skill_runtime.mjs';

const DETECTED = new Set(['KILLED', 'TIMED_OUT', 'MEMORY_ERROR', 'RUN_ERROR']);
const IDENTITY = ['mutatedClass', 'mutatedMethod', 'methodDescription', 'lineNumber', 'mutator', 'indexes'];

function usage() {
  console.log(`Usage: node tools/check_mutation_report.mjs [options]

先运行 node tools/backend_mvn.mjs -- -B -ntp clean test -P dev,mutation 生成各模块报告。

Options:
  --root <dir>   仓库根目录。默认：本脚本所在仓库
  --min <0-100>  核心模块整体至少要发现的比例。默认：90
  --survivors    列出没有被任何测试发现的改动
  -h, --help     显示帮助`);
}

function parseArgs(argv) {
  const options = {root: '', min: 90, survivors: false};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--survivors') {
      options.survivors = true;
    } else if (arg === '--root' || arg === '--min') {
      const value = argv[index += 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} 缺少参数值`);
      options[arg.slice(2)] = arg === '--min' ? Number(value) : value;
    } else {
      throw new Error(`不支持的参数：${arg}`);
    }
  }
  if (!(options.min >= 0 && options.min <= 100)) throw new Error('--min 必须是 0 到 100 的数字');
  return options;
}

// 启用了变异检查的模块都必须有报告，否则漏跑会被误认为通过。
function enabledModules(backend) {
  return fs.globSync('**/pom.xml', {cwd: backend, exclude: (name) => name === 'target' || name === 'node_modules'})
    .filter((pom) => fs.readFileSync(path.join(backend, pom), 'utf8').includes('<mutation.skip>false</mutation.skip>'))
    .map((pom) => path.dirname(pom))
    .sort();
}

function readMutations(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (!text.trimEnd().endsWith('</mutations>')) throw new Error(`报告不完整：${file}`);
  return [...text.matchAll(/<mutation [^>]*status='(\w+)'[^>]*>(.*?)<\/mutation>/gsu)].map(([, status, body]) => {
    const field = (name) => body.match(new RegExp(`<${name}>(.*?)</${name}>`, 'su'))?.[1] ?? '';
    return {status, key: IDENTITY.map(field).join('|'), className: field('mutatedClass'), line: field('lineNumber'), description: field('description')};
  });
}

function area(className) {
  return className.match(/^cc\.infoq\.(common\.\w+|system)/u)?.[0] ?? 'other';
}

function main() {
  const argv = normalizeForwardedArgs(process.argv.slice(2));
  if (argv.includes('-h') || argv.includes('--help')) {
    usage();
    return;
  }
  const options = parseArgs(argv);
  const root = options.root ? path.resolve(options.root) : resolveRepoRoot(path.dirname(fileURLToPath(import.meta.url)));
  const backend = path.join(root, 'backend');
  const modules = enabledModules(backend);
  if (modules.length === 0) throw new Error('没有模块启用变异检查');

  const merged = new Map();
  for (const module of modules) {
    const report = path.join(backend, module, 'target', 'pit-reports', 'mutations.xml');
    if (!fs.existsSync(report)) throw new Error(`缺少变异检查报告：${path.relative(root, report)}`);
    for (const mutation of readMutations(report)) {
      const known = merged.get(mutation.key);
      if (!known || (!DETECTED.has(known.status) && DETECTED.has(mutation.status))) merged.set(mutation.key, mutation);
    }
  }
  if (merged.size === 0) throw new Error('报告中没有任何改动，无法判断');

  const areas = new Map();
  for (const mutation of merged.values()) {
    const entry = areas.get(area(mutation.className)) ?? {total: 0, detected: 0};
    entry.total += 1;
    entry.detected += DETECTED.has(mutation.status) ? 1 : 0;
    areas.set(area(mutation.className), entry);
  }
  const rate = ({detected, total}) => (100 * detected / total).toFixed(1);
  for (const [name, entry] of [...areas].sort()) console.log(`[mutation] ${name}: ${rate(entry)}% (${entry.detected}/${entry.total})`);
  if (options.survivors) {
    [...merged.values()].filter(({status}) => !DETECTED.has(status))
      .sort((left, right) => left.className.localeCompare(right.className) || left.line - right.line)
      .forEach(({className, line, status, description}) => console.log(`[mutation] ${status} ${className}:${line} ${description}`));
  }
  const all = [...areas.values()].reduce((sum, entry) => ({total: sum.total + entry.total, detected: sum.detected + entry.detected}), {total: 0, detected: 0});
  const passed = 100 * all.detected / all.total >= options.min;
  console.log(`[mutation] ${passed ? 'OK' : 'FAIL'}: 发现 ${rate(all)}% (${all.detected}/${all.total})，要求至少 ${options.min}%`);
  if (!passed) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(`[mutation] ${error.message}`);
  process.exitCode = 1;
}
