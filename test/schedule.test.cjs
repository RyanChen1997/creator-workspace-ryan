'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { SyncQueue, scheduleStore } = require('../src/schedule.cjs');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
function fixture(t, collect) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-sync-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = { now: 10000000, online: true, seen: [] };
  const store = scheduleStore(dir);
  f.make = () =>
    new SyncQueue({
      store,
      connected: () => f.online,
      now: () => f.now,
      collect: async (target, id, batch) => {
        f.seen.push(id);
        return collect?.(id, batch);
      },
    });
  f.q = f.make();
  f.q.select({ root: 'one' });
  return f;
}
test('batch skips disabled and recent successes; prior failures retry and clear, persisted per workspace', async (t) => {
  let fail = true;
  const f = fixture(t, (id) => {
    if (fail && id === 'xiaohongshu') throw Error('请登录');
    return { count: 1 };
  });
  const q = f.q;
  q.configure('x', false);
  assert.deepEqual(await q.run(), { success: 5, failed: 1, skipped: 1 });
  assert.deepEqual(f.seen, [
    'bilibili',
    'xiaohongshu',
    'douyin',
    'weixin_channels',
    'weixin_mp',
    'youtube',
  ]);
  assert.equal(q.status().rows.xiaohongshu.error, '请登录');
  const restart = f.make();
  restart.select({ root: 'one' });
  fail = false;
  assert.deepEqual(await restart.run(), { success: 1, failed: 0, skipped: 6 });
  assert.equal(restart.status().rows.xiaohongshu.error, null);
  await restart.run('x');
  assert.equal(f.seen.at(-1), 'x');
  restart.select({ root: 'two' });
  assert.equal(restart.status().rows.x.lastSuccess, 0);
});
test('partial capture stays visible after restart and is retried despite fresh followers', async (t) => {
  let partial = true;
  const f = fixture(t, (id) => ({
    partialWarning: id === 'douyin' && partial ? '6 条稿件日期无法确认' : null,
  }));
  const a = await f.q.run();
  assert.equal(a.partial, 1);
  assert.equal(a.success, 6);
  const q = f.make();
  q.select({ root: 'one' });
  assert.ok(q.status().rows.douyin.partialWarning);
  partial = false;
  assert.deepEqual(await q.run(), { success: 1, failed: 0, skipped: 6 });
  assert.equal(q.status().rows.douyin.partialWarning, null);
});
test('legacy enabled plan preserves B-only scope; 30-minute expiry and most recent error only', async (t) => {
  let message = '第一次失败';
  const f = fixture(t, () => {
    if (message) throw Error(message);
  });
  f.q.store.save('legacy', { enabled: true, time: '09:00' });
  f.q.select({ root: 'legacy' });
  assert.equal(f.q.status().interval, 24);
  assert.deepEqual(
    Object.keys(f.q.status().rows).filter(
      (id) => f.q.status().rows[id].enabled,
    ),
    ['bilibili'],
  );
  await f.q.run();
  message = '第二次失败';
  await f.q.run();
  assert.equal(f.q.status().rows.bilibili.error, message);
  message = null;
  await f.q.run();
  assert.equal(f.q.status().rows.bilibili.error, null);
  f.now += 30 * 60000 - 1;
  assert.equal((await f.q.run()).success, 0);
  f.now++;
  assert.equal((await f.q.run()).success, 1);
});
test('interval off/1/6/12/24; missed slots run one batch after reconnect, no replay on restart', async (t) => {
  const f = fixture(t);
  for (const n of [1, 6, 12, 24, 0, 1]) f.q.configure('interval', n);
  assert.throws(() => f.q.configure('interval', 48));
  await f.q.tick();
  assert.equal(f.seen.length, 0);
  f.now += 5 * 3600000;
  f.online = false;
  await f.q.tick();
  assert.ok(f.q.status().waiting);
  f.online = true;
  await Promise.all([f.q.tick(), f.q.tick()]);
  assert.equal(f.seen.length, 7);
  const q = f.make();
  q.select({ root: 'one' });
  await q.tick();
  assert.equal(f.seen.length, 7);
  q.configure('interval', 0);
  f.now += 86400000;
  await q.tick();
  assert.equal(f.seen.length, 7);
});
test('no overlap; disabled queued item is skipped; switching workspace does not checkpoint stale results', async (t) => {
  let release;
  const f = fixture(t, (id) =>
    id === 'bilibili' ? new Promise((r) => (release = r)) : null,
  );
  const q = f.q,
    job = q.run();
  await assert.rejects(q.run('x'), /正在运行/);
  q.configure('x', false);
  release();
  await job;
  assert.ok(!f.seen.includes('x'));
  const single = q.run('bilibili');
  q.select({ root: 'two' });
  release();
  await assert.rejects(single, /切换/);
  assert.equal(q.status().rows.bilibili.lastSuccess, 0);
});
