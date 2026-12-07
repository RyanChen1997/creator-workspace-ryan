'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  { createHash } = require('node:crypto'),
  { DatabaseSync } = require('node:sqlite');
const { safe } = require('./workspace.cjs'),
  { saveCapture } = require('./collection.cjs');
const keys = new Set(['播放', '点赞', '收藏', '评论', '投币', '弹幕', '分享']);
const percentKeys = new Set([
  '3秒跳出率',
  '互动率',
  '播放转粉率',
  '平均播放进度占比',
]);
function validMetric(k, v) {
  if (keys.has(k)) return Number.isSafeInteger(v) && v >= 0;
  if (typeof v !== 'string') return false;
  if (percentKeys.has(k))
    return (
      /^\d{1,14}(?:\.\d{1,2})?%$/.test(v) &&
      (k === '互动率' || Number.parseFloat(v) <= 100)
    );
  if (k === '平均播放进度') return /^\d{1,7}(?:\.\d{1,3})?秒$/.test(v);
  if (k === '平均播放时长') return /^\d{1,4}分[0-5]?\d秒$/.test(v);
  if (k === '封标点击评分')
    return /^[0-5](?:\.\d)?星$/.test(v) && Number.parseFloat(v) <= 5;
  return (
    k === '封标点击表现' &&
    (v === '封标有优化空间' || /^超过(?:100|[1-9]?\d)%同类稿件$/.test(v))
  );
}
// Only preserve public article parameters. Never persist a backend session URL.
function articleUrl(id, raw) {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw.replaceAll('&amp;', '&'));
    if (
      u.hostname !== 'mp.weixin.qq.com' ||
      u.username ||
      u.password ||
      u.port ||
      !['http:', 'https:'].includes(u.protocol)
    )
      return null;
    const base = 'https://mp.weixin.qq.com';
    if (/^\/s\/[A-Za-z0-9_-]{8,64}$/.test(u.pathname)) return base + u.pathname;
    const [, mid, idx] = id.split(':'),
      q = u.searchParams;
    if (
      u.pathname !== '/s' ||
      q.get('mid') !== mid ||
      q.get('idx') !== idx ||
      !/^[\w+/=-]{4,128}$/.test(q.get('__biz') ?? '')
    )
      return null;
    const out = new URL('/s', base);
    for (const key of ['__biz', 'mid', 'idx'])
      out.searchParams.set(key, q.get(key));
    if (/^[0-9a-f]{32}$/i.test(q.get('sn') ?? ''))
      out.searchParams.set('sn', q.get('sn'));
    return out.href;
  } catch {
    return null;
  }
}
const specs = {
  weixin_channels: {
    name: '视频号',
    account: /^[\w.-]{1,128}@finder$/,
    id: /^(?:[1-9]\d{0,19}|export\/[\w+/=-]{1,1024})$/,
    metrics: new Set([
      '播放',
      '推荐',
      '喜欢',
      '评论',
      '转发',
      '分享',
      '关注',
      '转发聊天和朋友圈',
      '设为铃声',
      '设为状态',
      '设为朋友圈封面',
      '企微链接点击次数',
      '添加到通讯录次数',
    ]),
    cdn: /(^|\.)(qpic\.cn|finder\.video\.qq\.com)$/,
    url: () => null, // The dashboard detail page has no permalink by object ID alone.
  },
  weixin_mp: {
    name: '公众号',
    account: /^[\w@.-]{3,128}$/,
    id: /^[\w@.-]{3,128}:[1-9]\d{0,19}:[1-9]\d{0,2}$/,
    metrics: new Set([
      '阅读',
      '点赞',
      '分享',
      '评论',
      '在看',
      '收藏',
      '阅读次数',
      '分享次数',
      '阅读后关注人数',
      '订阅送达人数',
      '订阅阅读次数',
      '推荐曝光次数',
      '推荐阅读次数',
      '阅读人数',
      '分享人数',
      '粉丝分享次数',
      '分享带来阅读次数',
      '推荐阅读后关注人数',
    ]),
    cdn: /^mmbiz\.qpic\.cn$/,
    url: articleUrl,
  },
  x: {
    name: 'X',
    account: /^[a-z\d_]{1,15}$/,
    id: /^[1-9]\d{0,19}$/,
    metrics: new Set([
      '点赞',
      '转发',
      '回复',
      '收藏',
      '浏览量',
      '曝光',
      '互动次数',
      '详情展开',
      '主页访问',
      '链接点击',
      '媒体观看次数',
      '引用',
      '视频观看次数',
      '独立媒体观看人数',
      '独立视频观看人数',
      '分享',
      '新增关注',
    ]),
    cdn: /^pbs\.twimg\.com$/,
    url: (id) => `https://x.com/i/status/${id}`,
  },
  youtube: {
    name: 'YouTube',
    account: /^UC[\w-]{22}$/,
    id: /^[\w-]{11}$/,
    metrics: new Set(['播放', '唯一观看者', '展示次数', '评论']),
    cdn: /^i\d?\.ytimg\.com$/,
    url: (id) => `https://www.youtube.com/watch?v=${id}`,
  },
  xiaohongshu: {
    name: '小红书',
    account: /^[0-9a-f]{24}$/i,
    id: /^[0-9a-f]{24}$/i,
    metrics: new Set([
      '曝光',
      '观看',
      '点赞',
      '收藏',
      '评论',
      '分享',
      '涨粉',
      '主页访问',
    ]),
    cdn: /(^|\.)xhscdn\.com$/,
    url: (id) =>
      `https://creator.xiaohongshu.com/statistics/note-detail?noteId=${id}`,
  },
  douyin: {
    name: '抖音',
    account: /^[1-9]\d{0,23}$/,
    id: /^[1-9]\d{0,23}$/,
    metrics: new Set([
      '播放',
      '点赞',
      '收藏',
      '评论',
      '分享',
      '转发',
      '涨粉',
      '主页访问',
      '弹幕',
    ]),
    cdn: /(^|\.)(douyinpic|byteimg)\.com$/,
    url: (id) => `https://www.douyin.com/video/${id}`,
  },
};
function creatorMetric(platform, spec, key, value) {
  if (platform === 'x' && key === '互动率')
    return typeof value === 'string' && /^\d{1,6}(?:\.\d{1,3})?%$/.test(value);
  if (spec.metrics.has(key)) return Number.isSafeInteger(value) && value >= 0;
  if (platform === 'youtube' && key === '订阅净增')
    return Number.isSafeInteger(value);
  if (typeof value !== 'string') return false;
  const rates = {
    xiaohongshu: ['封面点击率', '2秒退出率', '完播率'],
    douyin: [
      '2秒跳出率',
      '5秒完播率',
      '完播率',
      '封面点击率',
      '粉丝播放占比',
      '平均播放占比',
      '文案展开率',
      '文案读完率',
      '点赞率',
      '评论率',
      '分享率',
      '收藏率',
      '不感兴趣率',
    ],
    weixin_channels: ['完播率'],
    weixin_mp: ['读完率'],
    youtube: ['平均观看百分比', '展示点击率'],
  };
  if (rates[platform]?.includes(key))
    return (
      /^\d{1,3}(?:\.\d{1,3})?%$/.test(value) &&
      (key === '平均观看百分比' || parseFloat(value) <= 100)
    );
  const times = {
    xiaohongshu: ['平均观看时长', '人均观看时长', '观看总时长'],
    douyin: ['平均播放时长', '平均观看时长'],
    weixin_channels: ['平均播放时长'],
    youtube: ['平均观看时长'],
  };
  if (platform === 'weixin_mp' && key === '平均阅读时长')
    return /^\d{1,6}(?:\.\d{1,3})?(秒|分钟)$/.test(value);
  if (times[platform]?.includes(key))
    return /^(?:\d{1,7}(?:\.\d{1,5})?秒|\d{1,4}分[0-5]?\d秒)$/.test(value);
  if (platform === 'youtube' && key === '观看时长（小时）')
    return /^\d{1,8}(?:\.\d{1,3})?小时$/.test(value);
  return (
    platform === 'douyin' &&
    key === '平均浏览图片数' &&
    /^\d{1,8}(?:\.\d{1,3})?张$/.test(value)
  );
}
function coverUrl(s, platform = 'bilibili') {
  if (typeof s !== 'string') return null;
  try {
    if (platform !== 'bilibili') {
      const u = new URL(s.startsWith('//') ? 'https:' + s : s),
        spec = specs[platform];
      if (
        !spec ||
        !['http:', 'https:'].includes(u.protocol) ||
        !spec.cdn.test(u.hostname) ||
        u.username ||
        u.password ||
        u.port
      )
        return null;
      u.protocol = 'https:';
      return u.href;
    }
    const u = new URL(s, 'https://i0.hdslb.com');
    if (
      !(/^(https?:)?\/\//.test(s) || s.startsWith('/bfs/')) ||
      !/^i[0-2]\.hdslb\.com$/.test(u.hostname) ||
      u.port ||
      u.username ||
      u.password ||
      !u.pathname.startsWith('/bfs/')
    )
      return null;
    u.protocol = 'https:';
    return u.href;
  } catch {
    return null;
  }
}
// Return only controlled diagnostic labels, never the signed CDN URL or raw errors.
async function download(url, timeoutMs) {
  const r = await fetch(url, {
    credentials: 'omit',
    redirect: 'manual', // Diagnose redirects, but never follow them off the approved CDN.
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) {
    await r.body?.cancel();
    return { reason: `HTTP ${r.status}`, retryable: [408, 502, 503, 504].includes(r.status) && !r.headers.has('retry-after') };
  }
  const parts = [];
  let size = 0;
  for await (const part of r.body) {
    size += part.length;
    if (size > 2 * 1024 * 1024) return { reason: '图片超过 2 MiB' };
    parts.push(part);
  }
  const b = Buffer.concat(parts);
  const ext = b.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
    ? 'jpg'
    : b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      ? 'png'
      : b.toString('ascii', 0, 4) === 'RIFF' &&
          b.toString('ascii', 8, 12) === 'WEBP'
        ? 'webp'
        : null;
  return ext ? { b, ext } : { reason: '图片格式不支持' };
}
async function fetchCoverAttempt(fetchCover, url, timeoutMs) {
  try {
    return (await fetchCover(url, timeoutMs)) ?? { reason: '未取得图片' };
  } catch (error) {
    return {
      reason: error?.name === 'TimeoutError' ? '请求超时' : '网络请求失败',
      retryable: true,
    };
  }
}
async function persistPlatform(
  ws,
  platform,
  data,
  isCurrent,
  fetchCover = download,
) {
  const bili = platform === 'bilibili',
    spec = Object.hasOwn(specs, platform) ? specs[platform] : null;
  if (!bili && (!spec || data?.platform !== platform))
    throw Error('扩展返回了其他平台的数据，未写入。');
  if (
    typeof data?.accountId !== 'string' ||
    !(spec?.account ?? /^\d{1,20}$/).test(data.accountId) ||
    ((bili || data.followers !== undefined) &&
      (!Number.isSafeInteger(data.followers) || data.followers < 0)) ||
    !Array.isArray(data.posts) ||
    data.posts.length > 400
  )
    throw Error(`无效的${spec?.name ?? 'B 站'}采集结果`);
  let historyNote;
  if (data.coverage?.days === 60) {
    const { pages, reason, unknown } = data.coverage;
    const endings = {
      end: '已到列表末尾',
      cutoff: '已到日期边界',
      visible: '后台仅返回当前可见范围',
      source: '平台分页受限',
      stalled: '平台重复返回同一页',
      limit: '达到本轮采集上限',
    };
    if (
      Number.isInteger(pages) &&
      pages >= 1 &&
      pages <= 24 &&
      Object.hasOwn(endings, reason) &&
      Number.isSafeInteger(unknown) &&
      unknown >= 0
    )
      historyNote = `近 60 天 · ${pages} 页 · ${data.posts.length} 条 · ${endings[reason]}${unknown ? '；跳过 ' + unknown + ' 条日期不明稿件' : ''}`;
  }
  if (
    historyNote &&
    !data.posts.length &&
    !data.coverage.unknown &&
    ['cutoff', 'end'].includes(data.coverage.reason)
  ) {
    const latest = Date.parse(data.coverage.latest);
    historyNote +=
      ' · 所查范围内无近期投稿' +
      (Number.isFinite(latest)
        ? '（最近发表 ' + new Date(latest).toISOString().slice(0, 10) + '）'
        : '');
  }
  const seen = new Set();
  const posts = data.posts.map((p) => {
    if (
      typeof p.id !== 'string' ||
      !(spec?.id ?? /^BV[a-zA-Z0-9]{10}$/).test(p.id) ||
      (platform === 'weixin_mp' && !p.id.startsWith(data.accountId + ':')) ||
      seen.has(p.id) ||
      typeof p.title !== 'string' ||
      !p.title.trim() ||
      p.title.length > 500
    )
      throw Error('稿件标识或标题无效');
    seen.add(p.id);
    const metrics = Object.fromEntries(
      Object.entries(p.metrics ?? {}).filter(([k, v]) =>
        bili ? validMetric(k, v) : creatorMetric(platform, spec, k, v),
      ),
    );
    return {
      id: p.id,
      detailMetrics: Object.fromEntries(
        Object.entries(p.detailMetrics ?? {}).filter(
          ([k, v]) => Object.hasOwn(metrics, k) && metrics[k] === v,
        ),
      ),
      title: p.title,
      description:
        typeof p.description === 'string'
          ? p.description.slice(0, 20000)
          : null,
      publishedAt:
        typeof p.publishedAt === 'string' &&
        Number.isFinite(Date.parse(p.publishedAt))
          ? new Date(p.publishedAt).toISOString()
          : null,
      url: spec
        ? spec.url(p.id, p.url)
        : `https://www.bilibili.com/video/${p.id}`,
      metrics,
    };
  });
  const detailCount = data.detailPass
    ? posts.filter((p) => Object.keys(p.detailMetrics).length).length
    : undefined;
  // Confirmed platform status resolves a query, but is never a metric observation.
  const notReadyIds = new Set(
    bili && data.platform === 'bilibili' && data.detailPass
      ? posts
          .filter(
            (p, i) =>
              !Object.keys(p.detailMetrics).length &&
              data.posts[i].missingDetailReason === 'analysis_not_ready',
          )
          .map((p) => p.id)
      : [],
  );
  const resolvedCount = (detailCount ?? 0) + notReadyIds.size;
  if (historyNote && detailCount !== undefined) {
    const reason =
      {
        done: '',
        budget: '；达到时间预算',
        limited: '；平台限流',
        unavailable: '；详情不可用',
      }[data.detailPass.reason] ?? '';
    const qualityKeys = {
      bilibili: [
        '3秒跳出率',
        '平均播放进度',
        '平均播放进度占比',
        '平均播放时长',
      ],
      xiaohongshu: ['2秒退出率', '完播率', '平均观看时长'],
      douyin: ['2秒跳出率', '5秒完播率', '完播率', '平均播放时长'],
      weixin_channels: ['完播率', '平均播放时长'],
      youtube: ['平均观看时长', '平均观看百分比'],
    };
    const quality = qualityKeys[platform];
    const qualityNote = quality
      ? ` · 有观看质量 ${posts.filter((p) => quality.some((k) => Object.hasOwn(p.detailMetrics, k))).length} 条`
      : '';
    const tried = data.detailPass.attempted;
    historyNote += ` · 本轮单篇详情 ${detailCount}/${posts.length}${Number.isInteger(tried) && tried >= resolvedCount && tried <= posts.length ? '（核对 ' + tried + ' 条）' : ''}${notReadyIds.size ? ' · 平台分析尚未就绪 ' + notReadyIds.size + ' 条' : ''}${qualityNote}${reason}`;
  }
  const warnings = [];
  if (
    platform === 'xiaohongshu' &&
    Number.isInteger(data.missingCopy) &&
    data.missingCopy > 0 &&
    data.missingCopy <= posts.length
  )
    warnings.push(`${data.missingCopy} 条笔记未取得可确认的正文`);
  const monitored = !!(data.coverage || data.detailPass);
  const detailReasons = {
    budget: '达到时间预算',
    limited: '平台限流',
    unavailable: '详情不可用',
  };
  if (monitored && !historyNote) warnings.push('未确认列表结束位置');
  if (
    monitored &&
    (!data.detailPass ||
      !['done', ...Object.keys(detailReasons)].includes(
        data.detailPass.reason,
      ) ||
      !Number.isInteger(data.detailPass.attempted) ||
      data.detailPass.attempted < resolvedCount ||
      data.detailPass.attempted > posts.length)
  )
    warnings.push('详情覆盖结果缺失或无效');
  if (Object.hasOwn(detailReasons, data.detailPass?.reason))
    warnings.push(`单篇详情中断：${detailReasons[data.detailPass.reason]}`);
  if (monitored && platform !== 'youtube' && data.followers === undefined)
    warnings.push('未取得准确粉丝数');
  if (data.coverage?.unknown > 0)
    warnings.push(`${data.coverage.unknown} 条稿件日期无法确认`);
  if (['stalled', 'source', 'limit', 'visible'].includes(data.coverage?.reason))
    warnings.push('列表可能未取全');
  if (detailCount !== undefined && resolvedCount < posts.length)
    warnings.push(
      notReadyIds.size
        ? `另有 ${posts.length - resolvedCount} 条单篇详情未确认`
        : `单篇详情仅取得 ${detailCount}/${posts.length}`,
    );
  const at = new Date(),
    day = [
      at.getFullYear(),
      String(at.getMonth() + 1).padStart(2, '0'),
      String(at.getDate()).padStart(2, '0'),
    ].join('-');
  let missing = 0,
    coverFailures = 0;
  const failedCovers = [];
  const check = () => {
    if (!isCurrent()) throw Error('工作区已切换，本轮停止');
  };
  for (let i = 0; i < posts.length; i += 4) {
    check();
    await Promise.all(
      posts.slice(i, i + 4).map(async (p, j) => {
        const url = coverUrl(data.posts[i + j].coverUrl, platform);
        if (!url) {
          missing++;
          return;
        }
        const hash = createHash('sha256').update(url).digest('hex');
        const rel = '.workbench/covers/';
        for (const ext of ['jpg', 'png', 'webp']) {
          const name = hash + '.' + ext;
          if (
            fs
              .statSync(safe(ws.root, rel + name), { throwIfNoEntry: false })
              ?.isFile()
          ) {
            p.coverFile = name;
            return;
          }
        }
        let attempts = 1;
        let img = await fetchCoverAttempt(fetchCover, url, 4500);
        check();
        if (img.retryable) {
          attempts++;
          img = await fetchCoverAttempt(fetchCover, url, 8000);
          check();
        }
        if (img.reason) {
          missing++;
          coverFailures++;
          if (failedCovers.length < 10)
            failedCovers.push({ postId: p.id, reason: img.reason, attempts });
          return;
        }
        const name = hash + '.' + img.ext;
        try {
          fs.writeFileSync(safe(ws.root, rel + name), img.b, { flag: 'wx' });
        } catch (e) {
          if (e.code !== 'EEXIST') throw e;
        }
        p.coverFile = name;
      }),
    );
  }
  check();
  for (const suffix of ['-wal', '-journal', '-shm'])
    safe(ws.root, '.workbench/platform.sqlite' + suffix);
  if (monitored && coverFailures)
    warnings.push(`${coverFailures} 条封面下载失败（${failedCovers[0].postId}：${failedCovers[0].reason}）`);
  const hints = {
    owner_unconfirmed: '详情页无法确认当前账号',
    session_unavailable: '后台会话参数不可用',
    detail_request_failed: '详情请求未完成（网络、跳转或超时）',
    tab_activated: '临时详情页已被切到前台',
    x_document_lost: 'X 详情页在读取时被替换，重读后仍无结果',
    x_panel_unreadable: '已进入 X 帖子详情页，但未读到能核对归属的准确指标',
    tab_redirected: '详情页跳转到了其他站点',
    tab_timeout: '详情页未在规定时间内加载',
  };
  const stopHint = Object.hasOwn(hints, data.detailPass?.stopHint)
    ? hints[data.detailPass.stopHint]
    : null;
  if (stopHint) warnings.push(stopHint);
  const partialWarning = warnings.join('；');
  const db = new DatabaseSync(safe(ws.root, '.workbench/platform.sqlite'));
  try {
    db.exec('PRAGMA trusted_schema=OFF');
    saveCapture(db, {
      platform,
      accountId: data.accountId,
      day,
      at: at.toISOString(),
      followers: data.followers,
      partialWarning,
      // An unavailable dashboard is not an observation of zero. Keep the prior
      // metrics snapshot (and its actual timestamp) on metadata-only reads.
      posts: ['x', 'weixin_mp'].includes(platform)
        ? posts.map((p) =>
            Object.keys(p.metrics).length ? p : { ...p, metrics: undefined },
          )
        : posts,
    });
  } finally {
    db.close();
  }
  return {
    accountId: data.accountId,
    followers: data.followers,
    count: posts.length,
    historyNote,
    partialWarning,
    diagnostics: partialWarning
      ? {
          windowDays: 60,
          pages: Number.isInteger(data.coverage?.pages)
            ? data.coverage.pages
            : null,
          listStop: historyNote ? data.coverage.reason : 'unknown',
          undated: Number.isSafeInteger(data.coverage?.unknown)
            ? data.coverage.unknown
            : null,
          lastNonemptyPage: Number.isInteger(data.coverage?.lastNonemptyPage)
            ? data.coverage.lastNonemptyPage
            : null,
          stoppedAtPost: seen.has(data.detailPass?.stoppedAt)
            ? data.detailPass.stoppedAt
            : null,
          stopHint,
          analysisNotReadyIds: [...notReadyIds].slice(0, 10),
          platformErrorCode: Number.isSafeInteger(data.detailPass?.code)
            ? data.detailPass.code
            : null,
          savedPosts: posts.length,
          detailAttempted: Number.isInteger(data.detailPass?.attempted)
            ? data.detailPass.attempted
            : null,
          detailRead: detailCount ?? null,
          detailStop:
            data.detailPass?.reason === 'done' ||
            Object.hasOwn(detailReasons, data.detailPass?.reason)
              ? data.detailPass.reason
              : 'unknown',
          missingDetailIds: posts
            .filter(
              (p) =>
                !Object.keys(p.detailMetrics).length && !notReadyIds.has(p.id),
            )
            .slice(0, 10)
            .map((p) => p.id),
          coverFailures,
          ...(coverFailures ? { failedCovers } : {}),
        }
      : undefined,
    withMetrics: posts.filter((p) => Object.keys(p.metrics).length > 0).length,
    detailCount,
    qualityCount: posts.filter((p) =>
      Object.keys(p.metrics).some((k) => !keys.has(k)),
    ).length,
    // Undefined for older extensions; prompt the user to reload rather than silently reporting no data.
    detailsRead: data.detailStatus != null,
    detailLimited: data.detailStatus?.limited === true,
    detailErrors: Number.isInteger(data.detailStatus?.errors)
      ? data.detailStatus.errors
      : 0,
    missing,
  };
}
const persist = (ws, data, isCurrent, fetchCover) =>
  persistPlatform(ws, 'bilibili', data, isCurrent, fetchCover);
const supportsCreator = (platform) =>
  typeof platform === 'string' && Object.hasOwn(specs, platform);
module.exports = { persist, persistPlatform, coverUrl, supportsCreator };
