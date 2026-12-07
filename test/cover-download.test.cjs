'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { init } = require('../src/workspace.cjs');
const { persistPlatform } = require('../src/bili-sync.cjs');

test('cover retries are per post; permanent failures retain cached covers and report safe diagnostics', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cover-sync-'));
  const ws = init(dir);
  t.after(() => { ws.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const posts = ['1', '2'].map(id => ({ id, title: id,
    coverUrl: `https://test.douyinpic.com/${id}?token=private`,
    metrics: { 播放: 2 }, detailMetrics: { 播放: 2 },
  }));
  const data = { platform: 'douyin', accountId: '123', followers: 1, posts,
    coverage: { days: 60, reason: 'end', pages: 1, unknown: 0 },
    detailPass: { reason: 'done', attempted: 2 },
  };
  const run = () => persistPlatform(ws, 'douyin', data, () => true);
  const png = () => new Response(Buffer.from('89504e470d0a1a0a', 'hex'));
  const timeout = () => { throw new DOMException('sensitive message', 'TimeoutError'); };
  const responses = { '/1': [timeout, png], '/2': [png] };
  const calls = [];
  t.mock.method(global, 'fetch', async (url, opts) => {
    const id = new URL(url).pathname;
    calls.push(id);
    assert.equal(opts.redirect, 'manual');
    assert.equal(opts.credentials, 'omit');
    return responses[id].shift()();
  });
  assert.equal((await run()).partialWarning, '');
  assert.deepEqual(calls.sort(), ['/1', '/1', '/2']);
  const covers = () => ws.db.prepare('SELECT cover_file FROM posts ORDER BY post_id').all();
  const previous = covers();
  assert.ok(previous.every(p => p.cover_file?.endsWith('.png')));

  // A changed signed URL is a cache miss. Don't retry access denial; stop after two timeouts.
  posts.forEach(p => { p.coverUrl += '2'; });
  calls.length = 0;
  responses['/1'] = [() => new Response(null, { status: 403 })];
  responses['/2'] = [timeout, timeout];
  const result = await run();
  assert.deepEqual(calls.sort(), ['/1', '/2', '/2']);
  assert.match(result.partialWarning, /2 条封面下载失败/);
  assert.deepEqual(result.diagnostics.failedCovers.sort((a,b) => a.postId.localeCompare(b.postId)), [
    { postId: '1', reason: 'HTTP 403', attempts: 1 },
    { postId: '2', reason: '请求超时', attempts: 2 },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /private|sensitive|douyinpic/);
  assert.deepEqual(covers(), previous);
});
