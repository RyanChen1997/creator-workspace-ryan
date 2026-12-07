'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { buildMetadata } = require('../scripts/release-telemetry.cjs');
const { packagedProjectToken, telemetry } = require('../src/telemetry.cjs');

test('upgrading does not re-enable a prior opt-out or replace an opted-in installation ID', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-usage-upgrade-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const file = path.join(tmp, 'usage.json');
  const opts = { file, token: 'phc_fixture', fetcher: () => assert.fail('opted out') };
  for (const saved of ['{"decided":true}', 'damaged file']) {
    fs.writeFileSync(file, saved);
    const stats = telemetry(opts); stats.opened(true); await stats.flush();
    assert.equal(stats.status().enabled, false); assert.equal(fs.readFileSync(file, 'utf8'), saved);
  }
  fs.writeFileSync(file, JSON.stringify({ decided: true, id: 'prior-id', queue: [] }));
  telemetry(opts).opened(true);
  assert.equal(JSON.parse(fs.readFileSync(file)).queue[0].event.distinct_id, 'prior-id');
});

test('distribution matrix: no credentials in checkout, unsupported builds or source runs', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-release-config-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const file = path.join(tmp, 'build-token');
  assert.equal(require('../package.json').posthogProjectToken, undefined);
  assert.deepEqual(buildMetadata('mac', undefined, file), {});
  fs.writeFileSync(file, 'phc_local_fixture\n');
  for (const [target, os] of [['mac', 'darwin'], ['win', 'win32']]) {
    const meta = buildMetadata(target, undefined, file);
    assert.equal(packagedProjectToken(true, os, meta), 'phc_local_fixture');
    assert.equal(packagedProjectToken(false, os, meta), undefined);
    assert.equal(packagedProjectToken(true, 'linux', meta), undefined);
    assert.equal(packagedProjectToken(true, os, {}), undefined);
    assert.equal(buildMetadata(target, 'phc_ci_fixture', file).posthogProjectToken, 'phc_ci_fixture');
  }
  assert.deepEqual(buildMetadata('linux', 'phc_fixture', file), {});
  assert.throws(() => buildMetadata('win', 'phx_invalid', file));
  const state = path.join(tmp, 'usage.json');
  const prior = JSON.stringify({ decided: true, id: 'existing', queue: [{ event: { timestamp: new Date().toISOString() } }] });
  fs.writeFileSync(state, prior);
  const stats = telemetry({ file: state, token: packagedProjectToken(false, 'darwin', buildMetadata('mac', undefined, file)), fetcher: () => assert.fail('source checkout must never send') });
  stats.opened(true); stats.batchStart('batch', 'scheduled', ['x']);
  assert.equal(stats.status().configured, false); assert.throws(() => stats.consent(true));
  stats.consent(false); await stats.flush();
  assert.equal(fs.readFileSync(state, 'utf8'), prior);
});
