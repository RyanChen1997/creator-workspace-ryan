'use strict';
// Build-time only. Never import this module from Electron or ship it in app.asar.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const localFile = path.join(os.homedir(), '.config', 'creator-workspace-ryan', 'posthog-project-token');
function validate(token) {
  if (!/^phc_[A-Za-z0-9_-]+$/.test(token)) throw Error('需要 phc_ 开头的 PostHog Project Token，不要使用个人或服务端密钥');
  return token;
}
function buildMetadata(target, token, file = localFile) {
  if (target !== 'mac' && target !== 'win') return {};
  if (!token) {
    try { token = fs.readFileSync(file, 'utf8').trim(); }
    catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  }
  return { posthogProjectToken: validate(token), telemetryPlatform: target === 'mac' ? 'darwin' : 'win32' };
}
if (require.main === module) {
  const token = validate(process.env.CW_POSTHOG_PROJECT_TOKEN || '');
  fs.mkdirSync(path.dirname(localFile), { recursive: true, mode: 0o700 });
  fs.writeFileSync(localFile, token + '\n', { mode: 0o600 });
  fs.chmodSync(localFile, 0o600);
  console.log('已保存到仓库外的本机打包配置。下次 dist:mac / dist:win 会自动注入。');
}
module.exports = { buildMetadata };
