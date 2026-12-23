#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parseReleaseVersion} from '../../../tools/lib/release_version.mjs';

const args = process.argv.slice(2);
if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
  console.log('Usage: node skills/release-cli/scripts/verify_release_assets.mjs <asset-directory> --version <x.y.z[-rcN]>\n按显式版本只读检查：RC 目录必须为空；正式版仅允许 infoq-admin.jar、infoq-deploy-<version>.tar.gz、SHA256SUMS 三个非空普通文件。');
  process.exit(0);
}
try {
  if (args.length !== 3 || !args[0] || args[0].startsWith('-') || args[1] !== '--version') throw new Error('需要一个资产目录和显式 --version；未知、重复、缺值或多余参数不受支持');
  const version = parseReleaseVersion(args[2]);
  if (!version) throw new Error('无效 --version；仅支持 x.y.z 或 x.y.z-rcN（N>0、无前导零）');
  const directory = path.resolve(args[0]);
  const expected = ['SHA256SUMS', 'infoq-admin.jar', `infoq-deploy-${version.version}.tar.gz`].sort();
  if (!fs.lstatSync(directory).isDirectory()) throw new Error('资产根路径必须是普通目录');
  const entries = fs.readdirSync(directory).sort();
  if (version.isPrerelease) {
    if (entries.length !== 0) throw new Error(`RC 源码发布禁止附加资产：${entries.join(', ')}`);
    console.log('Release assets check passed: source-only RC, 0 attached files');
    process.exit(0);
  }
  if (JSON.stringify(entries) !== JSON.stringify(expected)) throw new Error(`资产集合错误：期望 ${expected.join(', ')}，实际 ${entries.join(', ') || '(empty)'}`);
  for (const name of expected) {
    const stat = fs.lstatSync(path.join(directory, name));
    if (!stat.isFile() || stat.size === 0) throw new Error(`资产必须是非空普通文件：${name}`);
  }
  const checksumFile = path.join(directory, 'SHA256SUMS');
  const lines = fs.readFileSync(checksumFile, 'utf8').trimEnd().split(/\r?\n/u);
  if (lines.length !== 2) throw new Error('SHA256SUMS 必须恰好包含 jar 与部署包两行');
  const checksums = new Map();
  for (const line of lines) {
    const match = /^([a-f0-9]{64})  (.+)$/u.exec(line);
    if (!match) throw new Error(`SHA256SUMS 行格式错误：${line}`);
    if (checksums.has(match[2])) throw new Error(`SHA256SUMS 重复文件：${match[2]}`);
    checksums.set(match[2], match[1]);
  }
  for (const name of expected.filter((name) => name !== "SHA256SUMS")) {
    const actual = createHash('sha256').update(fs.readFileSync(path.join(directory, name))).digest('hex');
    if (checksums.get(name) !== actual) throw new Error(`SHA256SUMS 校验失败：${name}`);
  }
  console.log('Release assets check passed: 3 non-empty files with verified SHA256SUMS');
} catch (error) {
  console.error(`Release assets check failed: ${error.message}`);
  process.exitCode = 1;
}
