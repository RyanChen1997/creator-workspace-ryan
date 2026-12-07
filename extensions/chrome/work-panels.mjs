import { detailPass, readDetailTab } from './detail-pass.mjs';
// Serialized in a newly opened work detail page. Read rendered, named tiles only;
// do not scan script/React state, benchmark series, account totals or request headers.
export async function readWorkPanel(platform, owner, id, section = 'overview') {
  const dy = platform === 'douyin',
    red = platform === 'xiaohongshu',
    yt = platform === 'youtube';
  const origin = dy
    ? 'https://creator.douyin.com'
    : red
      ? 'https://creator.xiaohongshu.com'
      : 'https://studio.youtube.com';
  const route = dy
    ? `/creator-micro/work-management/work-detail/${id}`
    : red
      ? '/statistics/note-detail'
      : `/video/${id}/analytics/tab-${section}/period-lifetime`;
  const correct = () =>
    location.origin === origin &&
    (location.pathname === route ||
      (yt && location.pathname === `/video/${id}/analytics/hub_overview`)) &&
    (!red || new URL(location.href).searchParams.get('noteId') === id);
  if (!(dy || red || yt) || !correct()) return {};
  const identity = async () => {
    if (yt) {
      const channel = document.querySelector(
        'ytcp-navigation-drawer a[href^="/channel/"], a#back-button[href^="/channel/"]',
      );
      return channel?.pathname.split('/')[2];
    }
    const res = await fetch(
      red ? '/api/galaxy/user/info' : '/web/api/media/user/info/?aid=1128',
      {
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!res.ok) return null;
    const r = JSON.parse(await res.text(), (_k, v, c) =>
      typeof v === 'number' && Number.isInteger(v) && !Number.isSafeInteger(v)
        ? c?.source
        : v,
    );
    if (
      (r.code != null && r.code !== 0) ||
      (r.status_code != null && r.status_code !== 0)
    )
      return null;
    return red
      ? (r.data?.userId ?? r.data?.user_id)
      : (r.user_info ?? r.user)?.uid;
  };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const aliases = dy
    ? {
        '2秒跳出率': '2秒跳出率',
        '2s跳出率': '2秒跳出率',
        '2s划走率': '2秒跳出率',
        '2秒划走率': '2秒跳出率',
        '5s完播率': '5秒完播率',
        '5秒完播率': '5秒完播率',
        完播率: '完播率',
        平均播放时长: '平均播放时长',
        平均观看时长: '平均观看时长',
        封面点击率: '封面点击率',
        粉丝播放占比: '粉丝播放占比',
        平均播放占比: '平均播放占比',
        点赞率: '点赞率',
        评论率: '评论率',
        分享率: '分享率',
        收藏率: '收藏率',
        不感兴趣率: '不感兴趣率',
        弹幕量: '弹幕',
        文案展开率: '文案展开率',
        文案读完率: '文案读完率',
        主页访问量: '主页访问',
        涨粉量: '涨粉',
        平均浏览图片数: '平均浏览图片数',
      }
    : red
      ? {
          '2秒退出率': '2秒退出率',
          '2s退出率': '2秒退出率',
          视频完播率: '完播率',
          完播率: '完播率',
          平均观看时长: '平均观看时长',
          人均观看时长: '人均观看时长',
          封面点击率: '封面点击率',
          观看总时长: '观看总时长',
          主页访问量: '主页访问',
          涨粉数: '涨粉',
          曝光数: '曝光',
          观看数: '观看',
          收藏数: '收藏',
          分享数: '分享',
          点赞数: '点赞',
          评论数: '评论',
        }
      : {
          views: '播放',
          观看次数: '播放',
          'click-throughrate': '展示点击率',
          impressions: '展示次数',
          展示次数: '展示次数',
          展示次數: '展示次数',
          'impressionsclick-throughrate': '展示点击率',
          展示点击率: '展示点击率',
          曝光点击率: '展示点击率',
          averageviewduration: '平均观看时长',
          平均观看时长: '平均观看时长',
          平均观看时间: '平均观看时长',
          averagepercentageviewed: '平均观看百分比',
          平均观看百分比: '平均观看百分比',
          'watchtime(hours)': '观看时长（小时）',
          '观看时长（小时）': '观看时长（小时）',
          '观看时长(小时)': '观看时长（小时）',
          uniqueviewers: '唯一观看者',
          唯一观看者: '唯一观看者',
          subscribers: '订阅净增',
          订阅人数: '订阅净增',
        };
  function parse(key, text) {
    const s = text.trim().replace(/\s+/g, '');
    if (/率|占比|百分比/.test(key))
      return /^\d{1,3}(?:\.\d{1,3})?%$/.test(s) &&
        (key === '平均观看百分比' || parseFloat(s) <= 100)
        ? s
        : undefined;
    if (/时长/.test(key) && !key.includes('小时')) {
      if (/^\d{1,7}(?:\.\d{1,3})?(秒|s)$/i.test(s))
        return s.replace(/s$/i, '秒');
      if (
        /^\d{1,4}:\d{2}(?::\d{2})?$/.test(s) &&
        s
          .split(':')
          .slice(1)
          .every((n) => Number(n) < 60)
      )
        return s.split(':').reduce((a, v) => a * 60 + Number(v), 0) + '秒';
      if (/^\d{1,4}分[0-5]?\d秒$/.test(s)) return s;
      return;
    }
    if (key === '观看时长（小时）' || key === '平均浏览图片数') {
      if (/^\d{1,8}(?:\.\d{1,3})?$/.test(s))
        return key.includes('小时') ? s + '小时' : s + '张';
      return;
    }
    if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s)) return;
    const n = Number(s.replaceAll(',', ''));
    if (Number.isSafeInteger(n) && (key === '订阅净增' || n >= 0)) return n;
  }
  const metrics = {};
  function scan() {
    const root =
      document.querySelector('main,[role="main"],ytcp-app') ?? document.body;
    if (yt && location.pathname.endsWith('/hub_overview')) {
      // Studio can redirect lifetime URLs to its new hub. Confirm the selected
      // period rather than treating its 48h realtime shelf as lifetime data.
      if (
        ![...document.querySelectorAll('.ytChipShapeActive')].some((e) =>
          /^(since published|自发布以来|发布至今|自發布以來)$/i.test(
            e.innerText.trim(),
          ),
        )
      )
        return;
      for (const card of document.querySelectorAll('yt-card-view-model')) {
        const name = card.querySelector('h2')?.innerText.trim();
        if (!name) continue;
        const key = aliases[name.toLowerCase().replace(/\s/g, '')];
        if (typeof key !== 'string') continue;
        const lines = card.innerText
          .trim()
          .split(/\n+/)
          .map((s) => s.trim());
        const s =
          card.querySelector('.ytcpSimpleMetricValue')?.innerText.trim() ??
          (lines.length === 3 &&
          /^(since published|自发布以来|发布至今|自發布以來)$/i.test(lines[1])
            ? lines[2]
            : null);
        if (!s) continue;
        const duration =
          key === '平均观看时长' &&
          /^(\d{1,4}:\d\d(?::\d\d)?)\s*\((\d+(?:\.\d+)?%)\)$/.exec(s);
        const v = parse(key, duration ? duration[1] : s);
        if (v !== undefined) metrics[key] = v;
        if (duration) {
          const ratio = parse('平均观看百分比', duration[2]);
          if (ratio !== undefined) metrics['平均观看百分比'] = ratio;
        }
      }
      return;
    }
    // Creator panels have a separate value node; a sibling may be a peer benchmark.
    for (const label of root.querySelectorAll(
      dy
        ? '[class*="metric-item__title"]'
        : red
          ? '.block-container .des'
          : 'ytcp-analytics-metric-card .metric-title',
    )) {
      if (!label.getClientRects().length) continue;
      const key =
        aliases[label.textContent.trim().toLowerCase().replace(/\s/g, '')];
      if (typeof key !== 'string') continue;
      const val = dy
        ? label.parentElement.querySelector(
            ':scope > [class*="metric-item__value-wrapper"]',
          )
        : red
          ? label.closest('.block-container').querySelector('.content')
          : null;
      if (val) {
        const v = parse(key, val.innerText);
        if (v !== undefined) metrics[key] = v;
      }
    }
    for (const label of root.querySelectorAll(
      'span,p,div,dt,yt-formatted-string',
    )) {
      if (label.childElementCount || !label.getClientRects().length) continue;
      const name = label.textContent.trim(),
        key = aliases[name.toLowerCase().replace(/\s/g, '')];
      if (typeof key !== 'string') continue;
      if (red || (dy && label.closest('[class*="metric-item__title"]')))
        continue;
      for (
        let tile = label.parentElement, depth = 0;
        tile && tile !== root && depth < 4;
        tile = tile.parentElement, depth++
      ) {
        const lines = tile.innerText
          .trim()
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (lines.length > 2) break;
        if (lines.length !== 2 || !lines.includes(name)) continue;
        const v = parse(key, lines.find((s) => s !== name) ?? '');
        if (v !== undefined) metrics[key] = v;
        break;
      }
    }
  }
  let before = await identity();
  if (before == null && yt) {
    await pause(600);
    before = await identity();
  }
  if (before == null) return { stop: 'unavailable' };
  if (String(before) !== owner) return { changed: true };
  let clicked = false,
    previous = '',
    stableSince = 0;
  const end = Date.now() + 4500;
  do {
    if (!correct()) return {};
    if (
      /请求过于频繁|访问过于频繁|请完成安全验证|too many requests/i.test(
        document.body.innerText.slice(0, 1200),
      )
    )
      return { stop: 'limited' };
    scan();
    const signature = JSON.stringify(metrics);
    if (signature !== previous) {
      previous = signature;
      stableSince = Date.now();
    }
    if (dy && !clicked) {
      const tab = [
        ...document.querySelectorAll('[role="tab"],button,span,div'),
      ].find(
        (el) =>
          !el.childElementCount &&
          el.textContent.trim() === '流量分析' &&
          el.getClientRects().length,
      );
      if (tab) {
        tab.click();
        clicked = true;
        await pause(450);
        continue;
      }
    }
    if (
      Object.keys(metrics).length &&
      Date.now() - stableSince >= 600 &&
      (!dy ||
        (clicked &&
          Object.keys(metrics).some((k) =>
            /完播|跳出|播放时长|文案展开|平均浏览图片/.test(k),
          )))
    )
      break;
    await pause(250);
  } while (Date.now() < end);
  if (!correct()) return {};
  const after = await identity();
  if (after == null) return { stop: 'unavailable' };
  if (String(after) !== owner) return { changed: true };
  return { metrics, hub: yt && location.pathname.endsWith('/hub_overview') };
}
export async function enrichWorkPanels(data, onProgress) {
  const { platform, accountId } = data;
  await detailPass(
    data,
    async (p) => {
      let url;
      if (platform === 'douyin' && /^[1-9]\d{0,23}$/.test(p.id))
        url = `https://creator.douyin.com/creator-micro/work-management/work-detail/${p.id}?enter_from=content`;
      if (platform === 'xiaohongshu' && /^[\da-f]{24}$/i.test(p.id))
        url = `https://creator.xiaohongshu.com/statistics/note-detail?noteId=${p.id}`;
      if (platform === 'youtube' && /^[\w-]{11}$/.test(p.id))
        url = `https://studio.youtube.com/video/${p.id}/analytics/tab-overview/period-lifetime`;
      if (!url) return {};
      const args = [platform, accountId, p.id];
      const r = await readDetailTab(url, readWorkPanel, args);
      if (platform !== 'youtube' || r?.hub || r?.changed || r?.stop) return r;
      const reach = await readDetailTab(
        url.replace('tab-overview', 'tab-reach_viewers'),
        readWorkPanel,
        [...args, 'reach_viewers'],
      );
      if (reach?.changed) return reach;
      if (reach?.stop) return { stop: reach.stop, metrics: r?.metrics };
      return { metrics: { ...r?.metrics, ...reach?.metrics } };
    },
    { onProgress },
  );
}
