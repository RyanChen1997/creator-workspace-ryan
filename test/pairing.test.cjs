'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  { WebSocket } = require('ws');
const { startBridge } = require('../src/chrome-bridge.cjs'),
  { extensionId } = require('../src/pair-page.cjs');
test('extension manager opens once, only with a live desktop grant and same origin', async (t) => {
  let opens = 0;
  const bridge = await startBridge('a'.repeat(48), 0, undefined, undefined, () => opens++);
  t.after(() => bridge.close());
  const url = new URL(bridge.pairingUrl());
  const post = (origin, token) => fetch(url.origin + '/extension-manager', {
    method: 'POST', headers: { Origin: origin, Authorization: `Bearer ${token}` },
  }).then(r => r.status);
  assert.equal(await post('https://example.org', url.hash.slice(1)), 403);
  assert.equal(await post(url.origin, ''), 403);
  assert.equal(await post(url.origin, url.hash.slice(1)), 204);
  assert.equal(await post(url.origin, url.hash.slice(1)), 409);
  assert.equal(opens, 1);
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
