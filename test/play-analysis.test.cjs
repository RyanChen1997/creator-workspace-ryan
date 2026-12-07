'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const ready = {
  grey: 1,
  archive_match: true,
  play_analysis_offline_data_ready: true,
  play_analysis_daily_data_ready: true,
};
test('play analysis separates peer rank and stars from absolute click rate; no missing values become zeros', async () => {
  const { qualityMetrics } = await import(
    '../extensions/chrome/play-analysis.mjs'
  );
  const detail = {
    guest_interact: {
      tm_new: 1,
      tm_pass_rate: 7850,
      tm_star: 32,
      tm_rate: 0,
      interact_rate: 0,
      crash_rate: 0,
      play_trans_fan_rate: 64,
    },
  };
  assert.deepEqual(qualityMetrics(ready, detail), {
    互动率: '0%',
    '3秒跳出率': '0%',
    播放转粉率: '0.64%',
    封标点击表现: '超过79%同类稿件',
  });
  assert.deepEqual(
    qualityMetrics({ ...ready, play_analysis_daily_data_ready: false }, detail),
    { 互动率: '0%', 封标点击表现: '超过79%同类稿件' },
  );
  assert.deepEqual(
    qualityMetrics(ready, {
      guest_interact: { tm_new: 1, tm_pass_rate: 3999, crash_rate: null },
    }),
    { 封标点击表现: '封标有优化空间' },
  );
  assert.deepEqual(
    qualityMetrics(ready, {
      guest_interact: {
        tm_new: 0,
        tm_star: -1,
        crash_rate: 10001,
        interact_rate: null,
      },
    }),
    {},
  );
});
test('per-BV readiness gates queries; rate limit stops subsequent requests without losing list metrics', async () => {
  const { enrichPosts } = await import('../extensions/chrome/play-analysis.mjs');
  const posts = ['aaa', 'bbb', 'ccc', 'ddd'].map((id) => ({
    id,
    metrics: { 播放: 7 },
  }));
  const calls = [];
  const r = await enrichPosts(posts, async (url) => {
    const u = new URL(url),
      id = u.searchParams.get('bvid'),
      route = u.pathname.split('/').at(-1);
    calls.push(`${route}:${id}`);
    if (id === 'aaa')
      return { ...ready, play_analysis_offline_data_ready: false };
    if (id === 'ccc') throw Object.assign(Error('限制'), { code: -412 });
    if (route === 'grey') return ready;
    return { guest_interact: { interact_rate: 123 } };
  });
  assert.deepEqual(calls, [
    'grey:aaa',
    'grey:bbb',
    'play_analyze:bbb',
    'grey:ccc',
  ]);
  assert.equal(r.limited, true);
  assert.equal(r.unavailable, 3);
  assert.equal(posts[1].metrics['互动率'], '1.23%');
  assert.deepEqual(posts[0].metrics, { 播放: 7 });
  await assert.rejects(
    () =>
      enrichPosts(posts, () => {
        throw Object.assign(Error('已退出登录'), { code: -101 });
      }),
    /退出登录/,
  );
});
