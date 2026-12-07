// The 单篇视频 table is already a batch of work-level observations. It is not the
// account aggregate endpoint. Join only exact object/export IDs from approved posts.
export async function readChannelsStats(owner, posts, now, resume) {
  if (location.origin !== 'https://channels.weixin.qq.com')
    return { stop: 'unavailable' };
  const read = async (route, params) => {
    const res = await fetch('/cgi-bin/mmfinderassistant-bin/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({ ...params, timestamp: Date.now() }),
    });
    if (res.status === 401)
      throw Object.assign(Error('视频号详情：未登录（HTTP 401）。'), {
        needsLogin: true,
      });
    if (!res.ok) throw Error('unavailable');
    const body = JSON.parse(await res.text(), (_k, v, c) =>
      typeof v === 'number' && Number.isInteger(v) && !Number.isSafeInteger(v)
        ? c?.source
        : v,
    );
    if (
      route === 'auth/auth_data' &&
      ['300333', '300334', '300342'].includes(String(body.errCode))
    )
      throw Object.assign(
        Error(`视频号账号核对：未登录或登录已失效（平台码 ${body.errCode}）。`),
        { needsLogin: true },
      );
    if (body.errCode !== 0) throw Error('unavailable');
    return body.data;
  };
  const actor = async () =>
    (await read('auth/auth_data', {}))?.finderUser?.finderUsername;
  const allowed = new Set(posts),
    out = new Map(),
    day = 86400,
    end = Math.floor(now / 1000),
    deadline = Date.now() + 45000;
  const info = { attempted: 0, reason: 'done' };
  const startOffset = resume?.offset === 30 ? 30 : 0,
    startPage =
      Number.isInteger(resume?.page) && resume.page >= 1 && resume.page <= 24
        ? resume.page
        : 1;
  let next = null;
  try {
    if ((await actor()) !== owner) return { changed: true };
    // The published-date filter selects works, not daily buckets; never add rates
    // or counts from overlapping queries. Return native work totals unchanged.
    outer: for (let offset = startOffset; offset < 60; offset += 30) {
      const seenPages = new Set();
      for (
        let page = offset === startOffset ? startPage : 1;
        page <= 24;
        page++
      ) {
        next = { offset, page };
        if (Date.now() >= deadline) {
          info.reason = 'budget';
          break outer;
        }
        const r = await read('statistic/post_list', {
          currentPage: page,
          pageSize: 20,
          sort: 1,
          order: 0,
          startTime: end - (offset + 30) * day,
          endTime: end - offset * day,
        });
        if (!Array.isArray(r?.list)) {
          info.reason = 'unavailable';
          break outer;
        }
        const signature = r.list
          .map((v) => v?.objectId ?? v?.exportId)
          .join('|');
        if (signature && seenPages.has(signature)) {
          info.reason = 'unavailable';
          break;
        }
        seenPages.add(signature);
        for (const item of r.list) {
          if (!item || (item.username && item.username !== owner)) continue;
          const id = [item.objectId, item.exportId]
            .filter((v) => typeof v === 'string' || Number.isSafeInteger(v))
            .map(String)
            .find((k) => allowed.has(k));
          if (!id || out.has(id)) continue;
          const m = {};
          if (item.desc?.mediaType === 4) {
            if (
              typeof item.fullPlayRate === 'number' &&
              item.fullPlayRate >= 0 &&
              item.fullPlayRate <= 1
            )
              m['完播率'] = `${Number((item.fullPlayRate * 100).toFixed(2))}%`;
            if (Number.isFinite(item.avgPlayTimeSec) && item.avgPlayTimeSec > 0)
              m['平均播放时长'] = `${Number(item.avgPlayTimeSec.toFixed(2))}秒`;
          }
          for (const [k, label] of Object.entries({
            likeCount: '推荐',
            favCount: '喜欢',
            followCount: '关注',
            forwardAggregationCount: '分享',
            forwardCount: '转发聊天和朋友圈',
            ringsetCount: '设为铃声',
            statusrefCount: '设为状态',
            snscoverCount: '设为朋友圈封面',
            wecomLinkClickCount: '企微链接点击次数',
            wecomContactAddCount: '添加到通讯录次数',
          }))
            if (Number.isSafeInteger(item[k]) && item[k] >= 0)
              m[label] = item[k];
          out.set(id, m);
        }
        if (out.size === allowed.size) break outer;
        if (
          !r.list.length ||
          (Number.isSafeInteger(r.totalCount)
            ? page * 20 >= r.totalCount
            : r.list.length < 20)
        )
          break;
        if (page === 24) info.reason = 'budget';
      }
    }
  } catch (e) {
    if (e.needsLogin) return { needsLogin: true, error: e.message };
    info.reason = 'unavailable';
  }
  // Even a partially read response must still match the logged-in Finder.
  try {
    if ((await actor()) !== owner) return { changed: true };
  } catch (e) {
    if (e.needsLogin) return { needsLogin: true, error: e.message };
    return { items: [], info: { attempted: 0, reason: 'unavailable' } };
  }
  info.attempted = out.size;
  return {
    items: [...out],
    info,
    next: info.reason === 'budget' && next?.page < 24 ? next : null,
  };
}
export async function enrichChannels(data, tabId) {
  if (!data.posts.length) {
    data.detailPass = { attempted: 0, reason: 'done' };
    return;
  }
  const key = `detail.channels.page:${data.accountId}`,
    storage = chrome.storage?.local;
  const resume = storage && (await storage.get(key))[key];
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: readChannelsStats,
    args: [
      data.accountId,
      data.posts.map((p) => p.id),
      Date.now(),
      resume ?? null,
    ],
  });
  const r = frame?.result;
  if (r?.needsLogin) throw Object.assign(Error(r.error), { needsLogin: true });
  if (r?.changed) throw Error('读取视频号单篇统计期间账号已切换。');
  if (storage && r?.info) {
    if (r.next) await storage.set({ [key]: r.next });
    else if (r.info.reason === 'done') await storage.remove(key);
  }
  data.detailPass = r?.info ?? { attempted: 0, reason: 'unavailable' };
  const byId = new Map(r?.items ?? []);
  for (const p of data.posts) {
    const m = byId.get(p.id);
    if (m && Object.keys(m).length) {
      p.detailMetrics = m;
      Object.assign(p.metrics, m);
    }
  }
}
