import { detailPass } from './detail-pass.mjs';
import { readXPanelTab } from './x-panel-tab.mjs';
// Optional, owner-visible detail. Public timeline views and panel impressions are separate fields.
export async function readXPanel(account, id) {
  const names = new Map(
    Object.entries({
      impressions: '曝光',
      likes: '点赞',
      replies: '回复',
      reposts: '转发',
      喜欢: '点赞',
      回复: '回复',
      转帖: '转发',
      收藏: '收藏',
      书签: '收藏',
      分享: '分享',
      互动率: '互动率',
      新增关注: '新增关注',
      媒体观看次数: '媒体观看次数',
      'engagement rate': '互动率',
      'media views': '媒体观看次数',
      bookmarks: '收藏',
      shares: '分享',
      quotes: '引用',
      引用: '引用',
      'video views': '视频观看次数',
      'unique media views': '独立媒体观看人数',
      'unique video views': '独立视频观看人数',
      'new follows': '新增关注',
      曝光次数: '曝光',
      曝光量: '曝光',
      展示次数: '曝光',
      展示量: '曝光',
      engagements: '互动次数',
      互动次数: '互动次数',
      'detail expands': '详情展开',
      详情展开次数: '详情展开',
      'profile visits': '主页访问',
      个人资料访问次数: '主页访问',
      'link clicks': '链接点击',
      链接点击次数: '链接点击',
    }),
  );
  const expected = `/i/account_analytics/content/${id}`;
  const until = Date.now() + 12000;
  do {
    if (
      location.origin !== 'https://x.com' ||
      location.pathname.toLowerCase() !== expected
    )
      return {};
    const self = document.querySelector(
      'a[data-testid="AppTabBar_Profile_Link"]',
    );
    if (
      self &&
      (self.origin !== location.origin ||
        self.pathname.toLowerCase() !== '/' + account)
    )
      return { changed: true };
    if (self) {
      const scope =
        document.querySelector('[role="dialog"]') ??
        document.querySelector('[data-testid="primaryColumn"]');
      if (scope) {
        const metrics = {};
        for (const el of scope.querySelectorAll('p, span, dt, div')) {
          if (
            el.childElementCount ||
            el.closest('article,[data-testid="tweet"]')
          )
            continue;
          const label = el.textContent.trim(),
            key = names.get(label.toLowerCase());
          if (!key) continue;
          // Insist on a single label/value pair in the same rendered tile; do not
          // pair a label with the next metric in a flattened panel or guess a rounded value.
          let tile = el.parentElement;
          for (
            let depth = 0;
            tile && tile !== scope && depth < 4;
            depth++, tile = tile.parentElement
          ) {
            const lines = tile.innerText
              .trim()
              .split(/\n+/)
              .map((s) => s.trim())
              .filter(Boolean);
            if (lines.length > 2) break;
            if (lines.length !== 2 || !lines.includes(label)) continue;
            const value = lines.find((s) => s !== label);
            if (key === '互动率') {
              if (/^\d{1,6}(?:\.\d{1,3})?%$/.test(value ?? ''))
                metrics[key] = value;
            } else if (/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value ?? '')) {
              const n = Number(value.replaceAll(',', ''));
              if (Number.isSafeInteger(n)) metrics[key] = n;
            }
            break;
          }
        }
        if (Object.keys(metrics).length) return { metrics };
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  } while (Date.now() < until);
  return { stop: 'unavailable', hint: 'x_panel_unreadable' };
}
export async function enrichXAnalytics(data, onProgress) {
  const owner = data.accountId;
  if (!/^[a-z0-9_]{1,15}$/.test(owner ?? '') || !Array.isArray(data.posts))
    return;
  return detailPass(
    data,
    (p) =>
      readXPanelTab(
        `https://x.com/i/account_analytics/content/${p.id}`,
        readXPanel,
        [owner, p.id],
      ),
    {
      onProgress,
      eligible: (p) =>
        p.analyticsAvailable === true && /^[1-9]\d{0,19}$/.test(p.id),
    },
  );
}
