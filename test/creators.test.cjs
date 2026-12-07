'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { persistPlatform, coverUrl } = require('../src/bili-sync.cjs'),
  { platformPosts } = require('../src/store.cjs'),
  W = require('../src/workspace.cjs');
const red = 'a'.repeat(24),
  note = 'b'.repeat(24),
  aweme = '7491234567891234567';
function xhs(route) {
  if (route.endsWith('/user/info')) return { data: { userId: red } };
  if (route.endsWith('personal_info')) return { data: { fans_count: 24 } };
  return {
    data: {
      note_infos: [
        {
          id: note,
          title: '测试笔记',
          post_time: 1740000000000,
          cover_url: 'https://sns-webpic.xhscdn.com/test.jpg',
          audit_status: 1,
          read_count: 10,
          imp_count: 23,
          like_count: 0,
          coverClickRate: 0.191,
          view_time_avg: 13,
        },
        { id: 'c'.repeat(24), title: '审核稿', audit_status: 2 },
      ],
    },
  };
}
function dy(route) {
  if (route.includes('user/info'))
    return { status_code: 0, user_info: { uid: '123456', follower_count: 0 } };
  return {
    status_code: 0,
    aweme_list: [
      {
        aweme_id: aweme,
        author: { uid: '123456' },
        desc: '抖音投稿',
        public_time: 1740000000,
        statistics: { play_count: 8, collect_count: 0, comment_count: null },
        video: { cover: { url_list: ['https://p1.douyinpic.com/cover.jpg'] } },
      },
      { aweme_id: '99999', status: { in_reviewing: true } },
      { author: { uid: '9876' }, desc: '其他账号' },
    ],
  };
}
for (const [id, source, pk] of [
  ['xiaohongshu', xhs, note],
  ['douyin', dy, aweme],
])
  test(
    id + ' identity → filtered list → SQLite + cover; no local work required',
    async (t) => {
      const { readCreator } = await import(
        '../extensions/chrome/creator-read.mjs'
      );
      const capture = await readCreator(id, source);
      assert.equal(capture.posts.length, 1);
      assert.equal(capture.posts[0].id, pk);
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'creator-platform-')),
        ws = W.init(root);
      t.after(() => {
        ws.db.close();
        fs.rmSync(root, { recursive: true, force: true });
      });
      const result = await persistPlatform(
        ws,
        id,
        capture,
        () => true,
        async () => ({ ext: 'png', b: Buffer.from('temporary fixture') }),
      );
      assert.equal(result.count, 1);
      assert.equal(result.missing, 0);
      const post = platformPosts(ws.db, id).posts[0];
      assert.ok(post.cover_file);
      assert.equal(post.platform, id);
      assert.equal(post.post_id, pk);
      assert.equal(platformPosts(ws.db, 'bilibili').total, 0);
      if (id === 'xiaohongshu') {
        assert.equal(post.metrics['封面点击率'], '19.1%');
        assert.equal(post.metrics['平均观看时长'], '13秒');
        assert.equal(post.metrics['点赞'], 0);
      } else {
        assert.deepEqual(post.metrics, { 播放: 8, 收藏: 0 });
        assert.equal(result.followers, 0);
      }
      await assert.rejects(
        () =>
          persistPlatform(
            ws,
            id === 'douyin' ? 'xiaohongshu' : 'douyin',
            capture,
            () => true,
          ),
        /其他平台/,
      );
    },
  );
test('unrecognized response, missing identity, login, and mid-sync account changes fail closed', async () => {
  const { readCreator } = await import('../extensions/chrome/creator-read.mjs');
  await assert.rejects(
    () => readCreator('douyin', () => ({ status_code: 8 })),
    /账号/,
  );
  await assert.rejects(
    () => readCreator('douyin', () => ({ user_info: { uid: Number(aweme) } })),
    /账号 ID/,
  );
  await assert.rejects(
    () =>
      readCreator('xiaohongshu', (u) =>
        u.includes('/note/') ? { data: {} } : xhs(u),
      ),
    /列表格式/,
  );
  let user = 0;
  await assert.rejects(
    () =>
      readCreator('xiaohongshu', (u) =>
        u.endsWith('/user/info') && user++
          ? { data: { userId: note } }
          : xhs(u),
      ),
    /账号发生切换/,
  );
  assert.equal(coverUrl('http://127.0.0.1/secret', 'douyin'), null);
  assert.equal(
    coverUrl('https://cdn.xhscdn.com.example.com/file', 'xiaohongshu'),
    null,
  );
});
