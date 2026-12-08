#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 两端令牌文件：角色语义一致，命名各守本端
const SOURCES = [
  {workspace: 'frontend-vue', file: 'frontend-vue/src/assets/styles/variables.scss'},
  {workspace: 'frontend-react', file: 'frontend-react/src/styles/index.scss'}
];

// 需要校验的角色组合。min 为 WCAG AA 门槛：
// 正文/控件文字 4.5:1；大字号或加粗 3:1；图形边界 3:1
const PAIRS = [
  {name: '强调实心面白字', fg: 'accent-solid', bg: null, surface: '#ffffff', min: 4.5},
  {name: '危险实心面白字', fg: 'danger-solid', bg: null, surface: '#ffffff', min: 4.5},
  {name: '成功实心面白字', fg: 'success-solid', bg: null, surface: '#ffffff', min: 4.5},
  {name: '警告实心面白字', fg: 'warning-solid', bg: null, surface: '#ffffff', min: 4.5},
  {name: '强调文字于表面', fg: 'accent-text', bg: 'surface', min: 4.5},
  {name: '强调文字于提升表面', fg: 'accent-text', bg: 'surface-raised', min: 4.5},
  {name: '强调文字于弱底', fg: 'accent-text', bg: 'accent-soft', min: 4.5},
  {name: '正文于表面', fg: 'content', bg: 'surface', min: 4.5},
  {name: '正文于提升表面', fg: 'content', bg: 'surface-raised', min: 4.5},
  {name: '次要文字于表面', fg: 'content-secondary', bg: 'surface', min: 4.5},
  {name: '弱化文字于表面', fg: 'content-muted', bg: 'surface', min: 4.5},
  {name: '危险文字于表面', fg: 'danger', bg: 'surface', min: 4.5},
  {name: '成功文字于表面', fg: 'success', bg: 'surface', min: 4.5},
  {name: '警告文字于表面', fg: 'warning', bg: 'surface', min: 4.5},
  {name: '焦点环于提升表面', fg: 'focus-ring', bg: 'surface-raised', min: 3}
];

const HEX = /^#[0-9a-f]{6}$/iu;

export function parseTokens(css) {
  const light = {};
  const dark = {};
  const stack = [];
  let current = 'light';

  for (const rawLine of css.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line.endsWith('{')) {
      const selector = line.slice(0, -1).trim();
      stack.push(selector);
      if (/dark/iu.test(selector)) current = 'dark';
      continue;
    }
    if (line.startsWith('}')) {
      stack.pop();
      current = stack.some((selector) => /dark/iu.test(selector)) ? 'dark' : 'light';
      continue;
    }
    const decl = /^--iq-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6}|[a-z-]+)\s*;/u.exec(line);
    if (!decl) continue;
    const [, name, value] = decl;
    if (!HEX.test(value)) continue;
    (current === 'dark' ? dark : light)[name] = value.toLowerCase();
  }

  return {light, dark};
}

export function relativeLuminance(hex) {
  const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function contrastRatio(fg, bg) {
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function evaluate(tokens) {
  const results = [];
  for (const mode of ['light', 'dark']) {
    // 暗色块只覆盖部分角色，其余按 CSS 级联从 :root 继承
    const set = mode === 'dark' ? {...tokens.light, ...tokens.dark} : tokens.light;
    for (const pair of PAIRS) {
      const fg = set[pair.fg];
      const bg = pair.surface ?? set[pair.bg];
      if (!fg || !bg) {
        results.push({mode, name: pair.name, fg, bg, ratio: null, min: pair.min, pass: false, missing: true});
        continue;
      }
      const ratio = Number(contrastRatio(fg, bg).toFixed(2));
      results.push({mode, name: pair.name, fg, bg, ratio, min: pair.min, pass: ratio >= pair.min});
    }
  }
  return results;
}

function main() {
  const failures = [];
  const rows = [];

  for (const source of SOURCES) {
    const filePath = path.join(repoRoot, source.file);
    if (!fs.existsSync(filePath)) {
      console.error(`[contrast] 缺少令牌文件：${source.file}`);
      process.exit(1);
    }
    const results = evaluate(parseTokens(fs.readFileSync(filePath, 'utf8')));
    for (const item of results) {
      rows.push({workspace: source.workspace, ...item});
      if (!item.pass) failures.push({workspace: source.workspace, ...item});
    }
  }

  for (const row of rows) {
    const status = row.pass ? 'PASS' : 'FAIL';
    const ratio = row.missing ? 'missing' : `${row.ratio.toFixed(2)}:1`;
    console.log(`${status}  ${row.workspace}/${row.mode}  ${String(row.name).padEnd(20)} ${String(ratio).padStart(9)}  (需 ≥${row.min})`);
  }

  if (failures.length > 0) {
    console.error(`\n[contrast] ${failures.length} 项未达标`);
    process.exit(1);
  }

  console.log(`\n[contrast] ${rows.length} 项全部达标`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
