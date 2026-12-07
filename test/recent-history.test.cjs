'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const now = Date.UTC(2026, 6, 1, 12),
  day = 86400000;
const post = (id, age) => ({
  id: String(id),
  publishedAt: age == null ? null : new Date(now - age * day).toISOString(),
});
const page = (posts, more = true) => ({
  platform: 'douyin',
  accountId: '123',
  posts,
  more,
});
test('60-day boundary, dedupe across pages, unknown dates, old pinned post cannot stop recent rows', async () => {
  const { readRecent } = await import('../extensions/chrome/recent-history.mjs');
  let calls = 0;
  const r = await readRecent(
    page([post(1, 80), post(2, 3)]),
    async (n) => {
      calls++;
      return n === 2
        ? page([post(2, 3), post(3, 60), post(4, null)])
        : page([post(5, 61)]);
    },
    now,
  );
  assert.equal(calls, 2);
  assert.deepEqual(
    r.posts.map((p) => p.id),
    ['2', '3'],
  );
  assert.equal(r.coverage.unknown, 1);
  assert.equal(r.coverage.reason, 'cutoff');
  await assert.rejects(
    readRecent(
      page([post(2, 3)]),
      async () => ({ ...page([]), accountId: '456' }),
      now,
    ),
    /切换/,
  );
  const repeated = await readRecent(
    page([post(2, 3)]),
    async () => page([post(2, 3)]),
    now,
  );
  assert.equal(repeated.coverage.reason, 'stalled');
  const falseEnd = await readRecent(
    page([post(2, 3)]),
    async () => ({ ...page([post(2, 3)]), more: false }),
    now,
  );
  assert.equal(falseEnd.coverage.reason, 'stalled');
});
test('Douyin max_cursor and published aweme create_time → >20 recent posts in SQLite, metadata and followers not multiplied by pages', async (t) => {
  const { readRecent } = await import('../extensions/chrome/recent-history.mjs'),
    { readCreator } = await import('../extensions/chrome/creator-read.mjs');
  const pages = [];
  const read = (n, previous) =>
    readCreator(
      'douyin',
      async (route) => {
        if (route.includes('/user/info'))
          return { user_info: { uid: '123', follower_count: 9 } };
        const params = new URL(route, 'https://creator.douyin.com')
          .searchParams;
        assert.equal(params.get('count'), '20');
        const cursor = params.get('max_cursor');
        pages.push(cursor);
        const pn = cursor === '0' ? 1 : 2;
        return {
          has_more: pn === 1 ? 1 : 0,
          max_cursor: pn === 1 ? 1793681916000 : 0,
          aweme_list: Array.from({ length: pn === 1 ? 20 : 4 }, (_, i) => ({
            aweme_id: String(100 * pn + i),
            desc: 'recent post',
            status_value: 102,
            public_time: 0,
            create_time: Math.floor(Date.now() / 1000) - 86400,
          })),
        };
      },
      n,
      previous?.nextCursor ?? '0',
    );
  const r = await readRecent(await read(1), read);
  assert.deepEqual(pages, ['0', '1793681916000']);
  assert.equal(r.posts.length, 24);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-history-')),
    ws = require('../src/workspace.cjs').init(root);
  t.after(() => {
    ws.db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const info = await require('../src/bili-sync.cjs').persistPlatform(
    ws,
    'douyin',
    r,
    () => true,
  );
  assert.equal(info.count, 24);
  assert.match(info.historyNote, /2 页/);
  assert.equal(
    ws.db.prepare('SELECT count(*) n FROM follower_snapshots').get().n,
    1,
  );
});
