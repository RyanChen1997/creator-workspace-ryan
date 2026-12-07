'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const content = 'https://x.com/i/account_analytics/content';
const snapshot = { accountId: 'fixture', posts: [] };

for (const c of [
  { name: 'empty result on replaced frame', results: [null, snapshot], expected: snapshot },
  { name: 'frame removed during injection', results: [Error('Frame with ID 0 was removed.'), snapshot], expected: snapshot },
  { name: 'second empty result stops', results: [null, null], message: /重读一次后仍未返回/ },
  { name: 'login redirect', url: 'https://x.com/i/flow/login', results: [null], message: /登录页/, login: true },
  { name: 'premium redirect', url: 'https://x.com/i/premium_sign_up', results: [null], message: /订阅入口/ },
  { name: 'off origin', url: 'https://example.org/i/account_analytics/content', results: [null], message: /跳离/ },
  { name: 'explicit parser error', results: [{ error: '数据列无法识别' }], message: /数据列/ },
  { name: 'never replay a pagination action', page: 2, results: [null], message: /不在新页面重复翻页/ },
]) test(`X navigation: ${c.name}`, async t => {
  const { readXContent } = await import('../extensions/chrome/x-dashboard.mjs');
  const queue = [...c.results];
  globalThis.chrome = {
    tabs: { get: async id => { assert.equal(id, 7); return { url: c.url ?? content }; } },
    scripting: { executeScript: async ({ target, args }) => {
      assert.equal(target.tabId, 7);
      assert.equal(args[2], c.page ?? 1);
      assert.ok(queue.length, 'unexpected extra injection');
      const r = queue.shift();
      if (r instanceof Error) throw r;
      return r == null ? [] : [{ result: r }];
    } },
  };
  t.after(() => { delete globalThis.chrome; });
  const r = await readXContent(7, null, c.page ?? 1, '');
  assert.equal(queue.length, 0);
  if (c.expected) assert.deepEqual(r, c.expected);
  else assert.match(r.error, c.message);
  assert.equal(!!r.needsLogin, !!c.login);
});
