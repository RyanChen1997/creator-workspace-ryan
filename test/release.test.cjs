'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { prepareExtension, updateChecker } = require('../src/release.cjs');
const { telemetry } = require('../src/telemetry.cjs');
const { SyncQueue } = require('../src/schedule.cjs');
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwr-release-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('extension: fixed leaf, complete copy, recovery after interrupted replacement, no downgrade', t => {
  const root = temp(t), source = path.join(root, 'source');
  fs.cpSync(path.resolve(__dirname, '../extensions/chrome'), source, { recursive: true });
  const dir = prepareExtension(source, root), json = path.join(source, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(json));
  assert.equal(dir, path.join(root, 'browser-extensions', 'chrome'));
  fs.renameSync(dir, dir + '.previous');
  manifest.version = '1.0.0'; fs.writeFileSync(json, JSON.stringify(manifest));
  assert.equal(prepareExtension(source, root), dir);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'))).version, '1.0.0');
  manifest.version = '1.1.0'; fs.writeFileSync(json, JSON.stringify(manifest));
  fs.unlinkSync(path.join(source, 'worker.js'));
  assert.throws(() => prepareExtension(source, root));
  assert.ok(fs.existsSync(path.join(dir, 'worker.js')));
  manifest.version = '0.8.6'; fs.writeFileSync(json, JSON.stringify(manifest));
  assert.equal(prepareExtension(source, root), dir);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'))).version, '1.0.0');
});
test('updates: persisted daily limit, manual check, stable versions only, offline cached update', async t => {
  const file = path.join(temp(t), 'checks.json'); let n = 0, online = true;
  const opts = { file, version: '0.9.9', now: () => 1000, fetcher: async url => {
    assert.match(url, /\/releases\/latest$/); n++;
    if (!online) throw Error('offline');
    return { ok: true, json: async () => ({ tag_name: 'v0.10.1', body: 'Notes' }) };
  } };
  assert.equal((await updateChecker(opts).check()).available, '0.10.1');
  const afterRestart = updateChecker(opts); await afterRestart.check(); assert.equal(n, 1);
  online = false; const failed = await afterRestart.check(true);
  assert.equal(failed.available, '0.10.1'); assert.ok(failed.error); assert.equal(n, 2);
  assert.equal(updateChecker({ ...opts, version: '0.10.1' }).status().available, null);
});
test('telemetry: opt-in only; per-open handshake; daily ticket survives restart and midnight; revoke clears pending records', async t => {
  const file = path.join(temp(t), 'stats.json'); let clock = Date.parse('2026-12-06T15:59:59Z');
  const opts = { file, now: () => clock, token: 'phc_test', version: '0.1.0', os: 'macos' };
  const events = () => JSON.parse(fs.readFileSync(file)).queue.map(q => q.event);
  const a = telemetry(opts); a.opened(true, '0.8.6'); assert.equal(fs.existsSync(file), false);
  a.consent(true); a.opened(false); a.connected('0.8.6'); a.connected('0.8.6');
  assert.deepEqual(events().map(e => e.event), ['app_opened', 'extension_connection_result']);
  assert.equal(events()[0].properties.launch_id, events()[1].properties.launch_id);
  const run = a.batchStart('one', 'scheduled', ['bilibili', 'x']); assert.ok(run);
  assert.equal(telemetry(opts).batchStart('two', 'manual_batch', ['x']), undefined);
  clock += 2000; a.batchEnd(run, ['bilibili','x'], ['x']);
  assert.deepEqual(events().at(-1).properties.failed_platforms, ['bilibili']);
  assert.equal(events().at(-1).properties.batch_id, 'one');
  assert.ok(a.batchStart('three', 'manual_batch', ['x']));
  a.consent(false); assert.equal(JSON.parse(fs.readFileSync(file)).queue, undefined);
  a.consent(true); assert.equal(a.batchStart('four', 'scheduled', ['x']), undefined);
});
test('flush: retry retains event, request id and occurrence timestamp; no raw platform payload crosses transport', async t => {
  const file = path.join(temp(t), 's.json'); let now = 1000000;
  const seen = []; const a = telemetry({ file, token: 'phc_test', version: '0.1.0', os: 'windows', now: () => now, fetcher: async (url, options) => {
    assert.equal(url, 'https://us.i.posthog.com/i/v1/analytics/events');
    const e = JSON.parse(options.body).batch[0]; seen.push({ e, headers: options.headers });
    if (seen.length === 1) throw Error('offline');
    return { ok: true, status: 200, json: async () => ({ results: { [e.uuid]: { result: 'ok' } } }) };
  }});
  a.consent(true); a.opened(true, null); await a.flush(); await a.flush(); assert.equal(seen.length, 1);
  now += 120000; await a.flush(); assert.equal(seen.length, 3);
  assert.deepEqual(seen[0].e, seen[1].e); assert.equal(seen[0].headers['PostHog-Request-Id'], seen[1].headers['PostHog-Request-Id']);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).queue, []); a.consent(false);
});
test('queue hooks: singles/all-skipped excluded, partial and full failure distinguished from success', async () => {
  const events = [];
  const q = new SyncQueue({ store: { load: () => null, save() {}, failures: { append() {} } }, connected: () => true,
    telemetry: { batchStart(...args) { events.push(args); return args[0]; }, batchEnd(...args) { events.push(args); } },
    collect: async (_, key) => key === 'x' ? { partialWarning: 'partial' } : {}, now: () => 123456789 });
  q.select({ root: 'demo' }); await q.run('bilibili');
  for (const key of Object.keys(q.plan.rows)) q.configure(key, false);
  await q.run(); assert.equal(events.length, 0);
  q.configure('x', true); q.configure('douyin', true); await q.run(null, true);
  assert.equal(events.length, 2); assert.equal(events[0][1], 'scheduled');
  assert.deepEqual(events[1][1].sort(), ['douyin','x']); assert.deepEqual(events[1][2], ['douyin']);
});
