'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

// Keep logs outside the content tree. The renderer never supplies a filesystem path.
function failureLog(userData) {
  const folder = (root) =>
    path.join(
      userData,
      'sync-failures',
      createHash('sha256').update(root).digest('hex'),
    );
  return {
    folder,
    append(root, event) {
      const dir = folder(root),
        file = path.join(dir, 'failures.jsonl');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const size = fs.statSync(file, { throwIfNoEntry: false })?.size || 0;
      if (size >= 1024 * 1024)
        fs.renameSync(file, path.join(dir, 'failures.previous.jsonl'));
      fs.appendFileSync(file, JSON.stringify(event) + '\n', { mode: 0o600 });
    },
  };
}
function safeMessage(value) {
  return String(value ?? '未知错误')
    .replace(/(?:[\w+.-]+:\/\/|www\.)[^\s<>"']+/gi, '[链接已隐藏]')
    .replace(
      /\b(?:authorization|cookie|set-cookie|[\w-]*(?:token|secret|password|session|csrf|api[_-]?key)[\w-]*)["']?\s*[:=].*/gis,
      '[认证信息已隐藏]',
    )
    .replace(/\bBearer\s+\S+|\b[a-f\d]{40,}\b/gi, '[已隐藏]')
    .replace(/[\u0000-\u001f]+/g, ' ')
    .slice(0, 480);
}
module.exports = { failureLog, safeMessage };
