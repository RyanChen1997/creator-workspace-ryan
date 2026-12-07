// A sync observes today's metrics for publications in a rolling 60-day window.
// Nothing here fabricates historical snapshots or deletes older local records.
export const windowMs = 60 * 86400000;
export async function readRecent(first, next, now = Date.now()) {
  const since = now - windowMs,
    deadline = Date.now() + 60000;
  const posts = [],
    seen = new Set(),
    undated = new Set(),
    signatures = new Set();
  let page = first,
    pages = 0,
    reason = 'end',
    latest = null,
    lastNonemptyPage = 0;
  for (;;) {
    if (page?.error || !Array.isArray(page?.posts))
      throw Error(
        `列表第 ${pages + 1} 页读取失败（之前已读 ${pages} 页、${posts.length} 条近期投稿）：${page?.error || '投稿分页格式变化'}`,
      );
    if (page.accountId !== first.accountId || page.platform !== first.platform)
      throw Error('翻页期间账号或平台发生切换，未写入本轮数据。');
    pages++;
    if (page.posts.length) lastNonemptyPage = pages;
    const dates = page.posts.map((p) => Date.parse(p.publishedAt));
    for (const ts of dates)
      if (Number.isFinite(ts) && ts <= now && (latest === null || ts > latest))
        latest = ts;
    for (const [i, p] of page.posts.entries()) {
      if (seen.has(p.id)) {
        // The feed has exact timestamps, Studio can add counters missing there.
        if (page.platform === 'youtube') {
          const previous = posts.find((item) => item.id === p.id);
          if (previous)
            previous.metrics = { ...p.metrics, ...previous.metrics };
        }
        continue;
      }
      if (!Number.isFinite(dates[i]) || dates[i] > now) {
        undated.add(p.id);
        continue;
      }
      undated.delete(p.id);
      seen.add(p.id);
      if (dates[i] < since) continue;
      if (posts.length === 400) {
        reason = 'limit';
        break;
      }
      posts.push({
        ...p,
        description:
          typeof p.description === 'string'
            ? p.description.slice(0, 4000)
            : null,
      });
    }
    if (reason === 'limit') break;
    if (page.blocked) {
      reason = page.blocked;
      break;
    }
    // The X content query explicitly requests date-descending order; stop on a
    // mixed boundary page only if the observed order agrees (not a pinned row).
    if (
      page.platform === 'x' &&
      dates.length &&
      dates.at(-1) < since &&
      dates.every((d, i) => Number.isFinite(d) && (!i || d <= dates[i - 1]))
    ) {
      reason = 'cutoff';
      break;
    }
    // A terminal flag on a replayed page does not prove that the inventory ended.
    // YouTube's first page is Atom; its first Studio page may legitimately match it.
    const source =
      page.platform === 'youtube' && pages === 1 ? 'feed:' : 'list:';
    const key = page.pageKey || page.posts.map((p) => p.id).join('|');
    if (key && signatures.has(source + key)) {
      reason = 'stalled';
      break;
    }
    signatures.add(source + key);
    if (!page.more) break;
    if (
      page.ordered !== false &&
      dates.length &&
      dates.every((d) => d < since)
    ) {
      reason = 'cutoff';
      break;
    }
    if (pages >= 24 || posts.length >= 400 || Date.now() >= deadline) {
      reason = 'limit';
      break;
    }
    if (!next) {
      reason = 'source';
      break;
    }
    try {
      page = await next(pages + 1, page);
    } catch (e) {
      throw Object.assign(
        Error(
          `列表第 ${pages + 1} 页读取失败（之前已读 ${pages} 页、${posts.length} 条近期投稿）：${e.message}`,
        ),
        { code: e.code, needsLogin: e.needsLogin === true },
      );
    }
  }
  return {
    ...first,
    posts,
    coverage: {
      days: 60,
      pages,
      lastNonemptyPage,
      reason,
      unknown: undated.size,
      latest: latest === null ? null : new Date(latest).toISOString(),
    },
  };
}
