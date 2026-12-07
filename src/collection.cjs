'use strict';
// Main-process storage boundary for future read-only collectors. No renderer IPC or network listener.
const { platforms } = require('./store.cjs');
const hasText = (v) => typeof v === 'string' && v.trim().length > 0;
const iso = (v) =>
  hasText(v) && /^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v));
function saveCapture(db, input) {
  const { platform, accountId, day, at, followers, posts = [] } = input;
  if (
    !platforms.some((p) => p.id === platform) ||
    !hasText(accountId) ||
    !iso(at) ||
    !Array.isArray(posts)
  )
    throw Error('无效采集批次');
  const timestamp = new Date(at).toISOString();
  if (
    followers !== undefined &&
    (!Number.isSafeInteger(followers) ||
      followers < 0 ||
      typeof day !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day)
  )
    throw Error('无效粉丝快照');
  const addPost = db.prepare(
    `INSERT INTO posts(platform,post_id,account_id,title,description,published_at,url,cover_file) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(platform,post_id) DO UPDATE SET account_id=excluded.account_id,title=excluded.title,description=COALESCE(excluded.description,description),published_at=COALESCE(excluded.published_at,published_at),url=COALESCE(excluded.url,url),cover_file=COALESCE(excluded.cover_file,cover_file)`,
  );
  const addMetrics = db.prepare(
    'INSERT OR REPLACE INTO post_snapshots VALUES(?,?,?,?)',
  );
  db.exec('BEGIN IMMEDIATE');
  try {
    if (followers !== undefined)
      db.prepare(
        'INSERT INTO follower_snapshots VALUES(?,?,?,?,?) ON CONFLICT(platform,account_id,day) DO UPDATE SET captured_at=excluded.captured_at, followers=excluded.followers WHERE excluded.captured_at >= follower_snapshots.captured_at',
      ).run(platform, accountId, day, timestamp, followers);
    // Optional additive v1 table; old/read-only workspaces need no migration to open.
    let putDetail;
    if (posts.some((p) => Object.keys(p.detailMetrics ?? {}).length)) {
      db.exec(
        'CREATE TABLE IF NOT EXISTS latest_work_details(platform TEXT NOT NULL,account_id TEXT NOT NULL,post_id TEXT NOT NULL,captured_at TEXT NOT NULL,metrics_json TEXT NOT NULL,PRIMARY KEY(platform,account_id,post_id))',
      );
      putDetail = db.prepare(
        'INSERT INTO latest_work_details VALUES(?,?,?,?,?) ON CONFLICT(platform,account_id,post_id) DO UPDATE SET captured_at=excluded.captured_at,metrics_json=excluded.metrics_json WHERE excluded.captured_at>=latest_work_details.captured_at',
      );
    }
    for (const post of posts) {
      if (!hasText(post.id) || typeof post.title !== 'string')
        throw Error('投稿缺少 ID 或标题');
      addPost.run(
        platform,
        post.id,
        accountId,
        post.title,
        post.description ?? null,
        post.publishedAt ?? null,
        post.url ?? null,
        post.coverFile ?? null,
      );
      if (post.metrics !== undefined) {
        const m = post.metrics;
        if (
          !m ||
          Array.isArray(m) ||
          typeof m !== 'object' ||
          !Object.entries(m).every(
            ([k, v]) =>
              hasText(k) && (typeof v === 'string' || Number.isFinite(v)),
          )
        )
          throw Error('无效投稿指标');
        addMetrics.run(platform, post.id, timestamp, JSON.stringify(m));
        if (Object.keys(post.detailMetrics ?? {}).length)
          putDetail.run(
            platform,
            accountId,
            post.id,
            timestamp,
            JSON.stringify(post.detailMetrics),
          );
      }
    }
    db.prepare(
      'INSERT INTO sync_state VALUES(?,?,?,?,?) ON CONFLICT(platform,account_id) DO UPDATE SET attempted_at=excluded.attempted_at,succeeded_at=COALESCE(excluded.succeeded_at,sync_state.succeeded_at),error=excluded.error',
    ).run(
      platform,
      accountId,
      timestamp,
      input.partialWarning ? null : timestamp,
      input.partialWarning || null,
    );
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
module.exports = { saveCapture };
