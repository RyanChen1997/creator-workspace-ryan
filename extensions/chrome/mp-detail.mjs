import { detailPass, readDetailTab } from './detail-pass.mjs';
// Same authenticated dashboard tab. No credentials, response bodies or session URLs leave it.
export async function readMpArticle(
  owner,
  id,
  publishedAt,
  rendered = false,
  expectedTitle = '',
) {
  const who = () => window.wx?.data?.user_name || window.wx?.data?.userName;
  if (location.origin !== 'https://mp.weixin.qq.com')
    return { stop: 'unavailable' };
  if (!who()) return { stop: 'unavailable', hint: 'owner_unconfirmed' };
  if (who() !== owner) return { changed: true };
  const [account, mid, idx] = id.split(':');
  if (
    account !== owner ||
    !/^\d+$/.test(mid) ||
    !/^\d+$/.test(idx) ||
    !Number.isFinite(Date.parse(publishedAt))
  )
    return {};
  const token =
    window.wx?.data?.t ?? new URL(location.href).searchParams.get('token');
  if (!/^[1-9]\d*$/.test(token))
    return { stop: 'unavailable', hint: 'session_unavailable' };
  const msgid = `${mid}_${idx}`,
    date = new Date(Date.parse(publishedAt) + 8 * 3600000)
      .toISOString()
      .slice(0, 10);
  const q = new URLSearchParams({
    action: 'detailpage',
    type: 'int',
    publish_date: date,
    msgid,
    token,
    lang: 'zh_CN',
  });
  const url = '/misc/appmsganalysis?' + q;
  if (
    rendered &&
    (location.pathname !== '/misc/appmsganalysis' ||
      new URL(location.href).searchParams.get('msgid') !== msgid)
  )
    return {};
  const payloads = [];
  if (!rendered) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    }).catch(() => null);
    if (!res) return { stop: 'unavailable', hint: 'detail_request_failed' };
    if (!res.ok)
      return {
        stop: [403, 429].includes(res.status) ? 'limited' : 'unavailable',
        code: res.status,
      };
    const html = await res.text();
    if (who() !== owner) return { changed: true };
    // mass_detail_new: wx.cgiData is a JS literal with unquoted keys. Its
    // articleData property is a standalone JSON line. Never evaluate page JS.
    for (const script of html.matchAll(
      /<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi,
    )) {
      const line =
        /^\s*(?:window\.)?wx\.cgiData\s*=\s*\{\s*(?:(?:trendSource|trendBroadcastVal|needScrollPart)\s*:\s*''\s*,\s*)*articleData\s*:\s*(\{[^\r\n]*\})[ \t]*,?[ \t]*\r?$/m.exec(
          script[1],
        );
      if (!line) continue;
      try {
        payloads.push({ articleData: JSON.parse(line[1]) });
      } catch {
        /* Not literal JSON. */
      }
    }
    for (const match of html.matchAll(
      /\b(?:window\.)?wx\.cgiData\s*=\s*(\{[\s\S]*?\})\s*;/g,
    )) {
      try {
        payloads.push(JSON.parse(match[1]));
      } catch {
        /* Let the dashboard parse its own bootstrap data below. */
      }
    }
  } else {
    payloads.push(window.wx?.cgiData, window.cgiData);
  }
  const obj = (v) => {
    if (typeof v !== 'string') return v;
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  };
  let mismatch = false;
  for (const payload of payloads) {
    const d = obj(payload?.articleData);
    if (!d) continue;
    if (
      d.msgid !== msgid ||
      (d.publish_date != null && d.publish_date !== date) ||
      (expectedTitle &&
        typeof d.title === 'string' &&
        d.title.trim().slice(0, 500) !== expectedTitle)
    ) {
      if (d.msgid != null) mismatch = true;
      continue;
    }
    if (!obj(d.article_data_new)) continue;
    const m = {};
    const counts = (source, names) => {
      for (const [k, label] of Object.entries(names)) {
        let n = source?.[k];
        if (typeof n === 'string' && /^\d+$/.test(n)) n = Number(n);
        if (Number.isSafeInteger(n) && n >= 0) m[label] = n;
      }
    };
    counts(obj(d.article_data_new), {
      read_pv: '阅读次数',
      read_uv: '阅读人数',
      like_cnt: '点赞',
      share_pv: '分享次数',
      share_uv: '分享人数',
      zaikan_cnt: '在看',
      comment_cnt: '评论',
      follow_after_read_uv: '阅读后关注人数',
    });
    counts(obj(d.subs_transform), {
      send_uv: '订阅送达人数',
      read_pv: '订阅阅读次数',
      fans_share_pv: '粉丝分享次数',
      read_in_share_scene_pv: '分享带来阅读次数',
    });
    counts(obj(d.recommend_transform), {
      expose_pv: '推荐曝光次数',
      read_pv: '推荐阅读次数',
      follow_after_read_uv: '推荐阅读后关注人数',
    });
    // In the verified new article dashboard these two raw fields are seconds
    // and a 0..1 fraction. Mirror the UI precision; don't assume units on older schemas.
    const article = obj(d.article_data_new),
      ratio = article.finished_read_pv_ratio,
      time = article.avg_article_read_time;
    if (
      typeof ratio === 'string' &&
      /^\d{1,3}(?:\.\d{1,3})?%$/.test(ratio) &&
      parseFloat(ratio) <= 100
    )
      m['读完率'] = ratio;
    if (
      typeof time === 'string' &&
      /^\d{1,6}(?:\.\d{1,3})?(秒|分钟)$/.test(time)
    )
      m['平均阅读时长'] = time;
    if (
      d.is_new_data === 1 &&
      d.item_show_type === 0 &&
      d.publish_date === date
    ) {
      if (Number.isFinite(ratio) && ratio >= 0 && ratio <= 1)
        m['读完率'] = `${Math.round(ratio * 100)}%`;
      if (Number.isFinite(time) && time >= 0 && time <= 86400)
        m['平均阅读时长'] = `${Number((time / 60).toFixed(2))}分钟`;
    }
    if (Object.keys(m).length) return { metrics: m };
  }
  if (mismatch) return {}; // Never attribute another article's metrics on a matching-looking route.
  if (!rendered) return { needsPage: true };
  // Fall back only on a dedicated same-account article detail page with BOTH
  // the target msgid and the visible article title, not an account summary.
  const names = {
    阅读次数: '阅读次数',
    阅读人数: '阅读人数',
    分享次数: '分享次数',
    分享人数: '分享人数',
    阅读后关注人数: '阅读后关注人数',
    推荐曝光次数: '推荐曝光次数',
    在看: '在看',
    点赞: '点赞',
    评论: '评论',
    读完率: '读完率',
    平均阅读时长: '平均阅读时长',
  };
  const until = Date.now() + 3000;
  do {
    if (who() !== owner) return { changed: true };
    if (new URL(location.href).searchParams.get('msgid') !== msgid) return {};
    const leaves = [
      ...document.querySelectorAll('h1,h2,h3,div,span,p,dt,dd,strong'),
    ].filter((e) => !e.childElementCount && e.getClientRects().length);
    const m = {};
    if (
      expectedTitle &&
      leaves.some((e) => e.textContent.trim() === expectedTitle)
    )
      for (const e of leaves) {
        const label = e.textContent.trim();
        if (!Object.hasOwn(names, label)) continue;
        for (
          let tile = e.parentElement, depth = 0;
          tile && depth < 3;
          tile = tile.parentElement, depth++
        ) {
          const lines = tile.innerText
            .trim()
            .split(/\n+/)
            .map((s) => s.trim());
          if (lines.length > 2) break;
          if (lines.length !== 2 || !lines.includes(label)) continue;
          const v = lines.find((s) => s !== label) ?? '';
          if (label === '读完率') {
            if (/^\d{1,3}(?:\.\d+)?%$/.test(v) && parseFloat(v) <= 100)
              m[label] = v;
          } else if (label === '平均阅读时长') {
            if (/^\d{1,6}(?:\.\d+)?(?:秒|分钟)$/.test(v)) m[label] = v;
          } else if (
            /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(v) &&
            Number.isSafeInteger(Number(v.replaceAll(',', '')))
          )
            m[label] = Number(v.replaceAll(',', ''));
          break;
        }
      }
    if (Object.keys(m).length) return { metrics: m };
    await new Promise((r) => setTimeout(r, 250));
  } while (Date.now() < until);
  return {};
}
export function enrichMp(data, tabId) {
  return detailPass(data, async (p) => {
    const args = [data.accountId, p.id, p.publishedAt];
    const raw = (
      await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: readMpArticle,
        args: [...args, false, p.title],
      })
    )[0]?.result;
    if (!raw?.needsPage) return raw;
    // Use the home tab's own session URL for this temporary, first-party tab.
    // No URL/token is logged, persisted, or sent to Electron.
    const home = await chrome.tabs.get(tabId),
      u = new URL(home.url);
    if (u.origin !== 'https://mp.weixin.qq.com') return { stop: 'unavailable' };
    const token = u.searchParams.get('token');
    if (!/^[1-9]\d*$/.test(token ?? ''))
      return { stop: 'unavailable', hint: 'session_unavailable' };
    const [, mid, idx] = p.id.split(':');
    const q = new URLSearchParams({
      action: 'detailpage',
      type: 'int',
      msgid: `${mid}_${idx}`,
      publish_date: new Date(Date.parse(p.publishedAt) + 8 * 3600000)
        .toISOString()
        .slice(0, 10),
      lang: 'zh_CN',
      token,
    });
    return readDetailTab(
      'https://mp.weixin.qq.com/misc/appmsganalysis?' + q,
      readMpArticle,
      [...args, true, p.title],
      'MAIN',
    );
  });
}
