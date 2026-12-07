'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const YAML = require('yaml');

// Multiset Sørensen–Dice on adjacent Unicode characters. Precompute once per
// field, not per pair. Compare whole fields, never an arbitrary common excerpt.
function fingerprint(value, minLength, allowShortExact = false) {
  const raw = value?.trim();
  if (!raw) return null;
  const chars = [...raw.normalize('NFKC').toLowerCase()
    .replace(/(^|\s)https?:\/\/((?:[\w-]+\.)+[a-z]{2,})\/?(?=\s|$)/gi, '$1$2')
    .replace(/[\p{P}\s]+/gu, '')];
  if (!chars.length) return null;
  if (chars.length < minLength) return allowShortExact ? { raw } : null;
  const grams = new Map();
  for (let i = 1; i < chars.length; i++) {
    const g = chars[i - 1] + chars[i];
    grams.set(g, (grams.get(g) || 0) + 1);
  }
  return { raw, grams, count: chars.length - 1 };
}
function matches(a, b) {
  if (!a || !b) return false;
  if (a.raw === b.raw) return true;
  if (!a.grams || !b.grams) return false;
  const sum = a.count + b.count;
  if (5 * Math.min(a.count, b.count) < 2 * sum) return false;
  if (a.grams.size > b.grams.size) [a, b] = [b, a];
  let common = 0;
  for (const [g, count] of a.grams) common += Math.min(count, b.grams.get(g) || 0);
  return 5 * common >= 2 * sum; // 2 * common / sum >= 0.80, inclusive
}
function bodyKey(text) {
  // Shared promotional links are not evidence that two posts are the same.
  const prose = text?.normalize('NFKC').replace(/\b(?:https?:\/\/)?(?:[a-z\d-]{1,63}\.)+[a-z]{2,63}\b(?::\d+)?(?:[/?#][^\s<>，。；！？）】]*)?/gi, ' ');
  return fingerprint(prose, 16);
}
function evidence(title, body, row) {
  let level = 0;
  for (const [local, online] of [[title, row.title], [body, row.body]]) {
    if (!local || !online) continue;
    if (!matches(local, online)) return 0;
    level++;
  }
  return level;
}
// Only a unique best-tier edge at *both* endpoints can establish a link.
function consider(best, key, other, level) {
  const prior = best.get(key);
  if (!prior || level > prior.level) best.set(key, { other, level });
  else if (level === prior.level) prior.other = null;
}
function planLinks(ws, works, platforms, owners, readCopy, warnings) {
  const additions = new Map();
  const posts = ws.db.prepare('SELECT post_id, title, description FROM posts WHERE platform=?');
  for (const p of platforms) {
    const isX = p.id === 'x';
    const titleKey = text => isX ? null : fingerprint(text, 8, true);
    const online = posts.all(p.id).map(row => ({
      id: row.post_id,
      title: titleKey(row.title),
      body: bodyKey(row.description || (isX ? row.title : '')),
    }));
    if (!online.length) continue;
    const bestPost = new Map(), bestWork = new Map();
    for (const w of works) {
      try {
        const copy = readCopy(w, p);
        if (!copy) continue;
        const title = titleKey(copy.title), body = bodyKey(copy.body);
        if (!title && !body) continue;
        for (const row of online) {
          const level = evidence(title, body, row);
          if (!level) continue;
          consider(bestPost, w, row.id, level);
          consider(bestWork, row.id, w, level);
        }
      } catch (err) {
        warnings.push(`${w.key} · ${p.name}文案：${err.message}`);
      }
    }
    // Require uniqueness on both sides before excluding reserved IDs.
    for (const [w, { other: id }] of bestPost) {
      if (!id || bestWork.get(id)?.other !== w) continue;
      if (owners.has(JSON.stringify([p.id, id])) ||
          w.unpublished.includes(p.id) || w.refs.some(r => r.平台 === p.id)) continue;
      if (!additions.has(w)) additions.set(w, []);
      additions.get(w).push({ 平台: p.id, 投稿ID: id });
    }
  }
  return additions;
}
function appendLinks(file, base, refs) {
  const doc = YAML.parseDocument(base);
  if (doc.get('平台投稿') == null) doc.set('平台投稿', doc.createNode([]));
  for (const ref of refs) doc.addIn(['平台投稿'], ref);
  const tmp = path.join(path.dirname(file), '.links-' + randomUUID());
  try {
    fs.writeFileSync(tmp, doc.toString(), { flag: 'wx', mode: fs.statSync(file).mode });
    if (fs.readFileSync(file, 'utf8') !== base) throw Error('清单已更改，请刷新重试');
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
module.exports = { planLinks, appendLinks };
