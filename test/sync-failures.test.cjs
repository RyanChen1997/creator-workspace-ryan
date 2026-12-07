'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { init } = require('../src/workspace.cjs');
const { SyncQueue, scheduleStore } = require('../src/schedule.cjs');
const { persistPlatform } = require('../src/bili-sync.cjs');

test('complete, first-page-only, interrupted detail, hard failure and recovery share one truthful status/log', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-failure-')),
    ws = init(fs.mkdtempSync(path.join(base, 'work')));
  t.after(() => {
    ws.db.close();
    fs.rmSync(base, { recursive: true, force: true });
  });
  let now = Date.now(),
    hard = false;
  const data = {
    platform: 'douyin',
    accountId: '123',
    followers: 0,
    posts: [],
    coverage: {
      days: 60,
      pages: 1,
      reason: 'end',
      unknown: 0,
      lastNonemptyPage: 0,
    },
    detailPass: { reason: 'done', attempted: 0 },
  };
  const store = scheduleStore(base),
    q = new SyncQueue({
      store,
      now: () => now,
      connected: () => true,
      collect: async () => {
        if (hard)
          throw Error(
            'HTTP 401 https://example.test/?token=private Cookie: secret',
          );
        return persistPlatform(ws, 'douyin', data, () => true);
      },
    });
  q.select(ws);
  for (const id of Object.keys(q.plan.rows))
    if (id !== 'douyin') q.configure(id, false);
  const folder = store.failures.folder(ws.root),
    logs = () =>
      fs
        .readFileSync(path.join(folder, 'failures.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map(JSON.parse);
  await q.run('douyin');
  const good = q.status().rows.douyin.lastSuccess;
  assert.equal(fs.existsSync(folder), false);
  const sql = () =>
    ws.db.prepare('SELECT succeeded_at,error FROM sync_state').get();
  const oldSql = sql().succeeded_at;
  now += 3600000;
  data.posts = [{ id: '321', title: 'first', metrics: { 播放: 0 } }];
  Object.assign(data.coverage, {
    reason: 'source',
    pages: 2,
    lastNonemptyPage: 1,
  });
  assert.deepEqual(await q.run(), {
    success: 0,
    failed: 1,
    skipped: 6,
    partial: 1,
  });
  assert.equal(q.status().rows.douyin.lastSuccess, good);
  assert.equal(sql().succeeded_at, oldSql);
  assert.match(sql().error, /详情/);
  assert.equal(logs()[0].coverage.lastNonemptyPage, 1);
  assert.equal(logs()[0].coverage.listStop, 'source');
  assert.deepEqual(logs()[0].coverage.missingDetailIds, ['321']);
  Object.assign(data.coverage, { reason: 'end', pages: 1 });
  Object.assign(data.detailPass, {
    reason: 'limited',
    attempted: 1,
    stoppedAt: '321',
    code: 429,
  });
  data.posts[0].metrics = data.posts[0].detailMetrics = { 完播率: '0%' };
  assert.equal((await q.run(null, true)).failed, 1);
  assert.equal(logs()[1].coverage.detailRead, 1);
  assert.equal(logs()[1].trigger, 'scheduled');
  assert.equal(logs()[1].coverage.platformErrorCode, 429);
  hard = true;
  await assert.rejects(q.run('douyin'), /401/);
  assert.equal(logs()[2].trigger, 'single');
  assert.doesNotMatch(JSON.stringify(logs()), /private|Cookie|secret/);
  hard = false;
  data.detailPass = { reason: 'done', attempted: 1 };
  await q.run();
  assert.equal(logs().length, 3);
  assert.equal(q.status().rows.douyin.error, null);
  assert.equal(q.status().rows.douyin.partialWarning, null);
  assert.equal(sql().error, null);
  assert.notEqual(store.failures.folder(path.join(base, 'other')), folder);
});
