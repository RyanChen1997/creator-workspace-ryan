'use strict';
const { DatabaseSync } = require('node:sqlite');
const platforms = [
  ['bilibili', 'B 站', 'B站', 'bilibili.svg'],
  ['xiaohongshu', '小红书', '小红书', 'xiaohongshu.svg'],
  ['douyin', '抖音', '抖音', 'douyin.svg'],
  ['weixin_channels', '视频号', '视频号', 'channels.png'],
  ['weixin_mp', '公众号', '公众号', 'official-account.png'],
  ['x', 'X', 'X', 'x.svg'],
  ['youtube', 'YouTube', 'YouTube', 'youtube.svg'],
].map(([id, name, file, logo]) => ({ id, name, file, logo }));
const schema = `
CREATE TABLE follower_snapshots(platform TEXT NOT NULL, account_id TEXT NOT NULL, day TEXT NOT NULL, captured_at TEXT NOT NULL, followers INTEGER NOT NULL CHECK(followers>=0), PRIMARY KEY(platform,account_id,day));
CREATE TABLE posts(platform TEXT NOT NULL, post_id TEXT NOT NULL, account_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT, published_at TEXT, url TEXT, cover_file TEXT, PRIMARY KEY(platform,post_id));
CREATE TABLE post_snapshots(platform TEXT NOT NULL, post_id TEXT NOT NULL, captured_at TEXT NOT NULL, metrics_json TEXT NOT NULL CHECK(json_valid(metrics_json)), PRIMARY KEY(platform,post_id,captured_at), FOREIGN KEY(platform,post_id) REFERENCES posts(platform,post_id));
CREATE TABLE sync_state(platform TEXT NOT NULL, account_id TEXT NOT NULL, attempted_at TEXT, succeeded_at TEXT, error TEXT, PRIMARY KEY(platform,account_id));
PRAGMA user_version=1;`;
function database(file, create = false) {
  const db = new DatabaseSync(file, { readOnly: !create });
  try {
    if (create) db.exec(`BEGIN;${schema}COMMIT;`);
    if (db.prepare('PRAGMA user_version').get().user_version !== 1)
      throw Error('不支持此平台数据库版本');
    db.exec('PRAGMA trusted_schema=OFF');
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}
// A period compares calendar days, not row positions. Only sum a change if every participating account has the baseline.
function shift(day, n) {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function overview(db) {
  const last = db
    .prepare(
      'SELECT MAX(day) AS day, MAX(captured_at) AS at FROM follower_snapshots',
    )
    .get();
  const rows = last.day
    ? db
        .prepare(`SELECT * FROM follower_snapshots WHERE day>=? ORDER BY day`)
        .all(shift(last.day, -30))
    : [];
  const accounts = db
    .prepare('SELECT DISTINCT platform,account_id FROM follower_snapshots')
    .all();
  const byKey = new Map(
    rows.map((r) => [
      JSON.stringify([r.platform, r.account_id, r.day]),
      r.followers,
    ]),
  );
  function value(group, d) {
    if (!group.length || !d) return null;
    let total = 0;
    for (const a of group) {
      const v = byKey.get(JSON.stringify([a.platform, a.account_id, d]));
      if (v == null) return null;
      total += v;
    }
    return total;
  }
  function stats(group) {
    const now = value(group, last.day);
    const changes = {};
    for (const n of [7, 15, 30]) {
      const old = last.day ? value(group, shift(last.day, -n)) : null;
      changes[n] = old == null || now == null ? null : now - old;
    }
    return { followers: now, changes, accounts: group.length };
  }
  const counts = new Map(
    db
      .prepare('SELECT platform, COUNT(*) AS n FROM posts GROUP BY platform')
      .all()
      .map((r) => [r.platform, r.n]),
  );
  return {
    day: last.day,
    at: last.at,
    lastSyncAt: db
      .prepare('SELECT MAX(succeeded_at) AS at FROM sync_state')
      .get().at,
    ...stats(accounts),
    platforms: platforms.map((p) => ({
      ...p,
      postCount: counts.get(p.id) ?? 0,
      ...stats(accounts.filter((a) => a.platform === p.id)),
    })),
    trend: last.day
      ? Array.from({ length: 31 }, (_, i) => {
          const day = shift(last.day, i - 30);
          return { day, value: value(accounts, day) };
        })
      : [],
  };
}
function detailReader(db) {
  return db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='latest_work_details'",
    )
    .get()
    ? db.prepare(
        'SELECT captured_at,metrics_json FROM latest_work_details WHERE platform=? AND account_id=? AND post_id=?',
      )
    : null;
}
function withDetail(post, reader) {
  const detail = reader?.get(post.platform, post.account_id, post.post_id);
  return detail
    ? {
        ...post,
        detailAt: detail.captured_at,
        metrics: { ...decodeMetrics(detail.metrics_json), ...post.metrics },
      }
    : post;
}
function record(db, platform, id) {
  const post = db
    .prepare('SELECT * FROM posts WHERE platform=? AND post_id=?')
    .get(platform, id);
  if (!post) return null;
  const snap = db
    .prepare(
      'SELECT captured_at,metrics_json FROM post_snapshots WHERE platform=? AND post_id=? ORDER BY captured_at DESC LIMIT 1',
    )
    .get(platform, id);
  return withDetail(
    {
      ...post,
      at: snap?.captured_at,
      metrics: decodeMetrics(snap?.metrics_json),
    },
    detailReader(db),
  );
}
function decodeMetrics(raw) {
  let metrics = raw ? JSON.parse(raw) : {};
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics))
    metrics = {};
  return Object.fromEntries(
    Object.entries(metrics).filter(([, v]) =>
      ['number', 'string'].includes(typeof v),
    ),
  );
}
// Browse the platform inventory independently of works and their YAML links.
function platformPosts(db, id, page = 0) {
  if (
    !platforms.some((p) => p.id === id) ||
    !Number.isSafeInteger(page) ||
    page < 0
  )
    throw Error('无效的平台或页码');
  const total = db
    .prepare('SELECT COUNT(*) AS n FROM posts WHERE platform=?')
    .get(id).n;
  const size = 24;
  page = Math.min(page, Math.max(0, Math.ceil(total / size) - 1));
  const rows = db
    .prepare(
      `SELECT p.*,s.captured_at AS at,s.metrics_json FROM posts p LEFT JOIN post_snapshots s ON s.rowid=(SELECT x.rowid FROM post_snapshots x WHERE x.platform=p.platform AND x.post_id=p.post_id ORDER BY x.captured_at DESC LIMIT 1) WHERE p.platform=? ORDER BY p.published_at DESC,p.rowid ASC LIMIT ? OFFSET ?`,
    )
    .all(id, size, page * size);
  const details = detailReader(db);
  return {
    total,
    page,
    size,
    posts: rows.map(({ metrics_json, ...post }) =>
      withDetail({ ...post, metrics: decodeMetrics(metrics_json) }, details),
    ),
  };
}
module.exports = { database, overview, platforms, record, platformPosts };
