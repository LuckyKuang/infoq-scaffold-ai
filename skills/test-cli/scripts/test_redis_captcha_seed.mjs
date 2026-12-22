#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {encryptHeaderKey, encryptWithAesEcbPkcs7, randomAesKey} from '../../../tools/lib/backend_login.mjs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {
  DEFAULT_CAPTCHA_KEY_PREFIX,
  encodeCommand,
  parseRespValue,
  seedCaptchaAnswer,
} from './redis_captcha_seed.mjs';
import {loginWithRealCaptcha} from './captcha_login.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..', '..');
const runDir = path.join(repoRoot, 'tmp', 'test-cli', 'redis-captcha-seed-test');

let passed = 0;
const failures = [];

function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`PASS ${name}`);
    })
    .catch((error) => {
      failures.push({name, error});
      console.error(`FAIL ${name}: ${error.message}`);
    });
}

function startFakeRedis() {
  const commands = [];
  const server = net.createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (true) {
        let parsed;
        try {
          parsed = parseRespValue(buffer, 0);
        } catch (error) {
          socket.write(`-ERR ${error.message}\r\n`);
          buffer = Buffer.alloc(0);
          break;
        }
        if (!parsed) break;
        buffer = buffer.subarray(parsed.nextOffset);
        const command = parsed.value.map(String);
        commands.push(command);
        const name = String(command[0] || '').toUpperCase();
        if (name === 'AUTH' || name === 'SELECT' || name === 'SET') {
          socket.write('+OK\r\n');
        } else if (name === 'PING') {
          socket.write('+PONG\r\n');
        } else {
          socket.write('-ERR unsupported command\r\n');
        }
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({server, port: server.address().port, commands});
    });
  });
}

function startFakeBackend() {
  const server = http.createServer((request, response) => {
    if (request.url === '/auth/code') {
      response.writeHead(200, {'content-type': 'application/json'});
      response.end(JSON.stringify({
        code: 200,
        data: {
          captchaEnabled: true,
          uuid: 'uuid-1',
          img: Buffer.from('fake-captcha-image').toString('base64'),
        },
      }));
      return;
    }
    if (request.url === '/auth/login' && request.method === 'POST') {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        response.writeHead(200, {'content-type': 'application/json'});
        response.end(JSON.stringify({code: 200, data: {access_token: 'token-1'}}));
      });
      return;
    }
    response.writeHead(404, {'content-type': 'application/json'});
    response.end(JSON.stringify({code: 404}));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({server, port: server.address().port});
    });
  });
}

function readCaptchaDefaults(overrides = {}) {
  const env = {...process.env};
  for (const name of [
    'INFOQ_TEST_REDIS_HOST', 'INFOQ_TEST_REDIS_PORT', 'INFOQ_TEST_REDIS_USERNAME',
    'INFOQ_TEST_REDIS_PASSWORD', 'INFOQ_TEST_REDIS_DATABASE',
    'REDIS_HOST', 'REDIS_PORT', 'REDIS_USERNAME', 'REDIS_PASSWORD', 'REDIS_DATABASE',
  ]) delete env[name];
  Object.assign(env, overrides);
  const moduleUrl = pathToFileURL(path.join(scriptDir, 'captcha_login.mjs')).href;
  const source = `import {DEFAULT_CAPTCHA_LOGIN_OPTIONS} from ${JSON.stringify(moduleUrl)};
const options = DEFAULT_CAPTCHA_LOGIN_OPTIONS;
console.log(JSON.stringify({host: options.redisHost, port: options.redisPort, username: options.redisUsername, password: options.redisPassword, database: options.redisDatabase}));`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], {env, encoding: 'utf8', timeout: 10000});
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

await test('captcha defaults ignore generic Redis environment variables', () => {
  assert.deepEqual(readCaptchaDefaults({
    REDIS_HOST: 'redis.shared.test', REDIS_PORT: '6380', REDIS_USERNAME: 'shared-user',
    REDIS_PASSWORD: 'shared-password', REDIS_DATABASE: '9',
  }), {host: '127.0.0.1', port: 6379, username: '', password: '', database: 0});
});

await test('captcha defaults prefer namespaced test Redis environment variables', () => {
  assert.deepEqual(readCaptchaDefaults({
    REDIS_HOST: 'redis.shared.test', REDIS_PORT: '6380', REDIS_USERNAME: 'shared-user',
    REDIS_PASSWORD: 'shared-password', REDIS_DATABASE: '9',
    INFOQ_TEST_REDIS_HOST: '127.0.0.2', INFOQ_TEST_REDIS_PORT: '6381', INFOQ_TEST_REDIS_USERNAME: 'test-user',
    INFOQ_TEST_REDIS_PASSWORD: 'test-password', INFOQ_TEST_REDIS_DATABASE: '10',
  }), {host: '127.0.0.2', port: 6381, username: 'test-user', password: 'test-password', database: 10});
});

await test('encodeCommand encodes RESP arrays and unicode payloads', () => {
  assert.equal(encodeCommand(['SET', 'k', '值']), '*3\r\n$3\r\nSET\r\n$1\r\nk\r\n$3\r\n值\r\n');
});

