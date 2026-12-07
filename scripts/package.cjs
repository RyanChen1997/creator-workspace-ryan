'use strict';
// Produce a local installer and a checksum, never publish or modify a remote.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const win = process.argv[2] === 'win';
if (!win && process.argv[2] !== 'mac') throw Error('期望 mac 或 win');
process.env.CW_PACKAGE_TARGET = win ? 'win' : 'mac';
const config = require('../release.config.cjs');
console.log(config.extraMetadata.posthogProjectToken ? '使用统计：安装包已配置，首次启动默认开启，可在设置中关闭。' : '使用统计：未配置，本次安装包不会上报。');
const cli = require.resolve('electron-builder/cli.js');
const args = [cli, '--config', 'release.config.cjs', ...(win ? ['--win', '--x64'] : ['--mac', '--arm64']), '--publish', 'never'];
// Use the locally installed Electron on a native build rather than downloading it again.
if (process.env.CW_ELECTRON_ZIP) {
  const archive = path.resolve(process.env.CW_ELECTRON_ZIP);
  const file = `electron-v${require('electron/package.json').version}-${win ? 'win32-x64' : 'darwin-arm64'}.zip`;
  const digest = createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
  if (digest !== require('electron/checksums.json')[file]) throw Error('Electron ZIP 与目标架构的官方 SHA-256 不匹配');
  args.push('-c.electronDist=' + archive);
} else if ((win && process.platform === 'win32' && process.arch === 'x64') || (!win && process.platform === 'darwin' && process.arch === 'arm64')) args.push('-c.electronDist=node_modules/electron/dist');
const result = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: path.join(__dirname, '..'), env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
if (result.status !== 0) process.exit(result.status || 1);
const version = require('../package.json').version;
const name = config.artifactName.replace('${version}', version).replace('${os}', win ? 'win' : 'mac').replace('${arch}', win ? 'x64' : 'arm64').replace('${ext}', win ? 'exe' : 'dmg');
const target = path.join(__dirname, '../dist', name);
(async () => {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(target)) hash.update(chunk);
  fs.writeFileSync(target + '.sha256', `${hash.digest('hex')}  ${name}\n`);
})().catch(e => { console.error(e); process.exitCode = 1; });
