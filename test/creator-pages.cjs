'use strict';
// Isolated Chromium profile + routed fixtures. No real creator site is contacted.
const { chromium } = require('playwright-core'),
  assert = require('node:assert/strict');
(async () => {
  const { readCreator } = await import('../extensions/chrome/creator-read.mjs');
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM || undefined,
  });
  try {
    for (const transport of ['fetch', 'xhr', 'douyin']) {
      const ctx = await browser.newContext(),
        p = await ctx.newPage(),
        xhs = transport !== 'douyin',
        id = 'a'.repeat(24),
        uid = '1234567890123456789',
        work = '7499876543210987654';
      await p.route('**/*', async (r) => {
        const u = new URL(r.request().url());
        let body;
        if (r.request().isNavigationRequest())
          return r.fulfill({
            contentType: 'text/html',
            body: `<!doctype html><title>fixture</title><script>window.oldFetch=fetch;window.oldOpen=XMLHttpRequest.prototype.open;onpopstate=()=>{const url='/api/galaxy/creator/datacenter/note/analyze/list?page_num=1';${transport === 'xhr' ? "const x=new XMLHttpRequest();x.open('GET',url);x.send()" : 'fetch(url)'}};</script>`,
          });
        if (u.pathname === '/api/galaxy/user/info')
          body = { data: { userId: id } };
        else if (u.pathname.endsWith('personal_info'))
          body = { data: { fans_count: 0 } };
        else if (u.pathname.endsWith('analyze/list'))
          body = {
            data: {
              note_infos: [
                {
                  id,
                  title: '已经发布',
                  audit_status: 1,
                  read_count: 12,
                  coverClickRate: 0.193,
                },
              ],
            },
          };
        else if (u.pathname === '/web/api/media/user/info/')
          return r.fulfill({
            contentType: 'application/json',
            body: `{"status_code":0,"user_info":{"uid":${uid},"follower_count":37}}`,
          });
        else if (u.pathname.endsWith('/work_list'))
          return r.fulfill({
            contentType: 'application/json',
            body: `{"status_code":0,"aweme_list":[{"aweme_id":${work},"desc":"视频","statistics":{"play_count":0}}]}`,
          });
        else throw Error('unexpected ' + u.pathname);
        return r.fulfill({ json: body });
      });
      await p.goto(
        xhs
          ? 'https://creator.xiaohongshu.com/statistics'
          : 'https://creator.douyin.com/creator-micro/content/manage',
      );
      const result = await p.evaluate(
        readCreator,
        xhs ? 'xiaohongshu' : 'douyin',
      );
      assert.ok(!result.error, result.error);
      assert.equal(result.posts.length, 1);
      if (xhs) {
        assert.equal(result.posts[0].metrics['封面点击率'], '19.3%');
        assert.ok(
          await p.evaluate(
            () =>
              oldFetch === fetch && oldOpen === XMLHttpRequest.prototype.open,
          ),
        );
      } else {
        assert.equal(result.accountId, uid);
        assert.equal(result.posts[0].id, work);
      }
      await ctx.close();
      console.log('PASS fixture page: ' + transport);
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
