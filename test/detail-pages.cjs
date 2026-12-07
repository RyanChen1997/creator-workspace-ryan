'use strict';
// Actual DOM readers executed in Chromium. All dashboard network responses are fixtures.
const { chromium } = require('playwright-core'),
  assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM || undefined,
  });
  try {
    const { readWorkPanel } =
        await import('../extensions/chrome/work-panels.mjs'),
      { readChannelsStats } =
        await import('../extensions/chrome/channels-detail.mjs');
    const p = await browser.newPage(),
      evalFn = (f, ...args) => p.evaluate(`(${f})(...${JSON.stringify(args)})`);
    let html = '',
      switched = false,
      users = 0;
    const uid = '1234567890123456789',
      red = 'a'.repeat(24),
      id = '9876543212345678901',
      owner = 'a@finder';
    await p.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (r.request().isNavigationRequest())
        return r.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: html,
        });
      if (u.pathname === '/web/api/media/user/info/')
        return r.fulfill({
          contentType: 'application/json',
          body: `{"status_code":0,"user_info":{"uid":${uid}}}`,
        });
      if (u.pathname === '/api/galaxy/user/info')
        return r.fulfill({ json: { data: { userId: red } } });
      if (u.pathname.endsWith('/auth_data'))
        return r.fulfill({
          json: {
            errCode: 0,
            data: {
              finderUser: {
                finderUsername:
                  switched && ++users > 1 ? 'other@finder' : owner,
              },
            },
          },
        });
      if (u.pathname.endsWith('/statistic/post_list'))
        return r.fulfill({
          json: {
            errCode: 0,
            data: {
              totalCount: 3,
              list: [
                { objectId: 'not-owner', fullPlayRate: 1 },
                {
                  objectId: '123',
                  exportId: 'export/abc',
                  desc: { mediaType: 4 },
                  fullPlayRate: 0.0245,
                  avgPlayTimeSec: 8.34,
                  favCount: 0,
                  forwardAggregationCount: 4,
                  forwardCount: 3,
                },
                {
                  objectId: '456',
                  desc: { mediaType: 2 },
                  fullPlayRate: 1,
                  avgPlayTimeSec: 999,
                  followCount: 0,
                },
              ],
            },
          },
        });
      return r.abort();
    });
    const { readProfileCopy } =
      await import('../extensions/chrome/xhs-copy.mjs');
    const pub = 'https://www.xiaohongshu.com',
      notes = ['b', 'c', 'd'].map((letter) => letter.repeat(24)),
      profile = '/user/profile/' + red;
    html = notes
      .map(
        (n) =>
          `<section class="note-item"><a class="cover" href="${profile}/${n}?ref=fixture">笔记</a></section>`,
      )
      .join('');
    await p.route(pub + profile + '/*', (r) => {
      const n = new URL(r.request().url()).pathname.split('/').pop();
      return r.fulfill({
        contentType: 'text/html',
        body: `<link rel="canonical" href="${pub}/explore/${n === notes[2] ? notes[0] : n}"><div id="noteContainer"><div class="author-wrapper"><a href="${n === notes[1] ? '/user/profile/other' : profile}">作者</a></div><div id="detail-desc">真实正文<br>#话题</div></div>`,
      });
    });
    await p.goto(pub + profile);
    assert.deepEqual((await evalFn(readProfileCopy, red, notes)).rows, [
      [notes[0], '真实正文\n#话题'],
    ]);
    const cards = Object.entries({
      '2s跳出率': '53.49\n%',
      '5s完播率': '20.47%',
      完播率: '0%',
      平均播放时长: '6秒',
      封面点击率: '—',
    })
      .map(
        ([k, v]) =>
          `<section><div class="metric-item__title-fixture">${k}</div><div class="metric-item__value-wrapper-fixture">${v}</div><div>比往期+99%</div></section>`,
      )
      .join('');
    html = `<main><button onclick="document.querySelector('aside').hidden=false">流量分析</button><aside hidden>${cards}</aside></main>`;
    await p.goto(
      `https://creator.douyin.com/creator-micro/work-management/work-detail/${id}`,
    );
    const dy = await evalFn(readWorkPanel, 'douyin', uid, id);
    assert.deepEqual(dy.metrics, {
      '2秒跳出率': '53.49%',
      '5秒完播率': '20.47%',
      完播率: '0%',
      平均播放时长: '6秒',
    });
    assert.equal(
      (await evalFn(readWorkPanel, 'douyin', '7', id)).changed,
      true,
    );
    html = [
      '2秒退出率:7.5%',
      '完播率:21%',
      '涨粉数:0',
      '平均观看时长:12.3秒',
      '曝光数:1.2万',
      '封面点击率:—',
    ]
      .map((s) => s.split(':'))
      .map(
        ([k, v]) =>
          `<div class="block-container"><div class="des">${k}</div><div class="content">${v}</div><div>同类 98%</div></div>`,
      )
      .join('');
    await p.goto(
      `https://creator.xiaohongshu.com/statistics/note-detail?noteId=${red}`,
    );
    assert.deepEqual(
      (await evalFn(readWorkPanel, 'xiaohongshu', red, red)).metrics,
      { '2秒退出率': '7.5%', 完播率: '21%', 涨粉: 0, 平均观看时长: '12.3秒' },
    );
    const channel = 'UC' + 'x'.repeat(22),
      vid = 'A'.repeat(11);
    html = `<a id="back-button" href="/channel/${channel}/videos"></a><div class="ytChipShapeActive">Since published</div><yt-card-view-model><h2>Watch time (hours)</h2><div class="ytcpSimpleMetricValue">1.5</div></yt-card-view-model><yt-card-view-model><h2>Subscribers</h2><div class="ytcpSimpleMetricValue">-1</div></yt-card-view-model><yt-card-view-model><h2>Average view duration</h2><div>Since published</div><div>0:53 (41%)</div></yt-card-view-model><yt-card-view-model><h2>48 hour views</h2><div class="ytcpSimpleMetricValue">700</div></yt-card-view-model>`;
    await p.goto(
      `https://studio.youtube.com/video/${vid}/analytics/hub_overview`,
    );
    assert.deepEqual(
      (await evalFn(readWorkPanel, 'youtube', channel, vid)).metrics,
      {
        '观看时长（小时）': '1.5小时',
        订阅净增: -1,
        平均观看时长: '53秒',
        平均观看百分比: '41%',
      },
    );
    await p.goto('https://channels.weixin.qq.com/platform/post/list');
    const args = [owner, ['export/abc', '456'], Date.now()];
    const r = await evalFn(readChannelsStats, ...args);
    assert.deepEqual(Object.fromEntries(r.items), {
      'export/abc': {
        完播率: '2.45%',
        平均播放时长: '8.34秒',
        喜欢: 0,
        分享: 4,
        转发聊天和朋友圈: 3,
      },
      456: { 关注: 0 },
    });
    switched = true;
    assert.equal((await evalFn(readChannelsStats, ...args)).changed, true);
    console.log(
      'PASS scoped retention and duration metrics: split units vs comparisons, zeros vs unavailable, owner checks, Studio lifetime vs realtime.',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
