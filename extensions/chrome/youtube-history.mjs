// Studio's content list exposes page navigation; the public Atom feed does not.
// Only follow the native Next button. Never export a draft/private row or use an upload date as publication time.
export async function readStudioPage(channel, advance, previous) {
  const owned = () =>
    location.origin === 'https://studio.youtube.com' &&
    location.pathname === `/channel/${channel}/videos/upload`;
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const next = () =>
    document.querySelector(
      'ytcp-table-footer #navigate-after, ytcp-icon-button#navigate-after',
    );
  const disabled = (b) =>
    !b ||
    b.hasAttribute('disabled') ||
    b.getAttribute('aria-disabled') === 'true';
  const partial = () => ({
    platform: 'youtube',
    accountId: channel,
    posts: [],
    blocked: 'source',
  });
  if (!owned()) return { error: 'YouTube Studio 频道或页面发生切换。' };
  if (advance) {
    const btn = next();
    if (disabled(btn)) return partial();
    btn.click();
  }
  const end = Date.now() + 6000;
  do {
    if (!owned()) return { error: 'YouTube Studio 频道或页面发生切换。' };
    const rows = [...document.querySelectorAll('ytcp-video-row')];
    const key = rows
      .map((r) => r.querySelector('a[href*="/video/"]')?.pathname ?? '')
      .join('|');
    if (rows.length && key && (!advance || key !== previous)) {
      const posts = [];
      for (const row of rows) {
        if (
          !/^(Public|公开|公開)$/i.test(
            row
              .querySelector('.tablecell-visibility .label-span')
              ?.textContent.trim() ?? '',
          )
        )
          continue;
        const cell = row.querySelector('.tablecell-date');
        if (
          !/^(Published|已发布|已發布|已公開)$/i.test(
            cell?.querySelector('.cell-description')?.textContent.trim() ?? '',
          )
        )
          continue;
        const a = row.querySelector('a[href*="/video/"]'),
          id = /^\/video\/([\w-]{11})\//.exec(a?.pathname ?? '')?.[1];
        const title = row.querySelector('#video-title')?.textContent.trim();
        if (!id || !title) continue;
        const raw = cell.innerText
          .split('\n')
          .map((s) => s.trim())
          .find((s) => /\d{4}/.test(s));
        const date =
          raw &&
          (/^\d{4}年\d{1,2}月\d{1,2}日$/.test(raw)
            ? Date.parse(
                raw.replace('年', '/').replace('月', '/').replace('日', ''),
              )
            : /^(?:[A-Za-z]{3,9} \d{1,2}, \d{4}|\d{4}-\d\d-\d\d)$/.test(raw)
              ? Date.parse(raw)
              : NaN);
        const counts = {};
        for (const [selector, label] of [
          ['.tablecell-views', '播放'],
          ['.tablecell-comments', '评论'],
        ]) {
          const raw = row.querySelector(selector)?.textContent.trim();
          if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw ?? '')) continue;
          const n = Number(raw.replaceAll(',', ''));
          if (Number.isSafeInteger(n)) counts[label] = n;
        }
        posts.push({
          id,
          title: title.slice(0, 500),
          publishedAt: Number.isFinite(date)
            ? new Date(date).toISOString()
            : null,
          metrics: counts,
          coverUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        });
      }
      const more = !disabled(next());
      return {
        platform: 'youtube',
        accountId: channel,
        posts,
        pageKey: key,
        more,
        blocked: next() ? undefined : 'source',
      };
    }
    await pause(300);
  } while (Date.now() < end);
  return partial();
}
export async function studioHistoryPage(tabId, channel, page, previous) {
  if (page === 2) {
    const url = `https://studio.youtube.com/channel/${channel}/videos/upload`;
    await chrome.tabs.update(tabId, { url });
    let ready = false;
    const end = Date.now() + 10000;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, 250));
      const t = await chrome.tabs.get(tabId);
      if (t.url?.split(/[?#]/)[0] === url) {
        ready = true;
        break;
      }
    }
    if (!ready)
      return {
        platform: 'youtube',
        accountId: channel,
        posts: [],
        blocked: 'source',
      };
  }
  return (
    await chrome.scripting.executeScript({
      target: { tabId },
      injectImmediately: true,
      func: readStudioPage,
      args: [channel, page > 2, previous.pageKey ?? ''],
    })
  )[0]?.result;
}
