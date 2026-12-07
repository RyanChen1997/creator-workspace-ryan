'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const YAML = require('yaml');
const { manifest, safe, assets, image } = require('./workspace.cjs');

function dirFor(ws, key, type) {
  manifest(ws, key);
  if (!['script', 'article'].includes(type)) throw Error('未知文档类型');
  return safe(ws.root, path.join('作品', key));
}
// Keep the existing title convention; other front matter belongs to the author.
function article(raw) {
  const fm = /^(?:\uFEFF)?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(
    raw,
  );
  const header = fm?.index === 0 ? fm[0] : '';
  const meta = header ? YAML.parseDocument(fm[1]) : null;
  if (
    meta &&
    (meta.errors.length || (meta.contents && !YAML.isMap(meta.contents)))
  )
    throw Error('文章 front matter 不是有效的 YAML 对象');
  const field = meta?.has('title')
    ? 'title'
    : meta?.has('标题')
      ? '标题'
      : null;
  const rest = raw.slice(header.length);
  const heading =
    !field && /^(?:\r?\n)*#\s+([^\r\n]+)(?:\r?\n){0,2}/.exec(rest);
  return {
    title: String(field ? (meta.get(field) ?? '') : heading ? heading[1] : ''),
    body: heading ? rest.slice(heading[0].length) : rest,
    meta,
    field,
    header,
    heading,
  };
}
function readDoc(ws, key, type) {
  dirFor(ws, key, type);
  const raw = assets(ws, key, type);
  const { title, body } =
    type === 'article' ? article(raw) : { title: '', body: raw };
  return { raw, title, body };
}
function saveDoc(ws, key, type, base, title, body) {
  const dir = dirFor(ws, key, type);
  if (
    typeof base !== 'string' ||
    typeof body !== 'string' ||
    typeof title !== 'string' ||
    /[\r\n]/.test(title)
  )
    throw Error('无效文稿');
  if (assets(ws, key, type) !== base)
    throw Error(
      '文件已在外部修改，未覆盖。请先复制要保留的草稿，再取消编辑以读取磁盘版本。',
    );
  let raw = body;
  if (type === 'article') {
    const a = article(base),
      nl = base.includes('\r\n') ? '\r\n' : '\n';
    if (a.heading)
      raw = a.header + (title ? `# ${title}${nl}${nl}` : '') + body;
    else if (title === a.title)
      raw =
        a.header +
        (a.header && body && !a.header.endsWith('\n') ? nl : '') +
        body;
    else {
      const meta = a.meta ?? new YAML.Document({});
      meta.set(a.field ?? 'title', title);
      raw = `---${nl}${meta.toString().trimEnd().replace(/\r?\n/g, nl)}${nl}---${nl}${body}`;
    }
  }
  if (Buffer.byteLength(raw) > 2 * 1024 * 1024) throw Error('文稿超过 2 MiB');
  const file = safe(
    dir,
    type === 'article' ? '文章/公众号正文.md' : '口播脚本.md',
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), '.draft-' + randomUUID());
  try {
    fs.writeFileSync(tmp, raw, {
      flag: 'wx',
      mode: fs.statSync(file, { throwIfNoEntry: false })?.mode ?? 0o600,
    });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return readDoc(ws, key, type);
}
function docImage(ws, key, type, reference) {
  const dir = dirFor(ws, key, type);
  if (typeof reference !== 'string') return null;
  const name = decodeURIComponent(reference.split(/[?#]/, 1)[0]);
  if (
    !name ||
    /^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(name) ||
    name.includes('\\') ||
    name.includes('\0')
  )
    return null;
  const rel = path.join(type === 'article' ? '文章' : '', name);
  return image(dir, rel);
}
module.exports = { readDoc, saveDoc, docImage };
