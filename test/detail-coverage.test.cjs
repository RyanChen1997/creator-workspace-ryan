'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const make = (platform, accountId) => ({
  platform,
  accountId,
  posts: Array.from({ length: 9 }, (_, i) => ({
    id: String(i + 1),
    metrics: {},
  })),
});
test('detail budget rotates across repeated syncs and isolates each account; stop is not a zero metric', async () => {
  const { detailPass } = await import('../extensions/chrome/detail-pass.mjs');
  const memory = {},
    storage = {
      get: async () => memory,
      set: async (o) => Object.assign(memory, o),
    };
  let t = 0;
  const visited = [];
  async function run(owner) {
    const d = make('douyin', owner);
    await detailPass(
      d,
      async (p) => {
        visited.push(p.id);
        t++;
        return { metrics: { 完播率: '0%' } };
      },
      { now: () => t, budget: 4, storage },
    );
    assert.equal(d.detailPass.reason, 'budget');
    return d;
  }
  await run('11');
  await run('11');
  await run('12');
  assert.deepEqual(visited, [
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
    '8',
    '1',
    '2',
    '3',
    '4',
  ]);
  const d = make('x', 'self');
  await detailPass(d, async () => ({ stop: 'limited' }), { storage });
  assert.equal(d.detailPass.attempted, 1);
  assert.equal(d.posts[0].detailMetrics, undefined);
  await assert.rejects(
    detailPass(d, async () => ({ changed: true }), { storage }),
    /切换/,
  );
});
test('same-run detail continuation crosses multiple minute checkpoints without rereading posts or skipping real failures', async () => {
  const { detailPass } = await import('../extensions/chrome/detail-pass.mjs');
  for (const [platform, count, perPost] of [
    ['douyin', 23, 6500],
    ['xiaohongshu', 22, 3200],
  ]) {
    const makeRun = () => ({
      platform,
      accountId: '123',
      posts: Array.from({ length: count }, (_, i) => ({
        id: String(i + 1),
        metrics: {},
      })),
    });
    const d = makeRun(),
      seen = [],
      progress = [],
      saved = [];
    let clock = 0;
    const options = {
      now: () => clock,
      storage: { get: async () => ({}), set: async (v) => saved.push(v) },
      onProgress: (n, total) => {
        assert.equal(total, count);
        progress.push(n);
      },
    };
    await detailPass(
      d,
      async (p) => {
        seen.push(p.id);
        clock += perPost;
        return { metrics: { 完播率: '0%' } };
      },
      options,
    );
    assert.equal(new Set(seen).size, count);
    assert.equal(progress.length, count);
    assert.ok(saved.length >= 2);
    assert.equal(d.detailPass.reason, 'done');
    assert.equal(d.detailPass.attempted, count);
    const limited = makeRun();
    await detailPass(
      limited,
      async (p) => {
        clock += perPost;
        return p.id === '3' ? { stop: 'limited', code: 429 } : {};
      },
      options,
    );
    assert.equal(limited.detailPass.attempted, 3);
    assert.equal(limited.detailPass.code, 429);
    assert.equal(limited.detailPass.reason, 'limited');
  }
});
test('MP and X dispatch detail readers for every eligible ID, not only the first three', async (t) => {
  const { enrichMp } = await import('../extensions/chrome/mp-detail.mjs'),
    { enrichXAnalytics } = await import('../extensions/chrome/x-analytics.mjs');
  const urls = new Map(),
    ids = [];
  let tab = 0;
  globalThis.chrome = {
    tabs: {
      create: async ({ url }) => {
        urls.set(++tab, url);
        return { id: tab };
      },
      get: async (id) => ({
        status: 'complete',
        active: false,
        url: urls.get(id),
      }),
      remove: async (id) => urls.delete(id),
    },
    scripting: {
      executeScript: async ({ args }) => {
        ids.push(args[1]);
        return [{ result: { metrics: { 曝光: 1 } } }];
      },
    },
  };
  t.after(() => {
    delete globalThis.chrome;
  });
  const mp = make('weixin_mp', 'gh_test');
  mp.posts.forEach((p, i) => (p.id = `gh_test:55:${i + 1}`));
  await enrichMp(mp, 1);
  assert.deepEqual(
    ids.splice(0),
    mp.posts.map((p) => p.id),
  );
  const x = make('x', 'owner');
  x.posts = x.posts.slice(0, 5);
  x.posts.forEach((p) => (p.analyticsAvailable = true));
  await enrichXAnalytics(x);
  assert.deepEqual(
    ids,
    x.posts.map((p) => p.id),
  );
  assert.equal(urls.size, 0);
});
test('Bilibili enriches BV IDs past page one; progress by cid is single-part only, not completion rate', async () => {
  const { collectRecentBili } =
    await import('../extensions/chrome/bilibili.mjs');
  const nums = Array.from(
    { length: 22 },
    (_, i) => 'BV' + String(i + 1).padStart(10, '0'),
  );
  const result = await collectRecentBili(async (raw) => {
    const u = new URL(raw),
      id = u.searchParams.get('bvid');
    let data;
    if (u.pathname.endsWith('/nav/stat')) data = { follower: 1 };
    else if (u.pathname.endsWith('/nav')) data = { isLogin: true, mid: 12 };
    else if (u.pathname.includes('/archives/')) {
      const page = Number(u.searchParams.get('pn'));
      data = {
        page: { count: 22 },
        arc_audits: nums.slice((page - 1) * 20, page * 20).map((bvid) => ({
          Archive: {
            bvid,
            title: 'video',
            mid: 12,
            state: 0,
            pubdate: Math.floor(Date.now() / 1000) - 3600,
          },
          stat: { view: 17 },
        })),
      };
    } else if (u.pathname.endsWith('/grey'))
      data = {
        grey: 1,
        archive_match: true,
        play_analysis_offline_data_ready: id !== nums[1],
        play_analysis_daily_data_ready: true,
      };
    else if (u.pathname.endsWith('/play_analyze'))
      data = { guest_interact: { crash_rate: 200, interact_rate: 100 } };
    else if (u.pathname.endsWith('/v3/archive/view'))
      data = {
        mid: 12,
        bvid: id,
        videos:
          id === nums[0]
            ? [{ cid: 5 }, { cid: 6 }]
            : [{ cid: id === nums[1] ? 98 : 99 }],
      };
    else {
      assert.ok(['98', '99'].includes(u.searchParams.get('cid')));
      data =
        u.searchParams.get('cid') === '98'
          ? { quit_info: null, duration_info: { avg_play_time: '-' } }
          : {
              quit_info: {
                duration: 40,
                full_play_ratio: 2450,
                avg_play_progress: 9.8,
              },
            };
    }
    return { code: 0, data };
  });
  assert.equal(result.detailPass.attempted, 22);
  assert.equal(result.posts[0].metrics['平均播放进度'], undefined);
  assert.equal(result.posts[1].missingDetailReason, 'analysis_not_ready');
  assert.equal(result.posts[1].detailMetrics, undefined);
  assert.equal(result.posts[21].detailMetrics['平均播放进度占比'], '24.5%');
  assert.equal(result.posts[21].metrics['完播率'], undefined);
});
test('explicit Bilibili not-ready counts as a resolved query, never as fresh metrics or a waiver for other failures', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-not-ready-')),
    ws = require('../src/workspace.cjs').init(root);
  t.after(() => {
    ws.db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const post = {
    id: 'BV18A1SzWEew',
    title: 'video',
    metrics: { 播放: 1 },
    missingDetailReason: 'analysis_not_ready',
  };
  const data = {
    platform: 'bilibili',
    accountId: '123',
    followers: 0,
    posts: [post],
    detailPass: { reason: 'done', attempted: 1 },
    coverage: { days: 60, reason: 'end', pages: 1, unknown: 0 },
  };
  const save = () =>
    require('../src/bili-sync.cjs').persistPlatform(
      ws,
      'bilibili',
      data,
      () => true,
    );
  const ok = await save();
  assert.equal(ok.partialWarning, '');
  assert.equal(ok.diagnostics, undefined);
  assert.equal(ok.detailCount, 0);
  assert.match(ok.historyNote, /尚未就绪 1 条/);
  data.detailPass.attempted = 0;
  assert.match((await save()).partialWarning, /覆盖结果/);
  data.detailPass.attempted = 1;
  data.coverage.reason = 'source';
  assert.match((await save()).partialWarning, /列表/);
  data.coverage.reason = 'end';
  data.posts.push({
    ...post,
    id: 'BV1234567890',
    missingDetailReason: undefined,
  });
  data.detailPass.attempted = 2;
  const mixed = await save();
  assert.match(mixed.partialWarning, /1 条单篇详情未确认/);
  assert.deepEqual(mixed.diagnostics.missingDetailIds, ['BV1234567890']);
});
test('SQLite retains validated last detail with independent timestamp when later list-only sync succeeds', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-quality-')),
    ws = require('../src/workspace.cjs').init(root);
  t.after(() => {
    ws.db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const { persistPlatform } = require('../src/bili-sync.cjs'),
    { record, platformPosts } = require('../src/store.cjs');
  const p = {
    id: '1234',
    title: 'one',
    metrics: { 播放: 4, 完播率: '9%', 平均播放时长: '5秒', 无效: 999 },
    detailMetrics: { 完播率: '9%', 平均播放时长: '5秒', 无效: 999 },
  };
  const data = {
    platform: 'douyin',
    accountId: '9',
    posts: [p],
    detailPass: { attempted: 1, reason: 'done' },
    coverage: { days: 60, pages: 1, reason: 'end', unknown: 0 },
  };
  const save = () => persistPlatform(ws, 'douyin', data, () => true);
  assert.equal((await save()).detailCount, 1);
  const old = record(ws.db, 'douyin', '1234').detailAt;
  await new Promise((r) => setTimeout(r, 8));
  p.metrics = { 播放: 8 };
  delete p.detailMetrics;
  const fresh = await save();
  assert.equal(fresh.detailCount, 0);
  assert.match(fresh.historyNote, /详情 0\/1/);
  const post = platformPosts(ws.db, 'douyin').posts[0];
  assert.equal(post.detailAt, old);
  assert.notEqual(post.at, old);
  assert.deepEqual(post.metrics, {
    播放: 8,
    完播率: '9%',
    平均播放时长: '5秒',
  });
});
