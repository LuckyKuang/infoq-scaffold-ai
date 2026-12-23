#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync} from 'node:crypto';
import {createRuntimeConfig, renderRuntimeConfig, writeRuntimeConfigs} from './render-runtime-config.mjs';

const pair = () => generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: {format: 'der', type: 'spki'},
  privateKeyEncoding: {format: 'der', type: 'pkcs8'}
});
const request = pair();
const response = pair();
const env = {
  VITE_APP_BASE_API: '/prod-api',
  VITE_APP_TITLE: 'InfoQ Admin',
  VITE_APP_LOGO_TITLE: 'InfoQ',
  VITE_APP_CLIENT_ID: 'client_1',
  VITE_APP_ENCRYPT: 'true',
  VITE_APP_RSA_PUBLIC_KEY: request.publicKey.toString('base64'),
  VITE_APP_RSA_PRIVATE_KEY: response.privateKey.toString('base64'),
  VITE_APP_WEBSOCKET: 'false',
  VITE_APP_SSE: 'true',
  INFOQ_API_REQUEST_PRIVATE_KEY: request.privateKey.toString('base64')
};

const config = createRuntimeConfig(env);
assert.equal(config.apiBase, '/prod-api');
assert.equal(config.encrypt, true);
assert.equal(config.websocket, false);
assert.ok(!renderRuntimeConfig(config).includes(env.INFOQ_API_REQUEST_PRIVATE_KEY));
assert.throws(() => createRuntimeConfig({...env, VITE_APP_BASE_API: 'https://api.example.com'}), /apiBase/u);
assert.throws(() => createRuntimeConfig({...env, VITE_APP_ENCRYPT: 'yes'}), /VITE_APP_ENCRYPT/u);

const root = fs.mkdtempSync(path.join(process.cwd(), 'tmp/runtime-config-test-'));
try {
  const result = writeRuntimeConfigs(root, 'all', env);
  assert.equal(result.files, 2);
  for (const frontend of ['vue', 'react']) {
    const content = fs.readFileSync(path.join(root, frontend, 'config.js'), 'utf8');
    assert.match(content, /window\.__INFOQ_CONFIG__/u);
    assert.ok(!content.includes(env.INFOQ_API_REQUEST_PRIVATE_KEY));
  }
} finally {
  fs.rmSync(root, {recursive: true, force: true});
}
console.log('runtime config renderer tests passed');