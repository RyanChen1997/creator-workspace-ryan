'use strict';
// Real browser page worlds, all origins locally routed. No account or network required.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const os = require('node:os'),
  path = require('node:path'),
  fs = require('node:fs');
const W = require('../src/workspace.cjs'),
  { persistPlatform } = require('../src/bili-sync.cjs'),
  { platformPosts } = require('../src/store.cjs');
(async () => {
  const { readWechat } = await import('../extensions/chrome/wechat-read.mjs'),
    { readXProfile } = await import('../extensions/chrome/x-profile.mjs'),
    { enrichXAnalytics, readXPanel } =
      await import('../extensions/chrome/x-analytics.mjs'),
    { parseChannelFeed } = await import('../extensions/chrome/youtube-feed.mjs');
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined,
    headless: true,
  });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'creator-four-')),
    ws = W.init(root);
  try {
    const p = await browser.newPage();
    const actor = 'test@finder',
      channel = 'UC' + 'a'.repeat(22),
      video = 'v'.repeat(11);
    let html = '',
      switchDuringRead = false,
      authReads = 0,
      authCode = 0,
      refused = false,
      badObjectId = false,
      modernMp = false;
    await p.route('**/*', async (r) => {
      const u = new URL(r.request().url());
      if (r.request().isNavigationRequest())
        return r.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: html,
        });
      if (u.pathname.endsWith('/auth_data'))
        return r.fulfill({
          json: {
            errCode: authCode,
            data: {
              finderUser: {
                finderUsername:
                  switchDuringRead && ++authReads > 1 ? 'other@finder' : actor,
                fansCount: 0,
              },
            },
          },
        });
      if (u.pathname.endsWith('/post_list') && refused)
        return r.fulfill({ json: { errCode: 456, errMsg: 'example' } });
      if (u.pathname.endsWith('/post_list'))
        return r.fulfill({
          contentType: 'application/json',
          body: `{"errCode":0,"data":{"list":[{"visibleType":1,"status":1,"objectId":18446744073709551610,"desc":{"shortTitle":[{"shortTitle":" "},{"shortTitle":"AI 做公众号排版"}],"description":"已发表的视频"},"readCount":0},{"visibleType":1,"status":1,"finder":{"finderObjectId":"${badObjectId ? 'not-a-post' : 'export/UzFfBgAA_A+z=='}"},"desc":{"description":"另一条"}},{"visibleType":3,"status":1}]}}`,
        });
      if (u.pathname === '/misc/appmsganalysis') {
        const msgid = u.searchParams.get('msgid');
        if (modernMp) {
          const d = {
            msgid,
            title: '图文 } 1',
            publish_date: u.searchParams.get('publish_date'),
            item_show_type: 0,
            is_new_data: 1,
            article_data_new: {
              read_pv: 7,
              avg_article_read_time: 13,
              finished_read_pv_ratio: 2 / 7,
              follow_after_read_uv: 0,
            },
          };
          return r.fulfill({
            body: `<script>\nwindow.wx.cgiData = {\n trendSource: '',\n trendBroadcastVal: '',\n needScrollPart: '',\n articleData:\n ${JSON.stringify(d)}\n}; window.__unexpectedExecution=true;\n</script>`,
          });
        }
        return r.fulfill({
          body: `<script>window.wx.cgiData = {};window.wx.cgiData = ${JSON.stringify({ articleData: { msgid: msgid === '987_1' ? msgid : '987_9', article_data_new: { read_pv: 40, comment_cnt: 0 }, recommend_transform: { expose_pv: 23 } } })};</script>`,
        });
      }
      if (u.pathname === '/cgi-bin/appmsgpublish' && !u.searchParams.has('f')) {
        const info = {
          appmsg_info: [2, 1].map((i) => ({
            appmsgid: 987,
            itemidx: i,
            line_info: { send_time: 1760000000 },
            read_num: 10 * i,
            share_num: 0,
            comment_num: i,
          })),
        };
        return r.fulfill({
          body: `<script>var publish_page = ${JSON.stringify({ publish_list: [{ publish_info: JSON.stringify(info).replaceAll('"', '&quot;') }] })};</script>`,
        });
      }
      if (u.pathname === '/cgi-bin/appmsgpublish') {
        assert.equal(r.request().method(), 'GET');
        assert.equal(u.searchParams.get('begin'), '0');
        assert.ok(!u.searchParams.has('fakeid'));
        const articles = [1, 2].map((i) => ({
          appmsgid: 987,
          itemidx: i,
          title: '图文 ' + i,
          link: `https://mp.weixin.qq.com/s?__biz=ABCDEF&mid=987&idx=${i}&token=secret`,
          read_num: 0,
        }));
        return r.fulfill({
          json: refused
            ? { base_resp: { ret: 200013 } }
            : {
                base_resp: { ret: 0 },
                publish_page: JSON.stringify({
                  publish_list: [
                    { publish_info: JSON.stringify({ appmsgex: articles }) },
                  ],
                }),
              },
        });
      }
      return r.abort();
    });
    async function save(data, n) {
      assert.ok(!data.error, data.error);
      assert.equal(data.posts.length, n);
      await persistPlatform(
        ws,
        data.platform,
        data,
        () => true,
        async () => null,
      );
      return platformPosts(ws.db, data.platform).posts;
    }
    await p.goto('https://channels.weixin.qq.com/platform/post/list');
    const { readChannelsStats } =
      await import('../extensions/chrome/channels-detail.mjs');
    for (const code of [300333, '300333', 300334, '300342']) {
      authCode = code;
      const expired = await p.evaluate(readWechat, 'weixin_channels');
      assert.equal(expired.needsLogin, true);
      assert.match(expired.error, new RegExp('未登录.*' + code));
      const detailExpired = await p.evaluate(
        `(${readChannelsStats})('test@finder',['100'],Date.now(),null)`,
      );
      assert.equal(detailExpired.needsLogin, true);
      assert.match(detailExpired.error, new RegExp(String(code)));
    }
    authCode = 456;
    assert.ok(!(await p.evaluate(readWechat, 'weixin_channels')).needsLogin);
    authCode = 0;
    const channels = await p.evaluate(readWechat, 'weixin_channels');
    const stored = await save(channels, 2);
    refused = true;
    const denied = await p.evaluate(readWechat, 'weixin_channels');
    assert.match(denied.error, /视频号作品列表第 1 页.*未授权.*456/);
    assert.ok(!denied.needsLogin);
    refused = false;
    assert.ok(stored.some((x) => x.post_id === 'export/UzFfBgAA_A+z=='));
    const post = stored.find((x) => x.title === 'AI 做公众号排版');
    assert.equal(channels.posts[0].description, '已发表的视频');
    assert.equal(channels.posts[1].title, '视频号作品');
    badObjectId = true;
    assert.match(
      (await p.evaluate(readWechat, 'weixin_channels')).error,
      /未返回可识别/,
    );
    badObjectId = false;
    assert.equal(post.post_id, '18446744073709551610');
    assert.deepEqual(post.metrics, { 播放: 0 });
    assert.equal(post.url, null);
    assert.equal(channels.followers, 0);
    switchDuringRead = true;
    assert.match(
      (await p.evaluate(readWechat, 'weixin_channels')).error,
      /切换/,
    );
    await p.goto('https://mp.weixin.qq.com/');
    assert.equal((await p.evaluate(readWechat, 'weixin_mp')).needsLogin, true);
    html =
      '<script>window.wx={data:{user_name:"gh_fixture",t:"12345"}}</script><div><p>新增关注</p><p>77</p></div><div><p>总用户数</p><p>1,234</p></div>';
    await p.goto('https://mp.weixin.qq.com/cgi-bin/home');
    const mp = await p.evaluate(readWechat, 'weixin_mp');
    assert.equal(mp.followers, 1234);
    const { readMpArticle } = await import('../extensions/chrome/mp-detail.mjs');
    const { detailPass } = await import('../extensions/chrome/detail-pass.mjs');
    await detailPass(mp, (post) =>
      p.evaluate(
        `(${readMpArticle})(...${JSON.stringify([mp.accountId, post.id, post.publishedAt])})`,
      ),
    );
    assert.equal(mp.posts.filter((post) => post.detailMetrics).length, 1);
    modernMp = true;
    const checkTitle = (title) =>
      p.evaluate(
        `(${readMpArticle})(...${JSON.stringify([mp.accountId, mp.posts[0].id, mp.posts[0].publishedAt, false, title])})`,
      );
    assert.deepEqual((await checkTitle('图文 } 1')).metrics, {
      阅读次数: 7,
      平均阅读时长: '0.22分钟',
      读完率: '29%',
      阅读后关注人数: 0,
    });
    assert.deepEqual(await checkTitle('另一篇'), {});
    assert.equal(
      await p.evaluate(() => window.__unexpectedExecution),
      undefined,
    );
    modernMp = false;
    const articles = await save(mp, 2);
    assert.deepEqual(articles.find((x) => x.post_id.endsWith(':1')).metrics, {
      阅读: 10,
      评论: 0,
      分享: 0,
      阅读次数: 40,
      推荐曝光次数: 23,
    });
    assert.deepEqual(articles.find((x) => x.post_id.endsWith(':2')).metrics, {
      阅读: 20,
      评论: 2,
      分享: 0,
    });
    assert.deepEqual(articles.map((x) => x.post_id).sort(), [
      'gh_fixture:987:1',
      'gh_fixture:987:2',
    ]);
    assert.ok(articles.every((x) => x.url && !x.url.includes('token')));
    const metadataOnly = {
      ...mp,
      followers: undefined,
      detailCount: 0,
      posts: mp.posts.map((p) => ({ ...p, metrics: {}, detailMetrics: {} })),
    };
    const partial = await persistPlatform(
      ws,
      'weixin_mp',
      metadataOnly,
      () => true,
      async () => null,
    );
    assert.equal(partial.withMetrics, 0);
    assert.equal(
      platformPosts(ws.db, 'weixin_mp').posts.find((x) =>
        x.post_id.endsWith(':1'),
      ).metrics['阅读次数'],
      40,
    );
    refused = true;
    assert.match((await p.evaluate(readWechat, 'weixin_mp')).error, /未授权/);
    html = `<a data-testid="AppTabBar_Profile_Link" href="/Ryan" onclick="event.preventDefault();history.pushState({},'',this.href)">profile</a><main data-testid="primaryColumn"><h2 data-testid="UserName">Ryan</h2><a href="/Ryan/followers"><span>1.2K</span></a>${['Other', 'Ryan'].map((name, i) => `<article data-testid="tweet"><div data-testid="User-Name"><a href="/${name}/status/${10 + i}"><time datetime="2025-02-10T00:00:00Z"></time></a></div><p data-testid="tweetText">from ${name}</p><button data-testid="like">0</button></article>`).join('')}</main>`;
    html += `<script>const col=document.querySelector('main'),last=col.lastElementChild;
      last.insertAdjacentHTML('beforeend','<div role="group" aria-label="2 replies, 3 bookmarks, 12,345 views"></div><a href="/Ryan/status/11/analytics" aria-label="12,345 views. View post analytics">12K</a><button data-testid="retweet">1.2K</button><div data-testid="quoteTweet"><video poster="https://pbs.twimg.com/media/wrong"></video></div><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/owned"></div>');
      document.body.style.minHeight='200vh';
      addEventListener('scroll',()=>{ col.insertAdjacentHTML('beforeend','<article data-testid="tweet"><div data-testid="User-Name"><a href="/Ryan/status/12"><time datetime="2025-02-11T00:00:00Z"></time></a></div><video poster="https://pbs.twimg.com/amplify_video_thumb/12/frame.jpg"></video><div role="group" aria-label="0 次曝光、1.5万 次查看"></div></article>'); },{once:true});</script>`;
    await p.goto('https://x.com/home');
    const tweets = await p.evaluate(readXProfile);
    assert.equal(tweets.followers, undefined);
    assert.deepEqual(
      tweets.posts.map((x) => x.analyticsAvailable),
      [true, false],
    );
    html = `<a data-testid="AppTabBar_Profile_Link" href="/Ryan"></a><main data-testid="primaryColumn"><h2>Post analytics</h2><div><span>Impressions</span><div>17,302</div></div><div><span>Link clicks</span><div>0</div></div><div><span>Profile visits</span><div>2.4K</div></div></main>`;
    const panelUrl = 'https://x.com/i/account_analytics/content/11';
    let panelClosed = false, panelReads = 0;
    const panel = (fn, args) =>
      p.evaluate(`(${fn})(...${JSON.stringify(args)})`);
    globalThis.chrome = {
      tabs: {
        create: async ({ url, active }) => {
          assert.equal(url, panelUrl);
          assert.equal(active, false);
          await p.goto(url);
          return { id: 90 };
        },
        get: async () => ({ status: 'loading', url: p.url(), active: false }),
        remove: async () => {
          panelClosed = true;
        },
      },
      scripting: {
        executeScript: async ({ func, args, injectImmediately }) => {
          assert.equal(injectImmediately, true);
          if (++panelReads === 1) return []; // document replaced while loading
          return [{ result: await panel(func, args) }];
        },
      },
    };
    try {
      await enrichXAnalytics(tweets);
    } finally {
      delete globalThis.chrome;
    }
    assert.ok(panelClosed);
    assert.equal(panelReads, 2);
    await p
      .locator('[data-testid="AppTabBar_Profile_Link"]')
      .evaluate((el) => (el.href = '/other'));
    assert.equal((await panel(readXPanel, ['ryan', '11'])).changed, true);
    const captured = await save(tweets, 2);
    const tweet = captured.find((x) => x.post_id === '11'),
      videoPost = captured.find((x) => x.post_id === '12');
    assert.deepEqual(videoPost.metrics, { 曝光: 0 });
    assert.match(videoPost.title, /视频帖/);
    assert.equal(
      tweets.posts.find((x) => x.id === '11').coverUrl,
      'https://pbs.twimg.com/media/owned',
    );
    assert.equal(
      tweets.posts.find((x) => x.id === '12').coverUrl,
      'https://pbs.twimg.com/amplify_video_thumb/12/frame.jpg',
    );
    assert.equal(tweet.post_id, '11');
    assert.equal(tweet.account_id, 'ryan');
    assert.deepEqual(tweet.metrics, {
      点赞: 0,
      回复: 2,
      收藏: 3,
      浏览量: 12345,
      曝光: 17302,
      链接点击: 0,
    });
    const { readXDashboard, xContent, xOverview } =
      await import('../extensions/chrome/x-dashboard.mjs');
    const shell =
      '<a data-testid="AppTabBar_Profile_Link" href="/Ryan"></a><main data-testid="primaryColumn">';
    html =
      shell +
      '<div><div><span>Likes</span></div><div><span>Impressions</span></div><div><span>Replies</span></div></div><li><div><a href="/i/account_analytics/content/15"></a><div>mobile</div><div><div><a href="/ryan"></a><span dir="auto">后台稿件</span></div><div><div>0</div><div>2,345</div><div>1.5K</div></div></div></div></li></main>';
    await p.goto(xContent);
    const dashboard = await panel(readXDashboard, ['content']);
    assert.deepEqual(dashboard.posts[0].metrics, { 点赞: 0, 曝光: 2345 });
    html =
      shell +
      '<button><div>Verified followers</div><span class="sr-only">4</span> / <span class="sr-only">17</span></button></main>';
    await p.goto(xOverview);
    assert.equal(
      (await panel(readXDashboard, ['overview', 'ryan'])).followers,
      17,
    );
    assert.match(
      (await panel(readXDashboard, ['overview', 'other'])).error,
      /切换/,
    );
    await p.locator('button').evaluate(el => { el.innerHTML = '<div>Total followers</div><span>1,234</span>'; });
    assert.equal((await panel(readXDashboard, ['overview', 'ryan'])).followers, 1234);
    await p.goto('https://studio.youtube.com/channel/' + channel);
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/"><yt:channelId>${channel}</yt:channelId><entry><yt:channelId>${channel}</yt:channelId><yt:videoId>${video}</yt:videoId><title>公开视频</title><media:statistics views="101"/></entry></feed>`;
    const feed = (text) =>
      p.evaluate(
        `(${parseChannelFeed})(${JSON.stringify(channel)},${JSON.stringify(text)})`,
      );
    const [yt] = await save(await feed(xml), 1);
    assert.equal(yt.post_id, video);
    assert.equal(yt.metrics['播放'], 101);
    assert.match(
      (await feed(xml.replace(channel, 'UC' + 'b'.repeat(22)))).error,
      /不符/,
    );
    console.log(
      'PASS four routed platform pages → SQLite; private/foreign posts, session parameters and approximate counts excluded.',
    );
  } finally {
    ws.db.close();
    fs.rmSync(root, { recursive: true, force: true });
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
