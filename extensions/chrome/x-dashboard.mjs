import { readXPanelTab } from './x-panel-tab.mjs';
export const xContent =
  'https://x.com/i/account_analytics/content?type=posts&sort=date&dir=desc&days=90';
export const xOverview = 'https://x.com/i/account_analytics/overview';
// Classify the committed URL without logging query strings or account paths.
export function xContentRedirect(raw) {
  let u;
  try { u = new URL(raw); } catch { return { error: '无法确认 X 内容分析页地址。' }; }
  if (u.origin !== 'https://x.com') return { error: 'X 内容分析页已跳离 x.com，已停止读取。' };
  if (u.pathname === '/i/account_analytics/content') return null;
  if (/^\/(?:i\/flow\/login|login)(?:\/|$)/.test(u.pathname))
    return { needsLogin: true, error: 'X 已跳到登录页。' };
  if (/^\/i\/(?:premium_sign_up|verified-choose)(?:\/|$)/.test(u.pathname))
    return { error: 'X 已跳到订阅入口，请确认当前账号的分析权限。' };
  return { error: 'X 已离开内容分析页，未读取其他页面。' };
}

export async function readXContent(tabId, owner, page, previous) {
  const read = async () => (await chrome.scripting.executeScript({
    target: { tabId }, world: 'ISOLATED', injectImmediately: true,
    func: readXDashboard, args: ['content', owner ?? null, page, previous],
  }))[0]?.result;
  const attempt = async () => {
    try { return await read(); } catch (e) {
      // A full navigation can either drop the frame result or reject the injection.
      if (!/frame (?:with ID \d+ )?was removed|execution context was destroyed|document (?:was )?unloaded/i.test(e.message)) throw e;
    }
  };
  const result = await attempt();
  if (result != null) return result; // Never retry explicit access, login, or parser errors.
  if (page !== 1) return { error: 'X 翻页时读取中断；不在新页面重复翻页。' };
  // Only retry the initial, read-only pass, in the same tab on its committed content route.
  for (let i = 0; i < 8; i++) {
    await new Promise(r => setTimeout(r, 250));
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return { error: 'X 内容分析标签页已关闭。' };
    if (!tab.url || tab.url === 'about:blank') continue;
    const redirect = xContentRedirect(tab.url);
    if (redirect) return redirect;
    if (tab.pendingUrl) continue;
    return (await attempt()) ?? { error: 'X 内容分析页重读一次后仍未返回结果。' };
  }
  return { error: 'X 内容分析页仍在跳转，未重读。' };
}

