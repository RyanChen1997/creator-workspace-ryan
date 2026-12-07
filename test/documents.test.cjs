'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const W = require('../src/workspace.cjs'),
  D = require('../src/documents.cjs');
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-document-'));
  const ws = W.init(root);
  W.create(ws, 'A', '2026-06-01');
  t.after(() => {
    ws.db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { ws, dir: path.join(root, '作品', 'A') };
}
test('article preserves existing Chinese front matter and metadata, does not rename work', (t) => {
  const { ws, dir } = setup(t);
  const file = path.join(dir, '文章', '公众号正文.md'),
    raw = '---\n标题: 旧标题\ntags: [笔记]\n---\n内容\n';
  fs.writeFileSync(file, raw);
  assert.deepEqual(D.readDoc(ws, 'A', 'article'), {
    raw,
    title: '旧标题',
    body: '内容\n',
  });
  const saved = D.saveDoc(ws, 'A', 'article', raw, '新标题', '新正文\n');
  assert.equal(saved.title, '新标题');
  assert.equal(saved.body, '新正文\n');
  assert.match(saved.raw, /tags: \[ 笔记 \]/);
  assert.equal(W.scan(ws).works[0].title, 'A');
  assert.throws(
    () => D.saveDoc(ws, 'A', 'article', raw, '冲突', '改写'),
    /外部修改/,
  );
});
test('existing H1 title stays H1; script does not split headings into a title', (t) => {
  const { ws, dir } = setup(t);
  const raw = '# 旧标题\n\n## 小节\n';
  fs.writeFileSync(path.join(dir, '文章', '公众号正文.md'), raw);
  assert.equal(D.readDoc(ws, 'A', 'article').body, '## 小节\n');
  assert.equal(
    D.saveDoc(ws, 'A', 'article', raw, '新标题', '正文').raw,
    '# 新标题\n\n正文',
  );
  assert.deepEqual(D.saveDoc(ws, 'A', 'script', '', '', raw), {
    raw,
    title: '',
    body: raw,
  });
});
test('document images resolve relative to the document but remain inside the work', (t) => {
  const { ws, dir } = setup(t);
  fs.writeFileSync(path.join(dir, '封面', 'a b.png'), Buffer.from([1, 2]));
  assert.match(
    D.docImage(ws, 'A', 'article', '../封面/a%20b.png'),
    /^data:image\/png;base64,/,
  );
  assert.throws(() => D.docImage(ws, 'A', 'article', '../../else.png'), /超出/);
  assert.equal(D.docImage(ws, 'A', 'script', 'file:///etc/passwd'), null);
});
