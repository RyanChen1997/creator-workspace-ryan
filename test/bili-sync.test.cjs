'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const crypto = require('node:crypto'),
  { WebSocket } = require('ws'),
  { once } = require('node:events');
const W = require('../src/workspace.cjs'),
  { persist, coverUrl } = require('../src/bili-sync.cjs'),
  { startBridge } = require('../src/chrome-bridge.cjs');
const bv = 'BV1234567890';
const responses = (u) => ({
  code: 0,
  data: u.includes('/archives/')
    ? {
        arc_audits: [
          {
            Archive: {
              bvid: bv,
              mid: 123,
              state: 0,
              title: '线上标题',
              desc: '简介',
              cover: '/bfs/archive/test.jpg',
            },
            stat: { like: 0, favorite: 3 },
          },
          {
            Archive: {
              bvid: 'BV0987654321',
              mid: 123,
              state: -4,
              title: '审核中',
            },
          },
        ],
      }
    : u.includes('/archive_diagnose/grey?')
      ? {
          grey: 1,
          archive_match: true,
          play_analysis_offline_data_ready: true,
          play_analysis_daily_data_ready: true,
        }
      : u.includes('/archive_diagnose/play_analyze?')
        ? {
            guest_interact: {
              crash_rate: 5760,
              interact_rate: 452,
              tm_new: 0,
              tm_star: 29,
              tm_rate: 0,
            },
          }
        : u.endsWith('/stat')
          ? { follower: 96 }
          : { isLogin: true, mid: 123 },
});
test('Chrome adapter → authenticated local request → actual SQLite, including unmatched records', async (t) => {
  const { collect } = await import('../extensions/chrome/bilibili.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-bridge-'));
  const ws = W.init(dir);
  t.after(() => {
    ws.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const secret = crypto.randomBytes(24).toString('hex'),
    nonce = crypto.randomUUID(),
    mac = (s) => crypto.createHmac('sha256', secret).update(s).digest('hex');
  const changes = [];
  let disconnected;
  const closed = new Promise((resolve) => {
    disconnected = resolve;
  });
  const bridge = await startBridge(secret, 0, (connected) => {
    changes.push(connected);
    if (!connected) disconnected();
  });
  t.after(() => bridge.close());
  assert.throws(() => bridge.request(), /未连接/);
  const s = new WebSocket(`ws://127.0.0.1:${bridge.port}/bilibili`, {
    origin: 'chrome-extension://' + 'a'.repeat(32),
  });
  const msg = async () => JSON.parse((await once(s, 'message'))[0]);
  await once(s, 'open');
  s.send(JSON.stringify({ type: 'hello', nonce }));
  const challenge = await msg();
  assert.equal(challenge.proof, mac('server:' + nonce + ':' + challenge.nonce));
  s.send(
    JSON.stringify({
      type: 'auth',
      proof: mac('client:' + nonce + ':' + challenge.nonce),
    }),
  );
  assert.equal((await msg()).type, 'paired');
  assert.throws(() => bridge.request('douyin'), /重新加载/); // Legacy peers advertise only Bilibili.
  const task = bridge.request(),
    job = await msg();
  assert.throws(() => bridge.request(), /正在同步/);
  s.send(
    JSON.stringify({
      id: job.id,
      type: 'result',
      data: await collect(responses),
    }),
  );
  const info = await persist(
    ws,
    await task,
    () => true,
    async () => null,
  );
  assert.equal(info.count, 1);
  assert.equal(info.missing, 1);
  assert.equal(W.scan(ws).overview.followers, 96);
  assert.equal(W.scan(ws).works.length, 0);
  assert.equal(info.qualityCount, 1);
  assert.deepEqual(
    JSON.parse(
      ws.db.prepare('SELECT metrics_json FROM post_snapshots').get()
        .metrics_json,
    ),
    {
      点赞: 0,
      收藏: 3,
      互动率: '4.52%',
      '3秒跳出率': '57.6%',
      封标点击评分: '2.9星',
    },
  );
  assert.deepEqual(changes, [true]);
  s.close();
  await closed;
  assert.deepEqual(changes, [true, false]);
});
test('published date zero on archives/sp: join compare by BV, then resolve owner-checked view; never use ctime', async () => {
  const { collect } = await import('../extensions/chrome/bilibili.mjs');
  const ts = Math.floor(Date.now() / 1000) - 600,
    second = 'BV2222222222';
  let views = 0;
  const get = (u) => {
    if (u.includes('/archives/'))
      return {
        code: 0,
        data: {
          arc_audits: [bv, second].map((bvid) => ({
            Archive: {
              bvid,
              title: '已发表',
              mid: 123,
              state: 0,
              pubdate: 0,
              ptime: 0,
              ctime: ts - 9000,
            },
          })),
        },
      };
    if (u.includes('/compare?'))
      return {
        code: 0,
        data: {
          list: [
            { bvid: 'BV9999999999', pubtime: ts - 900 },
            { bvid: bv, pubtime: ts },
          ],
        },
      };
    if (u.includes('/v3/archive/view?')) {
      views++;
      assert.ok(u.endsWith(second));
      return {
        code: 0,
        data: { bvid: second, mid: 123, pubtime: String(ts - 1) },
      };
    }
    return responses(u);
  };
  const p = await collect(get, 1, Date.now() - 60 * 864e5, {
    views: new Map(),
    deadline: Date.now() + 60000,
  });
  assert.equal(views, 1);
  assert.deepEqual(
    p.posts.map((v) => Date.parse(v.publishedAt)),
    [ts * 1000, (ts - 1) * 1000],
  );
});
test('login, missing fields and mid change fail closed; cover URL restricted to expected CDN', async () => {
  const { collect } = await import('../extensions/chrome/bilibili.mjs');
  await assert.rejects(() => collect(() => ({ code: -101 })), /登录/);
  await assert.rejects(
    () =>
      collect((u) =>
        u.endsWith('/stat') ? { code: 0, data: {} } : responses(u),
      ),
    /准确粉丝/,
  );
  let n = 0;
  await assert.rejects(
    () =>
      collect((u) =>
        u.endsWith('/nav') && n++
          ? { code: 0, data: { isLogin: true, mid: 456 } }
          : responses(u),
      ),
    /切换/,
  );
  assert.equal(
    coverUrl('/bfs/archive/test.jpg'),
    'https://i0.hdslb.com/bfs/archive/test.jpg',
  );
  assert.equal(coverUrl('https://example.org/image.jpg'), null);
  assert.equal(coverUrl('http://127.0.0.1/x'), null);
});
