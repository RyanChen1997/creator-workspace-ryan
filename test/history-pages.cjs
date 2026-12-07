'use strict';
// Exercise the actual serialized page functions against deterministic dashboard pages.
const { chromium } = require('playwright-core'),
  assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM || undefined,
  });
  try {
    const { readRecent } =
        await import('../extensions/chrome/recent-history.mjs'),
      { readCreator } = await import('../extensions/chrome/creator-read.mjs'),
      { readWechat } = await import('../extensions/chrome/wechat-read.mjs'),
      { readStudioPage } =
        await import('../extensions/chrome/youtube-history.mjs');
    const p = await browser.newPage(),
      fn = (f, ...args) => p.evaluate(`(${f})(...${JSON.stringify(args)})`);
    const start = Date.now(),
      day = 86400000,
      t = Math.floor((start - day) / 1000),
      old = Math.floor((start - 61 * day) / 1000),
      uid = 'a'.repeat(24),
      channel = 'UC' + 'x'.repeat(22),
      requests = [];
    let html = `<div class="d-pagination"><span class="d-pagination-total">共 2 条，2 页</span><div class="d-pagination-page" onclick="load(2)"><span class="d-pagination-page-content">2</span><span>2</span></div></div><script>function load(n){fetch('/api/galaxy/creator/datacenter/note/analyze/list?page_num='+n)};onpopstate=()=>load(1)</script>`;
    await p.route('**/*', async (r) => {
      const u = new URL(r.request().url());
      if (r.request().isNavigationRequest())
        return r.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: html,
        });
      if (u.pathname.endsWith('/user/info'))
        return r.fulfill({ json: { data: { userId: uid } } });
      if (u.pathname.endsWith('personal_info'))
        return r.fulfill({ json: { data: { fans_count: 1 } } });
      if (u.pathname.endsWith('analyze/list')) {
        const n = Number(u.searchParams.get('page_num'));
        requests.push(n);
        return r.fulfill({
          json: {
            data: {
              has_more: n === 1,
              note_infos: [
                {
                  id: String(n).repeat(24),
                  title: '笔记',
                  post_time: t * 1000,
                },
              ],
            },
          },
        });
      }
      if (u.pathname.endsWith('/appmsgpublish')) {
        const begin = Number(u.searchParams.get('begin'));
        if (!u.searchParams.has('f'))
          return r.fulfill({ body: '<html></html>' });
        requests.push(begin);
        const batches = Array.from({ length: begin ? 1 : 20 }, (_, i) => ({
          publish_info: JSON.stringify({
            sent_info: { time: t },
            appmsgex: [1, 2].map((idx) => ({
              appmsgid: begin + i + 1,
              itemidx: idx,
              title: '图文',
              read_num: 0,
            })),
          }),
        }));
        return r.fulfill({
          json: {
            base_resp: { ret: 0 },
            publish_page: JSON.stringify({
              total_count: 21,
              publish_list: batches,
            }),
          },
        });
      }
      if (u.pathname.endsWith('/appmsganalysis'))
        return r.fulfill({ body: '<html></html>' });
      if (u.pathname.endsWith('auth_data'))
        return r.fulfill({
          json: {
            errCode: 0,
            data: { finderUser: { finderUsername: 'a@finder', fansCount: 0 } },
          },
        });
      if (u.pathname.endsWith('post_list')) {
        const n = r.request().postDataJSON().currentPage;
        requests.push(n);
        return r.fulfill({
          json: {
            errCode: 0,
            data: {
              totalCount: 80,
              list: Array.from({ length: 20 }, (_, i) => ({
                visibleType: i === 0 ? 3 : 1,
                status: 1,
                objectId: String(n * 100 + i),
                publishTime: n === 3 ? old : t,
                desc: { description: '视频' },
              })),
            },
          },
        });
      }
      return r.abort();
    });
    await p.goto('https://creator.xiaohongshu.com/statistics');
    const red = (n) => fn(readCreator, 'xiaohongshu', null, n);
    const notes = await readRecent(await red(1), red, start);
    assert.deepEqual(requests.splice(0), [1, 2]);
    assert.equal(notes.posts.length, 2);
    html =
      '<script>window.wx={data:{user_name:"gh_fixture",t:"12345"}}</script>';
    await p.goto('https://mp.weixin.qq.com/cgi-bin/home');
    const wx = (id, n) => fn(readWechat, id, false, n, start - 60 * day);
    const mp = (n) => wx('weixin_mp', n);
    const articles = await readRecent(await mp(1), mp, start);
    assert.deepEqual(requests.splice(0), [0, 20]);
    assert.equal(articles.posts.length, 42);
    await p.goto('https://channels.weixin.qq.com/platform/post/list');
    const ch = (n) => wx('weixin_channels', n);
    const clips = await readRecent(await ch(1), ch, start);
    assert.deepEqual(requests.splice(0), [1, 2, 3]);
    assert.equal(clips.posts.length, 38);
    assert.equal(clips.coverage.reason, 'cutoff');
    const row = (id, visibility) =>
      `<ytcp-video-row><a href="/video/${id}/edit" id="video-title">Video</a><div class="tablecell-visibility"><span class="label-span">${visibility}</span></div><div class="tablecell-date">${new Date(t * 1000).toISOString().slice(0, 10)}<div class="cell-description">Published</div></div><div class="tablecell-views">0</div></ytcp-video-row>`;
    html = `<main>${row('v'.repeat(11), 'Public')}${row('p'.repeat(11), 'Private')}</main><ytcp-table-footer><button id="navigate-after">Next</button></ytcp-table-footer><script>document.querySelector('button').onclick=e=>{document.querySelector('main').innerHTML=${JSON.stringify(row('z'.repeat(11), 'Public'))};e.target.disabled=true}</script>`;
    await p.goto(
      'https://studio.youtube.com/channel/' + channel + '/videos/upload',
    );
    const a = await fn(readStudioPage, channel, false, '');
    const b = await fn(readStudioPage, channel, true, a.pageKey);
    assert.deepEqual(
      a.posts.map((p) => p.id),
      ['v'.repeat(11)],
    );
    assert.deepEqual(
      b.posts.map((p) => p.id),
      ['z'.repeat(11)],
    );
    console.log(
      'PASS: native XHS next, WeChat offset + multi-article, Channels date cutoff, YouTube Studio next/private exclusion.',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