// Serialized by MV3. X renders desktop and mobile copies of each row; the
// desktop cells correspond to the labelled header (mobile has a different order).
export async function readXDashboard(mode, owner, page = 1, previous = '') {
  const route = '/i/account_analytics/' + mode;
  const exact = (text) => {
    const s = text?.trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s)) return undefined;
    const n = Number(s.replaceAll(',', ''));
    return Number.isSafeInteger(n) ? n : undefined;
  };
  const names = new Map(
    Object.entries({
      impressions: '曝光',
      展示次数: '曝光',
      曝光量: '曝光',
      likes: '点赞',
      喜欢: '点赞',
      replies: '回复',
      回复: '回复',
      reposts: '转发',
      转帖: '转发',
      转发: '转发',
      bookmarks: '收藏',
      书签: '收藏',
      engagements: '互动次数',
    }),
  );
  if (page > 1) {
    const links = document.querySelectorAll(
      'li a[href^="/i/account_analytics/content/"]',
    );
    links[links.length - 1]?.closest('li')?.scrollIntoView({ block: 'end' });
    window.scrollBy(0, innerHeight);
  }
  const until = Date.now() + (page > 1 ? 3500 : 12000);
  do {
    if (location.origin !== 'https://x.com' || location.pathname !== route)
      return { error: '无法打开 X 创作者分析后台，请检查登录状态和分析权限。' };
    const profile = document.querySelector(
      'a[data-testid="AppTabBar_Profile_Link"]',
    );
    const accountId =
      profile?.origin === location.origin &&
      /^\/([a-z\d_]{1,15})$/i.exec(profile.pathname)?.[1].toLowerCase();
    if (owner && accountId && owner !== accountId)
      return { error: 'X 分析后台账号发生切换，本次未写入。' };
    const col = document.querySelector('[data-testid="primaryColumn"]');
    if (col && accountId && mode === 'overview') {
      for (const tile of col.querySelectorAll('button,[role="button"]')) {
        const label = [...tile.querySelectorAll('span,div')].find(
          (e) =>
            !e.children.length &&
            /^(verified followers|已认证关注者|认证关注者|total followers|followers|关注者总数)$/i.test(
              e.textContent.trim(),
            ),
        );
        if (!label) continue;
        // Read one accessible number per counter, not animated duplicate digits.
        const nums = [...tile.querySelectorAll('.sr-only')].map((e) =>
          exact(e.textContent),
        );
        const ratio = /verified|认证/i.test(label.textContent);
        // Some tiles render plain text instead of the accessible counter spans.
        // Accept only the complete labelled value, never an abbreviated count or a change in followers.
        const labelText = label.textContent.trim();
        const rendered = tile.innerText.trim();
        const value = rendered.startsWith(labelText) ? rendered.slice(labelText.length).trim() : '';
        const pair = ratio && /^([\d,]+)\s*\/\s*([\d,]+)$/.exec(value);
        const followers = ratio && tile.textContent.includes('/') && nums.length === 2
          ? nums[1] : !ratio && nums.length === 1 ? nums[0]
          : !nums.length && pair && exact(pair[1]) !== undefined ? exact(pair[2])
          : !nums.length && !ratio ? exact(value) : undefined;
        if (followers !== undefined) return { accountId, followers };
      }
    }
    if (col && accountId && mode === 'content') {
      const headers = [...col.querySelectorAll('span')].find(
        (e) =>
          !e.children.length &&
          names.get(e.textContent.trim().toLowerCase()) === '曝光',
      );
      const group = headers?.parentElement?.parentElement;
      const columns =
        group &&
        [...group.children].map((el) =>
          names.get(el.textContent.trim().toLowerCase()),
        );
      const posts = [],
        seen = new Set();
      if (columns?.includes('曝光'))
        for (const a of col.querySelectorAll(
          'li a[href^="/i/account_analytics/content/"]',
        )) {
          const id = /^\/i\/account_analytics\/content\/([1-9]\d{0,19})$/.exec(
            a.pathname,
          )?.[1];
          if (!id || seen.has(id) || a.origin !== location.origin) continue;
          const desktop = a.parentElement.lastElementChild,
            meta = desktop?.children[0],
            cells = desktop?.children[1]?.children;
          if (
            !meta ||
            cells?.length !== columns.length ||
            ![...meta.querySelectorAll('a')].some(
              (el) =>
                el.origin === location.origin &&
                el.pathname.toLowerCase() === '/' + accountId,
            )
          )
            continue;
          const text = meta.querySelector('[dir="auto"]')?.textContent.trim();
          const coverUrl = [...meta.querySelectorAll('video[poster],img')]
            .map((el) => el.poster || el.src)
            .find((src) =>
              /^https:\/\/pbs\.twimg\.com\/(media|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb|card_img)\//.test(
                src,
              ),
            );
          const metrics = {};
          columns.forEach((k, i) => {
            const n = exact(
              cells[i].querySelector('.sr-only')?.textContent ??
                cells[i].innerText,
            );
            if (k && n !== undefined) metrics[k] = n;
          });
          if (!text && !coverUrl) continue;
          const ms = Number(BigInt(id) >> 22n) + 1288834974657;
          posts.push({
            id,
            analyticsAvailable: true,
            title: text?.slice(0, 500) || `媒体帖 · #${id}`,
            description: text?.slice(0, 20000),
            coverUrl,
            metrics,
            publishedAt: ms <= Date.now() ? new Date(ms).toISOString() : null,
          });
          seen.add(id);
          if (posts.length === 400) break;
        }
      if (posts.length || /no posts|暂无帖子|没有帖子/i.test(col.innerText)) {
        const pageKey = posts.at(-1)?.id ?? '';
        if (page === 1 || pageKey !== previous)
          return {
            platform: 'x',
            accountId,
            posts,
            pageKey,
            more: posts.length > 0,
          };
        if (Date.now() + 350 >= until)
          return { platform: 'x', accountId, posts: [], blocked: 'visible' };
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  } while (Date.now() < until);
  return mode === 'overview'
    ? {}
    : {
        error: '已进入 X 内容分析页，' + (
          !document.querySelector('a[data-testid="AppTabBar_Profile_Link"]') ? '未等到本人账号入口。' :
          !document.querySelector('[data-testid="primaryColumn"]') ? '未等到内容面板。' :
          '没有可识别的本人帖子或数据列，请检查分析权限。'
        ),
      };
}
export async function addXOverview(result) {
  const snapshot = await readXPanelTab(xOverview, readXDashboard, ['overview', result.accountId]);
  if (snapshot?.error) throw Error(snapshot.error);
  if (
    snapshot?.accountId === result.accountId &&
    snapshot.followers !== undefined
  )
    result.followers = snapshot.followers;
}
