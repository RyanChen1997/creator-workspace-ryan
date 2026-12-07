// Read-only and independent of Chrome APIs so response handling can be tested offline.
import { detailPass } from './detail-pass.mjs';
import { readRecent, windowMs } from './recent-history.mjs';
import { enrichPosts } from './play-analysis.mjs';
const fail = (message, code) => Object.assign(new Error(message), { code });
const api = 'https://api.bilibili.com';
const archive =
  'https://member.bilibili.com/x2/creative/web/archives/sp?status=pubed&pn=1&ps=20&coop=1&interactive=1';
const getJson = async (url) => {
  const res = await fetch(url, {
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok)
    throw fail(
      `B 站响应 HTTP ${res.status}，请打开创作中心检查登录或验证提示。`,
      res.status,
    );
  return res.json();
};
function reader(get) {
  return async function read(url) {
    const body = await get(url);
    if (body?.code === -101)
      throw fail('Chrome 中未登录 B 站，请登录创作中心后再试。', -101);
    if (body?.code !== 0 || !body.data)
      throw fail(
        `B 站读取失败（${body?.code ?? '数据格式变化'}）。`,
        body?.code,
      );
    return body.data;
  };
}
function publicationDate(...values) {
  for (let v of values) {
    if (typeof v === 'string' && /^\d+$/.test(v)) v = Number(v);
    if (!Number.isSafeInteger(v)) continue;
    const ms = v < 1e11 ? v * 1000 : v;
    if (ms >= 946684800000 && ms <= Date.now())
      return new Date(ms).toISOString();
  }
  return null;
}
export async function collect(get = getJson, page = 1, since = 0, dates) {
  const read = reader(get);
  const who = async () => {
    const nav = await read(api + '/x/web-interface/nav');
    if (nav.isLogin === false) throw fail('未登录 B 站', -101);
    if (nav.isLogin !== true || !Number.isSafeInteger(nav.mid) || nav.mid <= 0)
      throw Error('无法确认当前 B 站登录账号。');
    return String(nav.mid);
  };
  const accountId = await who();
  const stats = await read(api + '/x/web-interface/nav/stat');
  if (!Number.isSafeInteger(stats.follower) || stats.follower < 0)
    throw Error('未读到准确粉丝数，未写入快照。');
  const list = await read(archive.replace('pn=1', `pn=${page}`));
  if (!Array.isArray(list.arc_audits))
    throw Error('创作中心稿件列表格式变化，未写入快照。');
  const posts = [];
  let blocked;
  for (const item of list.arc_audits.slice(0, 20)) {
    const a = item.Archive;
    if (
      !a ||
      typeof a.title !== 'string' ||
      !/^BV[A-Za-z0-9]{10}$/.test(a.bvid)
    )
      throw Error('稿件缺少 BV 号或标题，未写入快照。');
    if (
      (a.mid && String(a.mid) !== accountId) ||
      (typeof a.state === 'number' && a.state !== 0)
    )
      continue;
    const metrics = {};
    for (const [k, label] of Object.entries({
      view: '播放',
      like: '点赞',
      favorite: '收藏',
      reply: '评论',
      coin: '投币',
      danmaku: '弹幕',
      share: '分享',
    })) {
      const v = item.stat?.[k];
      if (Number.isSafeInteger(v) && v >= 0) metrics[label] = v;
    }
    let publishedAt = publicationDate(a.pubdate, a.pubtime, a.ptime);
    // archives/sp can return ptime=ctime=online_time=0 for every approved BV.
    // Use exact BV matches, never upload/edit time, to resolve missing dates.
    if (!publishedAt && dates) {
      if (!dates.summary) {
        const r = await read(
          'https://member.bilibili.com/x/web/data/archive_diagnose/compare?size=50',
        );
        dates.summary = new Map(
          (Array.isArray(r?.list) ? r.list : []).map((item) => [
            item.bvid,
            publicationDate(item.pubtime),
          ]),
        );
      }
      publishedAt = dates.summary.get(a.bvid) ?? null;
      if (!publishedAt && Date.now() < dates.deadline) {
        let v;
        try {
          v = await read(
            `https://member.bilibili.com/x/web/data/v3/archive/view?bvid=${a.bvid}`,
          );
        } catch (e) {
          if (![-404, 62003].includes(e.code)) throw e;
        }
        if (v) {
          if (v.bvid !== a.bvid || String(v.mid) !== accountId)
            throw Error('解析发表时间时稿件或账号不符。');
          publishedAt = publicationDate(v.pubtime);
          dates.views.set(a.bvid, v);
        }
      } else if (!publishedAt) blocked = 'limit';
    }
    posts.push({
      id: a.bvid,
      title: a.title,
      description: typeof a.desc === 'string' ? a.desc : null,
      publishedAt,
      coverUrl: typeof a.cover === 'string' ? a.cover : null,
      metrics,
    });
  }
  const detailStatus =
    !since && page === 1 ? await enrichPosts(posts, read) : undefined;
  if ((await who()) !== accountId)
    throw Error('采集期间账号发生切换，已丢弃本次结果。');
  return {
    platform: 'bilibili',
    accountId,
    followers: stats.follower,
    posts,
    detailStatus,
    blocked,
    more: Number.isSafeInteger(list.page?.count)
      ? page * 20 < list.page.count
      : list.arc_audits.length >= 20,
  };
}
function optionalFailure(e, metrics) {
  if (e.code === 401 || e.code === -101) throw e;
  return {
    metrics,
    stop: [403, 412, 429, -403, -412, -352, -509].includes(e.code)
      ? 'limited'
      : e.code === -404 || e.code === 62003
        ? undefined
        : 'unavailable',
  };
}
export async function collectRecentBili(get = getJson) {
  const now = Date.now();
  const dates = { views: new Map(), deadline: now + 60000 };
  const page = (n) => collect(get, n, now - windowMs, dates);
  const result = await readRecent(await page(1), page, now),
    read = reader(get);
  await detailPass(result, async (post) => {
    const temp = { id: post.id, metrics: {} };
    const status = await enrichPosts([temp], read);
    if (status.limited || status.errors)
      return {
        stop: status.limited ? 'limited' : 'unavailable',
        metrics: temp.metrics,
      };
    // Progress is a part-level observation. Never label a single part's
    // progress as the completion rate for a multi-part archive.
    let v;
    try {
      v =
        dates.views.get(post.id) ??
        (await read(
          `https://member.bilibili.com/x/web/data/v3/archive/view?bvid=${post.id}`,
        ));
    } catch (e) {
      return optionalFailure(e, temp.metrics);
    }
    if (String(v.mid) !== result.accountId) return { changed: true };
    if (v.bvid !== post.id) return {};
    if (
      v.videos?.length === 1 &&
      Number.isSafeInteger(v.videos[0].cid) &&
      v.videos[0].cid > 0
    ) {
      let graph;
      try {
        graph = await read(
          `https://member.bilibili.com/x/web/data/v2/archive/analyze/graph?cid=${v.videos[0].cid}`,
        );
      } catch (e) {
        return optionalFailure(e, temp.metrics);
      }
      const q = graph.quit_info,
        d = graph.duration_info;
      if (
        q?.duration > 0 &&
        Number.isInteger(q.full_play_ratio) &&
        q.full_play_ratio >= 0 &&
        q.full_play_ratio <= 10000
      )
        temp.metrics['平均播放进度占比'] = `${q.full_play_ratio / 100}%`;
      if (
        q?.duration > 0 &&
        Number.isFinite(q.avg_play_progress) &&
        q.avg_play_progress >= 0 &&
        q.avg_play_progress <= q.duration
      )
        temp.metrics['平均播放进度'] =
          `${Number(q.avg_play_progress.toFixed(2))}秒`;
      if (
        typeof d?.avg_play_time === 'string' &&
        /^\d{1,4}分\d{1,2}秒$/.test(d.avg_play_time)
      )
        temp.metrics['平均播放时长'] = d.avg_play_time;
    }
    return {
      metrics: temp.metrics,
      missingReason: temp.analysisNotReady ? 'analysis_not_ready' : undefined,
    };
  });
  if (
    String((await read(api + '/x/web-interface/nav')).mid) !== result.accountId
  )
    throw Error('采集期间账号发生切换，已丢弃本次结果。');
  return result;
}
