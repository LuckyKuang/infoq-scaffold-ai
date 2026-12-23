#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const required = [
  'backend/infoq-admin/Dockerfile',
  'deploy/bin/infoq.sh',
  'deploy/docker/docker-compose.yml',
  'deploy/install.sh',
  'frontend-react/Dockerfile',
  'frontend-react/package.json',
  'frontend-react/pnpm-lock.yaml',
  'frontend-react/pnpm-workspace.yaml',
  'frontend-vue/Dockerfile',
  'frontend-vue/package.json',
  'frontend-vue/pnpm-lock.yaml',
  'frontend-vue/pnpm-workspace.yaml',
  'sql/infoq_scaffold_3.0.0.sql',
  'tools/production_config.d.mts',
  'tools/production_config.mjs'
];

function verifyDeployBundle(file) {
  if (!path.isAbsolute(file) || !fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()) throw new Error('部署包必须是普通文件');
  const result = spawnSync('tar', ['-tzf', file], {encoding: 'utf8', timeout: 30000});
  if (result.error || result.status !== 0) throw new Error('无法读取部署包目录');
  const entries = result.stdout.split(/\r?\n/u).filter(Boolean);
  if (entries.some(entry => entry.startsWith('/') || entry.split('/').includes('..'))) throw new Error('部署包包含越界路径');
  const roots = new Set(entries.map(entry => entry.split('/')[0]));
  if (roots.size !== 1 || ![...roots][0]) throw new Error('部署包必须只有一个顶层目录');
  const root = [...roots][0];
  const actual = new Set(entries);
  for (const item of required) {
    if (!actual.has(`${root}/${item}`)) throw new Error(`部署包缺少必需文件: ${item}`);
  }
  return {root, entries: entries.length};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const file = path.resolve(process.argv[2] || '');
    const result = verifyDeployBundle(file);
    console.log(`[deploy-bundle] PASS ${result.root} entries=${result.entries}`);
  } catch (error) {
    console.error(`[deploy-bundle] FAIL ${error.message}`);
    process.exitCode = 1;
  }
}
