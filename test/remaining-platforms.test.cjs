'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const {
  supportsCreator,
  coverUrl,
  persistPlatform,
} = require('../src/bili-sync.cjs');
const manifest = require('../extensions/chrome/manifest.json');
const { platforms } = require('../src/store.cjs');
test('capability negotiation, host permissions and desktop validation cover the same creators', async () => {
  const { landing } = await import('../extensions/chrome/creator-tab.mjs');
  assert.deepEqual(
    Object.keys(landing).sort(),
    platforms
      .map((p) => p.id)
      .filter((id) => id !== 'bilibili')
      .sort(),
  );
  for (const [platform, url] of Object.entries(landing)) {
    assert.ok(supportsCreator(platform));
    assert.ok(manifest.host_permissions.includes(new URL(url).origin + '/*'));
  }
  assert.ok(!supportsCreator('__proto__'));
  for (const platform of ['weixin_mp', 'weixin_channels', 'x', 'youtube']) {
    assert.equal(coverUrl('https://127.0.0.1/local', platform), null);
    assert.equal(
      coverUrl('https://pbs.twimg.com.example.org/photo', platform),
      null,
    );
  }
  assert.equal(
    coverUrl('https://pbs.twimg.com/media/image', 'x'),
    'https://pbs.twimg.com/media/image',
  );
  await assert.rejects(
    persistPlatform(
      null,
      'weixin_mp',
      {
        platform: 'weixin_mp',
        accountId: 'gh_123',
        posts: [{ id: 'gh_other:1:1', title: 'wrong owner' }],
      },
      () => true,
    ),
    /稿件/,
  );
});
test('temporary creator tab: dispatch, cleanup, and no script injection on off-origin redirects', async (t) => {
  const { collectFromCreator, landing } =
    await import('../extensions/chrome/creator-tab.mjs');
  const tabs = new Map();
  let redirect = false,
    active = false,
    injected = 0,
    removed = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.match(
      String(url),
      /^https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=UC/,
    );
    return new Response('<feed/>');
  });
  globalThis.chrome = {
    tabs: {
      query: async () => [],
      create: async ({ url, active: foreground }) => {
        assert.equal(foreground, false);
        if (url === landing.youtube) url += 'channel/UC' + 'a'.repeat(22);
        const id = url.endsWith('/overview') ? 11 : 10;
        tabs.set(id, {
          id,
          // The dashboard and its APIs are usable while a subresource is still loading.
          status: !redirect && (
            url === landing.douyin || url.startsWith('https://x.com/') || url.startsWith(landing.youtube)
          ) ? 'loading' : 'complete',
          active,
          url: redirect ? 'https://example.com/login' : url,
        });
        return { id };
      },
      update: async (id, opts) => Object.assign(tabs.get(id), opts),
      get: async (id) => tabs.get(id),
      remove: async (id) => {
        removed++;
        tabs.delete(id);
      },
    },
    windows: { update: async () => {} },
    scripting: {
      executeScript: async (opts) => {
        injected++;
        if (tabs.get(opts.target.tabId)?.status === 'loading') assert.equal(opts.injectImmediately, true);
        assert.equal(
          opts.target.tabId,
          opts.args?.[0] === 'overview' ? 11 : 10,
        );
        return [
          {
            result: {
              adapter: opts.func.name,
              platform: opts.args[0],
              accountId: 'fixture',
              posts: [],
            },
          },
        ];
      },
    },
  };
  t.after(() => {
    delete globalThis.chrome;
  });
  for (const [platform, func] of [
    ['douyin', 'readCreator'],
    ['weixin_mp', 'readWechat'],
    ['weixin_channels', 'readWechat'],
    ['x', 'readXDashboard'],
    ['youtube', 'parseChannelFeed'],
  ]) {
    assert.equal((await collectFromCreator(platform)).adapter, func);
  }
  assert.equal(removed, 6);
  redirect = true;
  await assert.rejects(collectFromCreator('weixin_channels'), /登录/);
  await assert.rejects(collectFromCreator('douyin'), /登录/);
  assert.equal(injected, 6);
  redirect = false;
  active = true;
  await collectFromCreator('x');
  assert.equal(removed, 6);
  await assert.rejects(collectFromCreator('constructor'), /未知/);
});
test('pending navigation and Studio home are not readable channel pages; timeout explains stage without URL data', async (t) => {
  const { collectFromCreator } = await import('../extensions/chrome/creator-tab.mjs');
  const tab = { id: 24, status: 'loading', url: 'about:blank', active: false,
    pendingUrl: 'https://studio.youtube.com/channel/UC' + 'a'.repeat(22) };
  let now = 0, probes = 0;
  t.mock.method(Date, 'now', () => (now += 6500));
  globalThis.chrome = {
    tabs: { create: async () => tab, get: async () => tab, remove: async () => {} },
    scripting: { executeScript: async (opts) => {
      // The login-screen check after timeout is allowed, but never a collector.
      assert.equal(opts.args, undefined);
      probes++;
      return [{ result: false }];
    } },
  };
  t.after(() => { delete globalThis.chrome; });
  await assert.rejects(collectFromCreator('youtube'), /尚未进入目标后台.*loading/);
  assert.equal(probes, 0);
  tab.url = 'https://studio.youtube.com/?private=redact-me';
  await assert.rejects(collectFromCreator('youtube'), e =>
    /停在 Studio 首页，等待进入频道页/.test(e.message) && !e.message.includes('redact-me'));
  assert.equal(probes, 1);
});
test('Channels session error opens the official login URL, focuses its window and reuses it in batch', async (t) => {
  const { collectFromCreator } =
    await import('../extensions/chrome/creator-tab.mjs');
  const tabs = new Map();
  let next = 100,
    focused = 0;
  globalThis.location = new URL(
    'https://channels.weixin.qq.com/platform/post/list',
  );
  t.after(() => {
    delete globalThis.location;
  });
  t.mock.method(globalThis, 'fetch', async (route) => {
    assert.ok(route.endsWith('/auth/auth_data'));
    return Response.json({ errCode: 300333 });
  });
  globalThis.chrome = {
    tabs: {
      create: async ({ url, active }) => {
        const tab = {
          id: ++next,
          windowId: 12,
          url,
          active,
          status: 'complete',
        };
        tabs.set(next, tab);
        return tab;
      },
      get: async (id) => tabs.get(id),
      update: async (id, args) => Object.assign(tabs.get(id), args),
      remove: async (id) => tabs.delete(id),
    },
    windows: {
      update: async (id, args) => {
        assert.equal(id, 12);
        assert.ok(args.focused);
        focused++;
      },
    },
    scripting: {
      executeScript: async ({ func, args }) => [
        { result: await func(...args) },
      ],
    },
  };
  t.after(() => {
    delete globalThis.chrome;
  });
  for (const batch of [false, true]) {
    await assert.rejects(
      collectFromCreator('weixin_channels', batch),
      (e) => e.needsLogin && /300333/.test(e.message),
    );
    assert.equal(tabs.size, 1);
    assert.equal(
      tabs.get(101).url,
      'https://channels.weixin.qq.com/login.html',
    );
    assert.equal(tabs.get(101).active, true);
  }
  assert.equal(focused, 2);
});
test('MP: bring login to foreground, probe without fetching articles, resume once, keep handed-off tab', async (t) => {
  const { collectFromCreator } =
    await import('../extensions/chrome/creator-tab.mjs');
  const url = 'https://mp.weixin.qq.com/',
    tab = { id: 5, windowId: 9, active: false, status: 'complete', url };
  let read = 0,
    probes = 0,
    focused = 0,
    removed = 0,
    closed = false,
    scenario = 'login';
  globalThis.chrome = {
    tabs: {
      query: async () => [],
      create: async () => tab,
      get: async () => {
        if (closed) throw Error('closed');
        return tab;
      },
      update: async (id, opts) => {
        assert.equal(id, 5);
        assert.equal(opts.active, true);
        if (opts.url) assert.equal(opts.url, url);
        return tab;
      },
      remove: async () => {
        removed++;
      },
    },
    windows: {
      update: async (id, opts) => {
        assert.equal(id, 9);
        assert.deepEqual(opts, { focused: true });
        focused++;
        if (scenario === 'close') closed = true;
      },
    },
    scripting: {
      executeScript: async ({ args: [platform, probe] }) => {
        assert.equal(platform, 'weixin_mp');
        if (probe) {
          probes++;
          return [{ result: { ready: true } }];
        }
        read++;
        if (scenario === 'denied')
          return [{ result: { error: '微信后台未授权本次读取。' } }];
        return [
          {
            result:
              read === 2
                ? { platform, posts: [] }
                : { needsLogin: true, error: '公众号尚未登录。' },
          },
        ];
      },
    },
  };
  t.after(() => {
    delete globalThis.chrome;
  });
  assert.equal((await collectFromCreator('weixin_mp')).platform, 'weixin_mp');
  assert.deepEqual([read, probes, focused, removed], [2, 1, 1, 0]);
  scenario = 'denied';
  await assert.rejects(collectFromCreator('weixin_mp'), /未授权/);
  assert.equal(focused, 1);
  scenario = 'batch';
  await assert.rejects(collectFromCreator('weixin_mp', true), /需要登录/);
  assert.equal(probes, 1);
  scenario = 'close';
  await assert.rejects(collectFromCreator('weixin_mp'), /已关闭/);
  assert.equal(probes, 1);
});
