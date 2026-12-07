// Bounded, serial enrichment after the full listing. Store only the last attempted
// post ID, never cookies/tokens. A slow recent post must not starve older pages.
export async function detailPass(
  data,
  read,
  {
    now = Date.now,
    budget = 60000,
    storage = globalThis.chrome?.storage?.local,
    eligible = () => true,
    onProgress,
  } = {},
) {
  const candidates = data.posts.filter(eligible),
    key = `detail.after:${data.platform}:${data.accountId}`;
  const after = storage && (await storage.get(key))[key];
  const offset =
    (candidates.findIndex((p) => p.id === after) + 1) %
    (candidates.length || 1);
  let attempted = 0,
    reason = 'done',
    last,
    code,
    stopHint;
  let end = now() + budget;
  for (let i = 0; i < candidates.length; i++) {
    if (now() >= end) {
      if (!onProgress || !attempted) {
        reason = 'budget';
        break;
      }
      // Continue the same list at i, not a fresh sync from page one.
      if (storage && last) await storage.set({ [key]: last });
      end = now() + budget;
    }
    const p = candidates[(offset + i) % candidates.length];
    last = p.id;
    attempted++;
    let r;
    try {
      r = await read(p);
    } catch (e) {
      if (e.code === 401 || e.code === -101 || e.needsLogin) throw e;
      if (Number.isSafeInteger(e.code)) code = e.code;
      reason = [403, 412, 429, -403, -412, -352, -509].includes(e.code)
        ? 'limited'
        : 'unavailable';
      break;
    }
    if (r?.changed) throw Error('读取详情期间账号发生切换，本轮未保存。');
    if (r?.metrics && Object.keys(r.metrics).length) {
      p.detailMetrics = r.metrics;
      Object.assign(p.metrics, r.metrics);
    }
    if (r?.missingReason && !p.detailMetrics)
      p.missingDetailReason = r.missingReason;
    onProgress?.(attempted, candidates.length);
    if (r?.stop) {
      reason = r.stop;
      stopHint = r.hint;
      if (Number.isSafeInteger(r.code)) code = r.code;
      break;
    }
  }
  if (storage && last) await storage.set({ [key]: last });
  data.detailPass = {
    attempted,
    reason,
    ...(['limited', 'unavailable'].includes(reason)
      ? { stoppedAt: last, code, stopHint }
      : {}),
  };
}
// Only a whitelisted detail URL is constructed by a platform adapter, never by page content.
export async function readDetailTab(url, func, args, world = 'ISOLATED') {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    const end = Date.now() + 8000;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, 250));
      const info = await chrome.tabs.get(tab.id);
      if (info.active) return { stop: 'unavailable', hint: 'tab_activated' };
      if (info.status !== 'complete') continue;
      if (!info.url?.startsWith(new URL(url).origin + '/'))
        return { stop: 'unavailable', hint: 'tab_redirected' };
      return (
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world,
          func,
          args,
        })
      )[0]?.result;
    }
    return { stop: 'unavailable', hint: 'tab_timeout' };
  } finally {
    const info = await chrome.tabs.get(tab.id).catch(() => null);
    if (info && !info.active) await chrome.tabs.remove(tab.id).catch(() => {});
  }
}
