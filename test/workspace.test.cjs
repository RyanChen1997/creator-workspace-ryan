'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { DatabaseSync } = require('node:sqlite'),
  YAML = require('yaml');
const W = require('../src/workspace.cjs'),
  { overview, record, platforms } = require('../src/store.cjs'),
  { saveCapture } = require('../src/collection.cjs');
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'creator-workspace-'));
  const ws = W.init(dir),
    writer = new DatabaseSync(path.join(dir, '.workbench/platform.sqlite'));
  t.after(() => {
    writer.close();
    ws.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { ws, dir, writer };
}
function capture(db, day, extra = {}) {
  saveCapture(db, {
    platform: 'bilibili',
    accountId: 'account-a',
    at: day + 'T12:00:00Z',
    day,
    ...extra,
  });
}
function put(root, name, m) {
  fs.writeFileSync(
    path.join(root, '作品', name, '作品.yaml'),
    YAML.stringify(m),
  );
}
test('init creates guide and SQLite; reopening preserves files; nonempty init refuses', (t) => {
  const { ws, dir } = setup(t);
  assert.equal(W.scan(ws).works.length, 0);
  assert.equal(overview(ws.db).followers, null);
  assert.throws(() => W.init(dir), /空文件夹/);
  assert.match(
    fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'),
    /follower_snapshots/,
  );
  const again = W.open(dir);
  again.db.close();
});
test('topic date is explicit; new works and malformed individual folders do not affect the rest', (t) => {
  const { ws, dir } = setup(t);
  W.create(ws, '一期', '2026-06-01');
  assert.throws(() => W.create(ws, '一期', '2026-06-01'), /同名/);
  assert.throws(() => W.create(ws, '三期', '2026-02-30'), /日期/);
  assert.throws(() => W.create(ws, '../覆盖', '2026-06-01'));
  fs.mkdirSync(path.join(dir, '作品', '缺清单'));
  const s = W.scan(ws);
  assert.equal(s.works[0].date, '2026-06-01');
  assert.equal(s.works[0].status, '待确认');
  assert.equal(s.warnings.length, 1);
});
test('net change uses the exact baseline and does not fake partial sums or missing days', (t) => {
  const { ws, writer } = setup(t);
  capture(writer, '2026-06-01', { followers: 200 });
  capture(writer, '2026-06-08', { followers: 280 });
  let o = overview(ws.db);
  assert.equal(o.changes[7], 80);
  assert.equal(o.changes[15], null);
  assert.equal(o.trend.at(-2).value, null);
  capture(writer, '2026-06-08', { accountId: 'b', followers: 0 });
  o = overview(ws.db);
  assert.equal(o.followers, 280);
  assert.equal(o.changes[7], null);
  assert.equal(o.platforms[1].followers, null);
});
test('unmatched submissions persist; YAML alone establishes or removes a link; genuine zeros survive', (t) => {
  const { ws, dir, writer } = setup(t);
  const post = {
    id: 'BV100',
    title: '线上标题',
    metrics: { 播放: 100, 点赞: 0 },
  };
  capture(writer, '2026-06-01', { posts: [post] });
  assert.equal(W.scan(ws).works.length, 0);
  W.create(ws, '剪辑', '2026-05-20');
  const m = { 名称: '剪辑', 平台投稿: [{ 平台: 'bilibili', 投稿ID: 'BV100' }] };
  put(dir, '剪辑', m);
  const w = W.scan(ws).works[0];
  assert.equal(w.date, null);
  assert.equal(w.status, '已发布');
  assert.deepEqual(w.channels[0].posts[0].metrics, { 播放: 100, 点赞: 0 });
  put(dir, '剪辑', { 名称: '剪辑', 确认未发布: platforms.map((p) => p.id) });
  assert.equal(W.scan(ws).works[0].status, '未发布');
  assert.equal(record(ws.db, 'bilibili', 'BV100').title, '线上标题');
});
test('duplicate claims are reported, not silently linked', (t) => {
  const { ws, dir, writer } = setup(t);
  capture(writer, '2026-06-01', { posts: [{ id: 'bv', title: '一期' }] });
  for (const key of ['甲', '乙']) {
    W.create(ws, key, '2026-06-01');
    put(dir, key, {
      名称: key,
      平台投稿: [{ 平台: 'bilibili', 投稿ID: 'bv' }],
    });
  }
  const s = W.scan(ws);
  assert.ok(s.warnings.length);
  assert.ok(s.works.every((w) => w.status === '待确认'));
});
test('backfill uses platform copy, preserves YAML and remains linked after an online rename', (t) => {
  const { ws, dir, writer } = setup(t);
  const name = W.create(ws, '本地简称', '2026-06-01');
  const folder = path.join(dir, '作品', name);
  const file = path.join(folder, '作品.yaml');
  fs.writeFileSync(file, '名称: 本地简称\n# 保留备注\n其他字段: 42\n');
  fs.writeFileSync(path.join(folder, '平台文案/B站.md'), '---\n标题: 另一个线上标题\n---\n');
  const id = '7713781959025052966';
  capture(writer, '2026-06-02', { posts: [{ id, title: ' 另一个线上标题 ', metrics: { 播放: 8 } }] });
  const scan = () => W.scan(ws, { autoLink: true }).works[0];
  assert.equal(scan().channels[0].posts[0].metrics.播放, 8);
  const updated = fs.readFileSync(file, 'utf8');
  assert.match(updated, /# 保留备注/);
  assert.deepEqual(YAML.parse(updated).平台投稿, [{ 平台: 'bilibili', 投稿ID: id }]);
  assert.equal(YAML.parse(updated).其他字段, 42);
  capture(writer, '2026-06-03', { posts: [{ id, title: '已改名' }] });
  assert.equal(scan().channels[0].posts[0].title, '已改名');
  assert.equal(fs.readFileSync(file, 'utf8'), updated);
});
test('backfill skips ambiguous titles, reserved IDs, explicit channels and unpublished declarations', (t) => {
  const { ws, dir, writer } = setup(t);
  for (const [name, title, extra] of [
    ['甲', '标题一'], ['乙', '标题一'], ['丙', '标题二'],
    ['丁', '标题三', { 确认未发布: ['bilibili'] }],
    ['戊', '标题四', { 平台投稿: [{ 平台: 'bilibili', 投稿ID: '3' }] }],
    ['己', '标题五'], ['庚', '几乎相同'],
  ]) {
    W.create(ws, name, '2026-06-01');
    put(dir, name, { 名称: name, ...extra });
    fs.writeFileSync(path.join(dir, '作品', name, '平台文案/B站.md'), `---\n标题: ${title}\n---`);
  }
  capture(writer, '2026-06-02', { posts: ['标题一', '标题二', '标题二', '标题五', '标题三', '标题四', '几乎相同！'].map((title, i) => ({ id: String(i), title })) });
  const { works } = W.scan(ws, { autoLink: true });
  assert.deepEqual(works.filter(w => w.channels[0].posts.length).map(w => w.key), ['戊']);
  assert.equal(works.find(w => w.key === '丁').channels[0].status, '未发布');
  assert.equal(W.manifest(ws, '戊').refs.length, 1);
});
test('untitled X copy matches similar body text, not a short greeting', (t) => {
  const { ws, dir, writer } = setup(t);
  const line = '这是一个足以区分不同作品的完整首行。'.repeat(3);
  for (const [name, body] of [['长', line], ['短', '大家好']]) {
    W.create(ws, name, '2026-06-01');
    fs.writeFileSync(path.join(dir, '作品', name, '平台文案/X.md'), `${body}\n\n正文`);
    capture(writer, '2026-06-02', { platform: 'x', posts: [{ id: name, title: body.slice(0, 20), description: body + '  \n后续文字' }] });
  }
  const { works } = W.scan(ws, { autoLink: true });
  assert.deepEqual(works.filter(w => w.status === '已发布').map(w => w.key), ['长']);
});
test('X ignores local titles and matches a unique multiline opening across homepage display forms', (t) => {
  const { ws, dir, writer } = setup(t);
  const intro = '最近给我的公众号自动排版 Skill 做了三处更新：';
  const local = `${intro}\n1. 重做官网，功能一目了然 https://westudio.example.com/\n2. 新增模板`;
  const online = `${intro}  \n\n1. 重做官网，功能一目了然 westudio.example.com\n2. 新增模板 #排版`;
  const title = 'WeStudio 公众号排版三项更新';
  for (const [name, body] of [['命中', local], ['仅标题相同', '不同正文']]) {
    W.create(ws, name, '2026-06-01');
    fs.writeFileSync(path.join(dir, '作品', name, '平台文案/X.md'), `---\n标题: ${title}\n---\n${body}`);
  }
  capture(writer, '2026-06-02', { platform: 'x', posts: [
    { id: '1', title: online, description: online },
    { id: '2', title, description: '这是另一条投稿' },
  ] });
  W.scan(ws, { autoLink: true });
  assert.deepEqual(W.manifest(ws, '命中').refs, [{ 平台: 'x', 投稿ID: '1' }]);
  assert.deepEqual(W.manifest(ws, '仅标题相同').refs, []);
});
test('backfill accepts 80% inclusive or body evidence alone, rejects subthreshold and competing rows', (t) => {
  const { ws, dir, writer } = setup(t);
  const body = '本期我们完整演示了如何使用字幕时间轴检查录屏视频的音画同步问题';
  for (const [name, title, text] of [
    ['边界', 'abcdefghijk', ''], ['不足', '0123456789', ''], ['靠正文', '', body],
    ['证据冲突', '这是另一期演示的标题', '记录这次猫咪救助从医院接回照料直至找到领养人的故事'],
  ]) {
    W.create(ws, name, '2026-06-01');
    fs.writeFileSync(path.join(dir, '作品', name, '平台文案/B站.md'), `---\n标题: "${title}"\n---\n${text}`);
  }
  capture(writer, '2026-06-02', { posts: [
    { id: '80', title: 'abcdeXghijk' }, // 8/10 adjacent pairs
    { id: '78', title: '0123X56789' }, // 7/9 adjacent pairs
    { id: 'body', title: '上线后换了标题', description: body.replace('录屏', '成片') },
    { id: 'a', title: '这是另一期演示的标题', description: '这一期只介绍北方冬季花园的灌木如何度过寒潮' },
    { id: 'b', title: '流浪猫', description: '记录这次猫咪救助从医院接回照料直至找到领养人的故事' },
  ] });
  W.scan(ws, { autoLink: true });
  for (const [name, id] of [['边界', '80'], ['靠正文', 'body']])
    assert.deepEqual(W.manifest(ws, name).refs, [{ 平台: 'bilibili', 投稿ID: id }]);
  for (const name of ['不足', '证据冲突']) assert.deepEqual(W.manifest(ws, name).refs, []);
});
test('two agreeing fields outrank single-field candidates on both sides; shared URLs cannot establish a link', (t) => {
  const { ws, dir, writer } = setup(t);
  const intro = '这期演示如何把自己拍摄的夜景照片排成一本旅行画册';
  const url = 'xc.qisimiaoxiang.site';
  for (const [name, title, body] of [
    ['双项', '夜景摄影画册制作', intro], ['弱候选', '', intro],
    ['原理', '公众号排版工作流演示', `公众号排版工具：${url}`],
    ['实操', '拍完视频怎么写配套文章', `公众号自动排版工具：https://${url}/`],
    ['只有推广', '', `公众号排版工具：${url}`],
  ]) {
    W.create(ws, name, '2026-06-01');
    fs.writeFileSync(path.join(dir, '作品', name, '平台文案/B站.md'), `---\n标题: "${title}"\n---\n${body}`);
  }
  capture(writer, '2026-06-02', { posts: [
    { id: 'weak', title: '夜景摄影画册制作' },
    { id: 'both', title: '夜景摄影画册制作', description: intro },
    { id: 'one', title: '公众号排版工作流演示', description: `公众号排版工具：${url}` },
    { id: 'two', title: '拍完视频怎么写配套文章', description: `公众号自动排版工具：${url}` },
  ] });
  W.scan(ws, { autoLink: true });
  for (const [key, id] of [['双项', 'both'], ['原理', 'one'], ['实操', 'two']])
    assert.deepEqual(W.manifest(ws, key).refs, [{ 平台: 'bilibili', 投稿ID: id }]);
  for (const key of ['弱候选', '只有推广']) assert.deepEqual(W.manifest(ws, key).refs, []);
});
test('collection transaction rolls back on invalid metric and repeats are idempotent', (t) => {
  const { ws, writer } = setup(t);
  const posts = [{ id: 'p', title: '测试', metrics: { 播放: 0 } }];
  capture(writer, '2026-06-01', { posts });
  capture(writer, '2026-06-01', { posts });
  assert.equal(
    ws.db.prepare('SELECT count(*) AS n FROM post_snapshots').get().n,
    1,
  );
  assert.throws(() =>
    capture(writer, '2026-06-02', {
      followers: 12,
      posts: [{ id: 'bad', title: '无效', metrics: { 播放: null } }],
    }),
  );
  assert.equal(overview(ws.db).followers, null);
  assert.equal(record(ws.db, 'bilibili', 'bad'), null);
});
test('local Markdown is read separately; symlinks are not followed', (t) => {
  const { ws, dir } = setup(t);
  W.create(ws, '一期', '2026-06-01');
  const work = path.join(dir, '作品', '一期');
  fs.writeFileSync(
    path.join(work, '平台文案', 'B站.md'),
    '---\n标题: 本地标题\n标签: [剪辑]\n---\n本地简介',
  );
  assert.deepEqual(W.assets(ws, '一期', 'copy'), [
    { id: 'bilibili', title: '本地标题', body: '本地简介', tags: ['剪辑'] },
  ]);
  fs.unlinkSync(path.join(work, '口播脚本.md'));
  fs.symlinkSync(path.join(dir, 'AGENTS.md'), path.join(work, '口播脚本.md'));
  assert.throws(() => W.assets(ws, '一期', 'script'), /符号链接/);
});
