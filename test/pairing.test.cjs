'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  { WebSocket } = require('ws');
const { startBridge } = require('../src/chrome-bridge.cjs'),
  { extensionId } = require('../src/pair-page.cjs');
test('pair page no longer exposes an extension manager action', async (t) => {
  const bridge = await startBridge('a'.repeat(48), 0);
  t.after(() => bridge.close());
  const url = new URL(bridge.pairingUrl());
  assert.equal((await fetch(url.origin + '/extension-manager', { method: 'POST' })).status, 404);
});

test('install directory is only disclosed to an active same-origin pairing page', async t => {
  const bridge = await startBridge('b'.repeat(48), 0);
  t.after(() => bridge.close());
  const dir = '/Users/Example User/示例工作台/chrome';
  const url = new URL(bridge.pairingUrl(dir));
  const endpoint = url.origin + '/pair-directory';
  const post = (token, origin = url.origin) => fetch(endpoint, { method: 'POST', headers: { Origin: origin, Authorization: `Bearer ${token}` } });
  assert.equal((await fetch(endpoint)).status, 403);
  assert.equal((await post('wrong')).status, 403);
  assert.equal((await post(url.hash.slice(1), 'https://example.com')).status, 403);
  assert.ok(!(await (await fetch(url.origin + '/pair')).text()).includes(dir));
  assert.deepEqual(await (await post(url.hash.slice(1))).json(), { directory: dir });
  bridge.pairingUrl(dir);
  assert.equal((await post(url.hash.slice(1))).status, 403);
});

test('pairing: public install page contains no grant/key; proper extension can exchange an explicitly issued grant once', async (t) => {
  const secret = 'b'.repeat(48);
  let prompts = 0;
  const bridge = await startBridge(
    secret,
    0,
    () => {},
    () => prompts++,
  );
  t.after(() => bridge.close());
  const url = new URL(bridge.pairingUrl()),
    token = url.hash.slice(1),
    origin = 'chrome-extension://' + extensionId;
  for (const path of ['/pair', '/pair.js', '/pair.css']) {
    const r = await fetch(url.origin + path);
    assert.equal(r.status, 200);
    const text = await r.text();
    assert.ok(!text.includes(secret) && !text.includes(token));
  }
  const exchange = (origin, msg) =>
    new Promise((resolve, reject) => {
      let result;
      const s = new WebSocket(`ws://127.0.0.1:${bridge.port}/bilibili`, {
        origin,
      });
      s.on('error', reject);
      s.on('open', () => s.send(JSON.stringify(msg)));
      s.on('message', (buf) => (result = JSON.parse(buf)));
      s.on('close', () => resolve(result));
    });
  assert.equal(
    await exchange('chrome-extension://' + 'a'.repeat(32), {
      type: 'redeem',
      token,
    }),
    undefined,
  );
  assert.equal(
    await exchange(origin, { type: 'redeem', token: '0'.repeat(48) }),
    undefined,
  );
  assert.deepEqual(await exchange(origin, { type: 'requestPair' }), {
    type: 'requested',
  });
  assert.equal(prompts, 1);
  assert.deepEqual(await exchange(origin, { type: 'redeem', token }), {
    type: 'key',
    secret,
  });
  assert.equal(await exchange(origin, { type: 'redeem', token }), undefined);
});