await test('random AES key preserves the backend RSA/AES wire protocol', () => {
  const aesKey = randomAesKey();
  assert.match(aesKey, /^[A-Za-z0-9]{32}$/u);
  const plaintext = JSON.stringify({username: 'fixture', password: '边界密码!'});
  const ciphertext = encryptWithAesEcbPkcs7(plaintext, aesKey);
  const decipher = crypto.createDecipheriv('aes-256-ecb', Buffer.from(aesKey), null);
  assert.equal(Buffer.concat([decipher.update(ciphertext, 'base64'), decipher.final()]).toString(), plaintext);
  const {publicKey, privateKey} = crypto.generateKeyPairSync('rsa', {modulusLength: 2048});
  const publicBase64 = publicKey.export({type: 'spki', format: 'der'}).toString('base64');
  // OpenSSL 3 may disallow PKCS#1 v1.5 privateDecrypt; decode the fixture's raw block explicitly.
  const block = crypto.privateDecrypt({key: privateKey, padding: crypto.constants.RSA_NO_PADDING}, Buffer.from(encryptHeaderKey(aesKey, publicBase64), 'base64'));
  assert.equal(block[0], 0);
  assert.equal(block[1], 2);
  const separator = block.indexOf(0, 2);
  assert.ok(separator >= 10);
  assert.equal(block.subarray(separator + 1).toString(), Buffer.from(aesKey).toString('base64'));
});

await test('an already interrupted login sends no HTTP or Redis request', async () => {
  const controller = new AbortController();
  controller.abort(new Error('fixture cancelled'));
  await assert.rejects(loginWithRealCaptcha({signal: controller.signal, runDir, loginCandidates: 'fixture:secret'}), /fixture cancelled/);
});

await test('login evidence paths cannot escape repository tmp', async () => {
  await assert.rejects(loginWithRealCaptcha({runDir: path.join(repoRoot, 'outside-evidence')}), /inside the repository tmp/);
  await assert.rejects(loginWithRealCaptcha({runId: '../../outside-evidence'}), /simple slug/);
});

await test('parseRespValue handles simple strings, bulk strings, arrays, nulls, and errors', () => {
  assert.deepEqual(parseRespValue(Buffer.from('+OK\r\n')), {value: 'OK', nextOffset: 5});
  assert.deepEqual(parseRespValue(Buffer.from('$5\r\nhello\r\n')), {value: 'hello', nextOffset: 11});
  assert.deepEqual(parseRespValue(Buffer.from('*2\r\n$3\r\nfoo\r\n$3\r\nbar\r\n')), {
    value: ['foo', 'bar'],
    nextOffset: 22,
  });
  assert.deepEqual(parseRespValue(Buffer.from('$-1\r\n')), {value: null, nextOffset: 5});
  assert.equal(parseRespValue(Buffer.from('$5\r\nhel')), null);
  assert.throws(() => parseRespValue(Buffer.from('-ERR bad auth\r\n')), /Redis error: ERR bad auth/u);
});

await test('seedCaptchaAnswer authenticates, selects the database, and writes a JSON string answer', async () => {
  const fake = await startFakeRedis();
  try {
    const result = await seedCaptchaAnswer({
      uuid: 'uuid-1',
      answer: '2468',
      host: '127.0.0.1',
      port: fake.port,
      password: 'secret',
      database: 15,
      ttlMs: 120000,
    });
    assert.equal(result.key, `${DEFAULT_CAPTCHA_KEY_PREFIX}uuid-1`);
    assert.deepEqual(fake.commands, [
      ['AUTH', 'secret'],
      ['SELECT', '15'],
      ['SET', `${DEFAULT_CAPTCHA_KEY_PREFIX}uuid-1`, '"2468"', 'PX', '120000'],
    ]);
  } finally {
    fake.server.close();
  }
});

await test('loginWithRealCaptcha uses the seeded answer', async () => {
  const fakeRedis = await startFakeRedis();
  const fakeBackend = await startFakeBackend();
  try {
    const login = await loginWithRealCaptcha({
      backendUrl: `http://127.0.0.1:${fakeBackend.port}`,
      username: 'admin',
      password: 'fixture-password',
      loginCandidates: '',
      maxCaptchaAttempts: 1,
      captchaAnswer: '2468',
      redisHost: '127.0.0.1',
      redisPort: fakeRedis.port,
      redisPassword: '',
      redisDatabase: 0,
      runDir,
    });
    assert.equal(login.token, 'token-1');
    assert.equal(login.attempts.length, 1);
    assert.equal(login.attempts[0].captchaCode, '2468');
    assert.deepEqual(fakeRedis.commands, [
      ['SET', `${DEFAULT_CAPTCHA_KEY_PREFIX}uuid-1`, '"2468"', 'PX', '120000'],
    ]);
  } finally {
    fakeRedis.server.close();
    fakeBackend.server.close();
    fs.rmSync(runDir, {recursive: true, force: true});
  }
});

if (failures.length > 0) {
  console.error(`\n${failures.length} test(s) failed, ${passed} passed`);
  process.exit(1);
}
console.log(`\nAll ${passed} redis captcha seed tests passed`);
