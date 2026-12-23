#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createPrivateKey, createPublicKey, randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {assertSafePath} from './render-gateway.mjs';
import {readProductionConfig, validateProductionConfig} from '../../tools/production_config.mjs';

const requireText = (env, name) => {
  const value = env[name];
  if (typeof value !== 'string' || !value || value !== value.trim() || /[\u0000-\u001f\u007f]/u.test(value)) throw new Error(`缺失或无效运行时配置: ${name}`);
  return value;
};

const requireBoolean = (env, name) => {
  const value = env[name];
  if (value !== 'true' && value !== 'false') throw new Error(`运行时布尔配置必须为 true/false: ${name}`);
  return value === 'true';
};

const requireRsa = (value, name, privateKey) => {
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(value)) throw new Error(`RSA 必须为单行 Base64 DER: ${name}`);
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value) throw new Error(`RSA Base64 无效: ${name}`);
  const key = privateKey
    ? createPrivateKey({key: bytes, format: 'der', type: 'pkcs8'})
    : createPublicKey({key: bytes, format: 'der', type: 'spki'});
  if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails.modulusLength < 2048) throw new Error(`RSA 必须为至少2048位 RSA: ${name}`);
};

export function createRuntimeConfig(env) {
  const apiBase = env.VITE_APP_BASE_API || '/prod-api';
  if (apiBase !== '/prod-api') throw new Error('运行时 apiBase 必须为 /prod-api');
  const title = requireText(env, 'VITE_APP_TITLE');
  const clientId = requireText(env, 'VITE_APP_CLIENT_ID');
  if (!/^[A-Za-z0-9_-]{3,128}$/u.test(clientId)) throw new Error('运行时 clientId 无效');
  const requestPublicKey = requireText(env, 'VITE_APP_RSA_PUBLIC_KEY');
  const responsePrivateKey = requireText(env, 'VITE_APP_RSA_PRIVATE_KEY');
  requireRsa(requestPublicKey, 'VITE_APP_RSA_PUBLIC_KEY', false);
  requireRsa(responsePrivateKey, 'VITE_APP_RSA_PRIVATE_KEY', true);
  return {
    apiBase,
    title,
    logoTitle: env.VITE_APP_LOGO_TITLE || title,
    clientId,
    encrypt: requireBoolean(env, 'VITE_APP_ENCRYPT'),
    requestPublicKey,
    responsePrivateKey,
    websocket: requireBoolean(env, 'VITE_APP_WEBSOCKET'),
    sse: requireBoolean(env, 'VITE_APP_SSE')
  };
}

export function renderRuntimeConfig(config) {
  return `window.__INFOQ_CONFIG__ = Object.freeze(${JSON.stringify(config, null, 2)});\n`;
}

export function writeRuntimeConfigs(root, target, env) {
  assertSafePath(root);
  if (!['all', 'vue', 'react'].includes(target)) throw new Error('INFOQ_FRONTEND_TARGET 无效');
  const config = createRuntimeConfig(env);
  const content = renderRuntimeConfig(config);
  const targets = target === 'all' ? ['vue', 'react'] : [target];
  const files = targets.map((name) => path.join(root, name, 'config.js'));
  const staged = [];
  for (const file of files) {
    assertSafePath(file);
    const directory = path.dirname(file);
    fs.mkdirSync(directory, {recursive: true, mode: 0o755});
    assertSafePath(directory);
    if (fs.existsSync(file) && (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink() || fs.lstatSync(file).nlink !== 1)) throw new Error(`运行时配置目标必须是普通文件: ${file}`);
    const temporary = path.join(directory, `.infoq-runtime-${randomUUID()}`);
    fs.writeFileSync(temporary, content, {encoding: 'utf8', mode: 0o644, flag: 'wx'});
    staged.push({temporary, file});
  }
  try {
    for (const {temporary, file} of staged) fs.renameSync(temporary, file);
  } finally {
    for (const {temporary} of staged) fs.rmSync(temporary, {force: true});
  }
  return {target, files: files.length, bytes: Buffer.byteLength(content)};
}

function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log('用法: node deploy/bin/render-runtime-config.mjs render --execute\n读取 INFOQ_ENV_FILE/INFOQ_DEPLOY_ROOT/INFOQ_FRONTEND_TARGET，生成白名单 config.js；不打印配置值。');
    return;
  }
  if (!(args.length === 2 && args[0] === 'render' && args[1] === '--execute')) throw new Error('只接受 render --execute');
  const file = process.env.INFOQ_ENV_FILE;
  if (!file) throw new Error('缺少 INFOQ_ENV_FILE');
  const env = {...process.env, ...readProductionConfig(file)};
  validateProductionConfig(env, {scope: 'deploy', source: 'controlled-file'});
  const result = writeRuntimeConfigs(env.INFOQ_DEPLOY_ROOT, env.INFOQ_FRONTEND_TARGET || 'all', env);
  console.log(`[runtime-config] rendered ${result.files} file(s) for ${result.target}; bytes=${result.bytes}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(`[runtime-config] ${error.message}`); process.exitCode = 1; }
}