#!/usr/bin/env node
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {contrastRatio, evaluate, parseTokens, relativeLuminance} from './check_contrast.mjs';

const BASE = {
  light: {
    'accent-solid': '#1f6fd0',
    'accent-text': '#1f6fd0',
    'accent-soft': '#f2f6fd',
    'danger-solid': '#c03639',
    'success-solid': '#217a3c',
    'warning-solid': '#a05a00',
    danger: '#c03639',
    success: '#217a3c',
    warning: '#a05a00',
    content: '#1f2329',
    'content-secondary': '#5a5e66',
    'content-muted': '#6b6f76',
    surface: '#ffffff',
    'surface-raised': '#f5f7fb',
    'focus-ring': '#1f6fd0'
  },
  dark: {
    'accent-text': '#4c9aff',
    'accent-soft': '#1b2a3d',
    danger: '#f07a7a',
    success: '#63c08a',
    warning: '#e0a050',
    content: '#e8eaed',
    'content-secondary': '#9aa0a6',
    'content-muted': '#8a9096',
    surface: '#17181a',
    'surface-raised': '#1f2023',
    'focus-ring': '#79b8ff'
  }
};

test('contrastRatio 对极端值为 21:1 与 1:1', () => {
  assert.equal(Number(contrastRatio('#000000', '#ffffff').toFixed(2)), 21);
  assert.equal(Number(contrastRatio('#ffffff', '#ffffff').toFixed(2)), 1);
});

test('relativeLuminance 对白色与黑色返回边界值', () => {
  assert.equal(relativeLuminance('#ffffff'), 1);
  assert.equal(relativeLuminance('#000000'), 0);
});

test('达标令牌全部通过，且暗色继承 :root 的实心面令牌', () => {
  const results = evaluate(BASE);
  const failures = results.filter((item) => !item.pass);
  assert.deepEqual(failures, []);
  // 暗色块未重定义 danger-solid，应继承 :root 值
  const darkDanger = results.find((item) => item.mode === 'dark' && item.name === '危险实心面白字');
  assert.equal(darkDanger.bg, '#ffffff');
  assert.equal(darkDanger.ratio, 5.49);
});

test('低对比度令牌必须判为失败', () => {
  const broken = {light: {...BASE.light, 'accent-solid': '#409eff'}, dark: BASE.dark};
  const results = evaluate(broken);
  const failed = results.filter((item) => !item.pass);
  assert.ok(failed.length > 0);
  assert.ok(failed.some((item) => item.mode === 'light' && item.name === '强调实心面白字'));
});

test('缺失令牌判为失败而非静默跳过', () => {
  const missing = {light: {...BASE.light, 'focus-ring': undefined}, dark: BASE.dark};
  const results = evaluate(missing);
  const target = results.find((item) => item.name === '焦点环于提升表面');
  assert.equal(target.pass, false);
  assert.equal(target.missing, true);
});

test('parseTokens 区分明暗块并忽略非 --iq 变量', () => {
  const css = `
:root {
  --iq-accent-solid: #1f6fd0;
  --iq-surface: #ffffff;
  --el-color-primary: #1f6fd0;
}
html.dark {
  --iq-surface: #17181a;
}
`;
  const tokens = parseTokens(css);
  assert.equal(tokens.light['accent-solid'], '#1f6fd0');
  assert.equal(tokens.light['surface'], '#ffffff');
  assert.equal(tokens.dark['surface'], '#17181a');
  assert.equal(tokens.light['el-color-primary'], undefined);
});
