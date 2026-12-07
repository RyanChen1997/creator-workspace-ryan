'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const repo = 'RyanChen1997/creator-workspace-ryan';
const releaseUrl = `https://github.com/${repo}/releases/latest`;
const day = 86400000;

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function saveJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + randomUUID();
  try {
    fs.writeFileSync(tmp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}
function newer(a, b) {
  const parts = a.split('.').map(Number), old = b.split('.').map(Number);
  for (let i = 0; i < Math.max(parts.length, old.length); i++) {
    const diff = (parts[i] || 0) - (old[i] || 0);
    if (diff) return diff > 0;
  }
  return false;
}
function prepareExtension(source, userData) {
  const dir = path.join(userData, 'browser-extensions', 'chrome');
  const stage = dir + '.next', backup = dir + '.previous';
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  if (!fs.existsSync(dir) && fs.existsSync(backup)) fs.renameSync(backup, dir);
  const manifest = (base) => readJson(path.join(base, 'manifest.json'), {});
  const wanted = manifest(source), installed = manifest(dir);
  if (!wanted.key || !wanted.version) throw Error('安装包内的扩展不完整');
  if (installed.key === wanted.key && installed.version && !newer(wanted.version, installed.version)) return dir;
  fs.rmSync(stage, { recursive: true, force: true });
  fs.cpSync(source, stage, { recursive: true });
  const check = manifest(stage);
  if (check.key !== wanted.key || check.version !== wanted.version || !fs.statSync(path.join(stage, check.background.service_worker)).isFile()) throw Error('扩展文件校验失败');
  fs.rmSync(backup, { recursive: true, force: true });
  if (fs.existsSync(dir)) fs.renameSync(dir, backup);
  try { fs.renameSync(stage, dir); } catch (e) {
    if (fs.existsSync(backup)) fs.renameSync(backup, dir);
    throw e;
  }
  fs.rmSync(backup, { recursive: true, force: true });
  return dir;
}
function updateChecker({ file, version, fetcher, now = Date.now }) {
  let state = readJson(file, {}) || {}, pending;
  const status = () => ({ version, available: state.latest && newer(state.latest, version) ? state.latest : null, summary: state.summary || '', error: state.error || null });
  async function check(force = false) {
    if (pending) return pending;
    if (!force && state.checked && now() - state.checked < day && now() >= state.checked) return status();
    pending = (async () => {
      state.checked = now();
      try {
        const res = await fetcher(`https://api.github.com/repos/${repo}/releases/latest`, { signal: AbortSignal.timeout(9000), redirect: 'error' });
        if (!res.ok) throw Error();
        const data = await res.json();
        const latest = /^v?(\d+\.\d+\.\d+)$/.exec(data.tag_name)?.[1];
        if (data.prerelease || data.draft || !latest) throw Error();
        Object.assign(state, { latest, summary: String(data.body || '').slice(0, 350), error: null });
      } catch { state.error = '暂时无法检查稳定版本，请稍后再试。'; }
      saveJson(file, state);
      return status();
    })();
    try { return await pending; } finally { pending = null; }
  }
  return { check, status };
}
module.exports = { readJson, saveJson, prepareExtension, updateChecker, releaseUrl };
