'use strict';
const api = window.studio,
  root = document.querySelector('#app'),
  dialog = document.querySelector('dialog');
const workPageSize = 10;
const state = {
  ws: null,
  key: null,
  period: 7,
  copyPlatform: null,
  tab: 'published',
  platform: 'bilibili',
  tree: true,
  workLimit: workPageSize,
  settings: false,
};
// null = waiting for the extension's first handshake, not a confirmed disconnect.
let chromeConnected = null, peerVersion = null, expectedVersion = null;
let release = {};
const connectingLabel = '等待 Chrome 扩展重连…';
function versionNote() {
  if (!expectedVersion) return '';
  if (release.extensionError) return release.extensionError;
  if (chromeConnected && expectedVersion === peerVersion) return `扩展版本 ${peerVersion}`;
  const installed = chromeConnected ? (peerVersion ? `当前 ${peerVersion}` : '旧版未报告版本') + '。' : '';
  return chromeConnected ? `${installed}随包版本 ${expectedVersion}。请在扩展管理页点「重新加载」以使用随包版本。` : `随包版本 ${expectedVersion}，连接后确认实际版本。`;
}
const connectionLabel = () =>
  chromeConnected === null
    ? connectingLabel
    : chromeConnected
      ? '已连接'
      : '未连接';
const localTime = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
let startingSync = false;
const creatorLabels = {
  bilibili: 'B 站',
  xiaohongshu: '小红书',
  douyin: '抖音',
  weixin_channels: '视频号',
  weixin_mp: '公众号',
  x: 'X',
  youtube: 'YouTube',
};
const intervals = [0, 1, 6, 12, 24];
function otherSyncDisabled() {
  return (
    !state.ws || !chromeConnected || startingSync || state.ws.schedule.running
  );
}
let revision = 0,
  timer;
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
const fmt = (v) =>
  v == null ? '—' : typeof v === 'number' ? v.toLocaleString('en-US') : esc(v);
const change = (v) =>
  v == null ? '—' : (v >= 0 ? '+' : '−') + fmt(Math.abs(v));
const action = (a, v, label, cl = '', attr = '') =>
  `<button class="${cl}" data-action="${a}" data-value="${esc(v)}" ${attr}>${label}</button>`;
const badge = (s) =>
  `<span class="badge ${s === '已发布' ? 'yes' : s === '待确认' ? 'unknown' : 'no'}">${s}</span>`;
const logo = (p) =>
  `<span class="logo-tile logo-${Object.keys(creatorLabels).indexOf(p.id)}"><img alt="" width="22" height="22" src="../../prototypes/ledger/logos/${esc(p.logo)}"></span>`;
const selected = () => state.ws?.works.find((w) => w.key === state.key);
const title = (s, n = '') =>
  `<div class="secthead"><h2>${s}</h2><small>${esc(n)}</small></div>`;
const tabs = {
  published: '平台发布',
  video: '正片',
  script: '脚本',
  covers: '本地封面',
  copy: '平台文案',
  article: '文章',
  files: '文件夹',
};
function tell(e) {
  const n = document.querySelector('#notice');
  n.textContent = String(e.message || e).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    '',
  );
  n.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (n.hidden = true), 6500);
}
const library = createPlatformLibrary({
  api,
  esc,
  action,
  logo,
  fmt,
  ws: () => state.ws,
  error: tell,
});
function moreWorks() {
  const total = state.ws.works.length;
  if (state.workLimit >= total) return '';
  return action('more-works', '', `<span>加载更多<i aria-hidden="true"></i></span><small aria-hidden="true">${state.workLimit} / ${total}</small>`, 'more-works', `aria-label="加载更多" title="已显示 ${state.workLimit} 件，共 ${total} 件；再显示 ${Math.min(workPageSize, total - state.workLimit)} 件"`);
}
function nav() {
  return `<aside><nav aria-label="工作区"><small class="over">WORKSPACE</small>${action('overview', '', '▦　总览', 'nav ' + (!state.settings && !library.active && !selected() ? 'active' : ''))}${action('tree', '', '▱　作品 <small>' + (state.tree ? '▾' : '▸') + '</small>', 'nav', `aria-expanded="${state.tree}"`)}${state.tree && state.ws ? `<div class="tree">${state.ws.works.slice(0, state.workLimit).map((w) => action('work', w.key, `<strong>${esc(w.title)}</strong><span class="work-meta"><time>${esc(w.date || '创建日未填')}</time>${badge(w.status)}</span>`, 'worklink ' + (w.key === state.key ? 'active' : ''))).join('')}${moreWorks()}</div>${action('new', '', '＋ 新建作品', 'command new-button')}` : ''}${library.nav()}</nav><div class="side-settings">${action('settings', '', '<span aria-hidden="true">⚙</span> 设置 ' + failureMark(), 'nav ' + (state.settings ? 'active' : ''), state.settings ? 'aria-current="page"' : '')}</div></aside>`;
}
const deltaClass = value => value == null || value === 0 ? 'muted' : value < 0 ? 'down' : 'up';
function periodDelta(value) {
  return `<strong class="${deltaClass(value)}">${change(value)}</strong>`;
}
const periods = [7, 15, 30];
root.addEventListener('keydown', (e) => {
  const button = e.target.closest('[data-action="period"]');
  if (
    !button ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)
  )
    return;
  const i = periods.indexOf(Number(button.dataset.value));
  const n =
    e.key === 'Home'
      ? periods[0]
      : e.key === 'End'
        ? periods.at(-1)
        : periods[
            (i + (e.key === 'ArrowRight' ? 1 : -1) + periods.length) %
              periods.length
          ];
  e.preventDefault();
  selectPeriod(n);
  root
    .querySelector(`[data-action="period"][data-value="${n}"]`)
    .focus({ preventScroll: true });
});
function selectPeriod(n) {
  if (!periods.includes(n) || state.period === n) return;
  const o = state.ws.overview;
  state.period = n;
  // Keep the track, buttons, focus and scroll position; update only data that uses this window.
  const track = root.querySelector('.period-control');
  track.dataset.period = String(n);
  for (const button of track.querySelectorAll('button')) {
    const active = Number(button.dataset.value) === n;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  root.querySelector('[data-period-stat]').innerHTML =
    `<small>${n} 天净增粉丝</small>${periodDelta(o.changes[n])}`;
  root.querySelector('follower-trend').show(o.trend, n);
  root.querySelector('[data-period-heading]').textContent = `${n} 天净增`;
  for (const [i, cell] of root
    .querySelectorAll('[data-period-delta]')
    .entries()) {
    const value = o.platforms[i].changes[n];
    cell.className = deltaClass(value);
    cell.textContent = change(value);
  }
}
function overview() {
  const { overview: o, works } = state.ws,
    n = state.period;
  return `<div class="heading"><div><small class="over">CHANNEL ANALYTICS</small><h1>账号总览</h1></div><div class="seg period-control" data-period="${n}" role="group" aria-label="统计周期">${periods.map((x) => action('period', x, x + ' 天', x === n ? 'active' : '', `aria-pressed="${x === n}"`)).join('')}</div></div><section class="summary"><div class="stat"><small>已采集账号粉丝总数</small><strong>${fmt(o.followers)}</strong></div><div class="stat" data-period-stat><small>${n} 天净增粉丝</small>${periodDelta(o.changes[n])}</div><follower-trend></follower-trend></section><div class="overviewgrid"><section class="panel">${title('平台明细', o.accounts + ' 个有快照的账号')}<div class="thead"><span>平台</span><span>粉丝数</span><span data-period-heading>${n} 天净增</span></div>${o.platforms.map((p) => `<div class="trow"><span>${logo(p)} ${p.name}</span><b>${fmt(p.followers)}</b><b data-period-delta class="${deltaClass(p.changes[n])}">${change(p.changes[n])}</b></div>`).join('')}<p class="hint">— 表示该日或比较日缺少账号快照，不等于零。${o.day ? '统计截至 ' + esc(o.day) + '。' : ''}</p></section><section class="panel">${title('近期作品', works.length + ' 件')}${
    works.length
      ? works
          .slice(0, 6)
          .map((w) =>
            action(
              'work',
              w.key,
              `<b>${esc(w.title)}</b><small>${esc(w.date || '创建日未填')} · ${w.status}</small>`,
              'recent-line',
            ),
          )
          .join('')
      : '<p class="hint">还没有作品。新建作品，或按工作区 AGENTS.md 整理文件；保存后会自动显示。</p>'
  }</section></div>`;
}
function quick(post) {
  if (!post) return '';
  const entries = Object.entries(post.metrics),
    priority = [
      '播放',
      '播放量',
      '观看',
      '阅读',
      '展示',
      '点赞',
      '点赞数',
      '喜欢',
      '赞',
      '收藏',
      '收藏数',
    ];
  const ranked = [...entries].sort(
    ([a], [b]) =>
      (priority.includes(a) ? priority.indexOf(a) : 99) -
      (priority.includes(b) ? priority.indexOf(b) : 99),
  );
  return `<span class="quick-stats">${ranked
    .slice(0, 3)
    .map(([k, v]) => `<span>${esc(k)} <strong>${fmt(v)}</strong></span>`)
    .join('')}</span>`;
}
const recordTime = (value) =>
  Number.isFinite(Date.parse(value))
    ? localTime.format(new Date(value))
    : '未知时间';
function publicationMetrics(post) {
  const groups = [
    ['触达与互动', []],
    ['观看与转化', []],
    ['平台评价', []],
  ];
  for (const entry of Object.entries(post.metrics ?? {})) {
    const k = entry[0];
    groups[
      /表现|评分|星级/.test(k)
        ? 2
        : /率|时长|进度|百分比|转粉|涨粉|关注|订阅|观看时间/.test(k)
          ? 1
          : 0
    ][1].push(entry);
  }
  return `<section class="pub-stats"><header><strong>作品数据</strong><small>${post.at ? '更新于 ' + esc(recordTime(post.at)) : '尚无指标快照'}</small></header>${post.detailAt && post.detailAt !== post.at ? `<small>单篇详情沿用 ${esc(recordTime(post.detailAt))}</small>` : ''}${groups
    .filter(([, items]) => items.length)
    .map(
      ([label, items]) =>
        `<section class="pub-group"><h4>${label}</h4><dl>${items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${fmt(v)}</dd></div>`).join('')}</dl></section>`,
    )
    .join('')}</section>`;
}
function publishedPost(post, i, platform) {
  const x = platform === 'x',
    channels = platform === 'weixin_channels',
    red = platform === 'xiaohongshu';
  const same =
    String(post.title || '').trim() === String(post.description || '').trim();
  const title =
    !x && (!channels || (!same && post.title !== '视频号作品'))
      ? post.title
      : null;
  const body = (x ? post.description || post.title : post.description) || '';
  const label = x ? '帖子正文' : red ? '笔记正文' : '简介';
  const copy = body
    ? `<p class="source-text">${esc(body)}</p>`
    : `<small>尚未采集${label}</small>`;
  const long = body.length > 260 || body.split('\n').length > 5;
  return `<section class="post-detail"><div class="pub-meta"><small>发布于 ${esc(recordTime(post.published_at))}</small>${post.url ? action('link', i, '打开线上投稿', 'command') : ''}</div><div class="pub-copy">${post.cover_file ? `<img data-post-cover="${i}" alt="线上封面" hidden>` : ''}<div>${title ? `<small>${channels ? '短标题' : '标题'}</small><h3>${esc(title)}</h3>` : ''}${long ? `<details><summary>${label} · 查看全文</summary>${copy}</details><p class="source-text copy-excerpt">${esc(body.slice(0, 140))}</p>` : `${body ? `<small>${label}</small>` : ''}${copy}`}</div></div>${publicationMetrics(post)}</section>`;
}
function publication(w) {
  const ps = state.ws.overview.platforms,
    p = ps.find((p) => p.id === state.platform),
    ch = w.channels.find((c) => c.id === p.id);
  return `<div class="channel-layout"><section class="channelindex">${title('发布清单', '7 个平台')}<div class="channels">${ps
    .map((p, i) => {
      const c = w.channels[i];
      return action(
        'platform',
        p.id,
        `<span class="channelname">${logo(p)} <b>${p.name}</b></span>${badge(c.status)}${quick(c.posts[0])}`,
        'ch ' + (state.platform === p.id ? 'active' : ''),
      );
    })
    .join(
      '',
    )}</div></section><article class="detail"><div class="detailhead"><b>${logo(p)} ${p.name}线上记录</b>${badge(ch.status)}</div>${
    !ch.posts.length
      ? `<p>${ch.status === '未发布' ? '已确认此平台尚未发布。' : '尚未找到可确认的投稿记录。'}</p>`
      : ch.posts.map((post, i) => publishedPost(post, i, p.id)).join('')
  }</article></div>`;
}
function work(w) {
  return `<div class="heading"><div><small class="over">WORK REGISTER</small><h1>${esc(w.title)}</h1></div><span class="count">${w.channels.filter((c) => c.status === '已发布').length} / 7 个平台已发布</span></div><div class="tabs">${Object.entries(
    tabs,
  )
    .map(([k, t]) =>
      action(
        'tab',
        k,
        t,
        k === state.tab ? 'active' : '',
        `aria-pressed="${k === state.tab}"`,
      ),
    )
    .join(
      '',
    )}</div>${state.tab === 'published' ? publication(w) : `<section class="paper"><div id="source">正在读取…</div></section>`}`;
}
async function fill(w, rev) {
  const tab = state.tab,
    box = document.querySelector('#source');
  if (tab === 'published') {
    const ch = w.channels.find((c) => c.id === state.platform);
    for (const img of root.querySelectorAll('[data-post-cover]')) {
      const post = ch.posts[+img.dataset.postCover];
      const data = await api.onlineCover(ch.id, post.post_id);
      if (rev !== revision) return;
      if (data) {
        img.src = data;
        img.hidden = false;
      } else img.remove();
    }
    return;
  }
  if (tab === 'video') {
    const files = await api.finalVideos(w.key);
    if (rev !== revision || !box) return;
    if (!files.length) {
      box.innerHTML =
        '<h2>暂无正片</h2><p>将视频放入这件作品的「成片」文件夹，然后重新打开「正片」标签。</p>' +
        action('folder', '成片', '打开成片文件夹', 'command');
      return;
    }
    box.innerHTML = `<div class="movie-heading"><h2>正片</h2>${files.length > 1 ? `<label>选择版本 <select>${files.map((f, i) => `<option value="${i}">${esc(f.name)}</option>`).join('')}</select></label>` : `<small>${esc(files[0].name)}</small>`}</div><video class="movie-player" controls playsinline preload="metadata" aria-label="正片播放器"></video><p class="movie-error" role="status" hidden>无法播放该视频。请检查文件是否存在且完整，或使用 MP4（H.264 / AAC）格式。</p>`;
    const player = box.querySelector('video'),
      problem = box.querySelector('.movie-error');
    player.onerror = () => {
      problem.hidden = false;
    };
    const load = (i) => {
      problem.hidden = true;
      player.src = files[i].url;
    };
    const selector = box.querySelector('select');
    if (selector) selector.onchange = () => load(selector.selectedIndex);
    load(0);
    return;
  }
  if (tab === 'files') {
    box.innerHTML = `<div class="actions">${[
      ['', '打开作品文件夹'],
      ['素材', '打开素材文件夹'],
      ['成片', '打开成片文件夹'],
    ]
      .map(([v, t]) => action('folder', v, t))
      .join('')}</div>`;
    return;
  }
  if (tab === 'script' || tab === 'article') {
    const doc = await api.readDoc(w.key, tab);
    if (rev !== revision) return;
    window.manuscript.mount(box, doc, w.key, tab, async () => {
      state.ws = await api.snapshot();
      render();
    });
    return;
  }
  const data = await api.assets(w.key, tab);
  if (rev !== revision) return;
  if (tab === 'covers') {
    box.innerHTML = data.length
      ? '<div class="covers">' +
        data
          .map(
            (name, i) =>
              `<figure><figcaption>${esc(name)}</figcaption><img data-cover="${i}" alt="${esc(name)}" hidden></figure>`,
          )
          .join('') +
        '</div>'
      : '尚无本地封面。';
    for (const img of box.querySelectorAll('img')) {
      const dataUrl = await api.localCover(w.key, data[+img.dataset.cover]);
      if (rev !== revision) return;
      if (dataUrl) {
        img.src = dataUrl;
        img.hidden = false;
      } else img.replaceWith('暂不能预览');
    }
  } else if (tab === 'copy') {
    const platforms = state.ws.overview.platforms;
    const current = state.copyPlatform ?? data[0]?.id ?? platforms[0].id;
    const d = data.find((d) => d.id === current);
    box.innerHTML = `<div class="copyselect" aria-label="选择文案平台">${platforms.map((p) => action('copy-platform', p.id, esc(p.name), p.id === current ? 'active' : '', `aria-pressed="${p.id === current}"`)).join('')}</div>${d ? `<div class="copy-block"><h3>${esc(d.title)}</h3><p class="source-text">${esc(d.body)}</p><small>${d.tags.map((t) => '#' + esc(t)).join('　')}</small></div>` : '<p class="hint">此平台尚无文案。</p>'}`;
  } else {
    box.classList.add('source-text');
    box.textContent = data || `尚无${tabs[tab]}。`;
  }
}
function syncStatus() {
  const stamp = state.ws?.overview.lastSyncAt;
  const when =
    stamp && Number.isFinite(Date.parse(stamp))
      ? `<time datetime="${esc(stamp)}">${esc(localTime.format(new Date(stamp)))}</time>`
      : '尚未同步';
  return `<div class="sync-status" role="status"><span>上次数据同步时间：${when}</span><span data-connecting ${chromeConnected === null ? '' : 'hidden'}>${connectingLabel}</span><span class="extension-warning" ${chromeConnected === false ? '' : 'hidden'}><span aria-hidden="true">!</span>拓展未连接</span></div>`;
}
function hasFailures() {
  return Object.values(state.ws?.schedule.rows ?? {}).some(
    (r) => r.error || r.partialWarning,
  );
}
function failureMark() {
  return `<span data-sync-failure class="sync-caution" title="有平台同步失败或数据未取全，请查看最近一次结果" aria-label="同步需要关注" ${hasFailures() ? '' : 'hidden'}>!</span>`;
}
root.addEventListener('change', async (e) => {
  const id = e.target.dataset.syncSetting;
  if (!id) return;
  try {
    await api.syncSetting(
      id,
      id === 'interval' ? Number(e.target.value) : e.target.checked,
    );
  } catch (err) {
    tell(err);
    render();
  }
});
api.onSyncState((info) => {
  if (!state.ws) return;
  state.ws.schedule = info;
  // Keep live controls mounted: replacing the selected radio or switch would
  // cut off its transition and lose keyboard focus on every settings save.
  if (state.settings) {
    for (const el of root.querySelectorAll('[data-platform-row]')) {
      const id = el.dataset.platformRow;
      const { signal, note } = platformStatus(info, id);
      el.setAttribute('aria-busy', String(info.current === id));
      el.querySelector('[data-signal]').innerHTML = signal;
      el.querySelector('[data-platform-note]').textContent = note;
      el.querySelector('input').checked = info.rows[id].enabled;
    }
    for (const el of root.querySelectorAll('[name="sync-interval"]'))
      el.checked = Number(el.value) === info.interval;
    root.querySelector('[data-plan-note]').textContent = planNote(info);
    root.querySelector('[data-batch-note]').textContent = batchNote(info);
    paintConnection();
  }
  const mark = root.querySelector('[data-sync-failure]');
  if (mark) mark.hidden = !hasFailures();
});
const planNote = (plan) =>
  plan?.interval
    ? plan.waiting
      ? '已到同步时间，等待 Chrome 连接'
      : '下次：' + localTime.format(new Date(plan.nextAt))
    : '关闭时不会自动执行。';
const batchNote = (plan) =>
  plan?.current
    ? '正在同步：' + creatorLabels[plan.current]
    : '读取近 60 天发表的投稿，跳过 30 分钟内已成功的平台。';
function platformStatus(plan, id) {
  const r = plan?.rows[id];
  const signal = r?.error
    ? `<span class="sync-caution" tabindex="0" aria-label="上次同步失败：${esc(r.error)}" title="${esc(r.error)}">!</span>`
    : r?.partialWarning
      ? `<span class="sync-caution" tabindex="0" aria-label="同步未完成：${esc(r.partialWarning)}" title="${esc(r.partialWarning)}">!</span>`
      : r?.lastSuccess
        ? '<i class="platform-verified" aria-hidden="true"></i>'
        : '';
  const note =
    plan?.current === id
      ? '正在同步…'
      : r?.error
        ? `${r.needsLogin ? '未登录' : '上次失败'}${r.lastAttempt ? ' · ' + localTime.format(new Date(r.lastAttempt)) : ''} · ${r.error}`
        : r?.partialWarning
          ? '同步未完成 · ' +
            localTime.format(new Date(r.lastAttempt)) +
            ' · ' +
            r.partialWarning
          : r?.lastSuccess
            ? '上次同步成功 · ' + localTime.format(new Date(r.lastSuccess))
            : '尚未验证登录状态';
  return {
    signal,
    note:
      r?.historyNote && !r.error && plan.current !== id
        ? note + ' · ' + r.historyNote
        : note,
  };
}
function settingsPage() {
  const ws = state.ws;
  const row = (name, note, controls) =>
    `<div class="setting-row"><div><h3>${name}</h3><p>${note}</p></div><div class="tools">${controls}</div></div>`;
  const plan = ws?.schedule;
  const syncButton = (id, label) =>
    action(
      'sync-platforms',
      id,
      label,
      id ? '' : 'primary',
      otherSyncDisabled() ? 'disabled' : '',
    );
  const rows = Object.entries(creatorLabels)
    .map(([id, label]) => {
      const r = plan?.rows[id];
      const { signal, note } = platformStatus(plan, id);
      const platform = ws?.overview.platforms.find((p) => p.id === id) ?? {
        id,
        logo:
          {
            weixin_channels: 'channels.png',
            weixin_mp: 'official-account.png',
          }[id] ?? `${id}.svg`,
      };
      return `<div class="platform-setting" role="group" aria-label="${label}" aria-busy="${plan?.current === id}" data-platform-row="${id}"><div class="platform-id">${logo(platform)}<div><h3>${label}<span data-signal>${signal}</span></h3><small data-platform-note>${esc(note)}</small></div></div><label class="sync-switch" title="${label}参与批量同步"><input type="checkbox" role="switch" data-sync-setting="${id}" aria-label="${label}参与批量同步" ${r?.enabled !== false ? 'checked' : ''} ${ws ? '' : 'disabled'}><span aria-hidden="true"></span></label>${syncButton(id, '同步')}</div>`;
    })
    .join('');
  const interval = `<div class="sync-interval" role="radiogroup" aria-label="定时同步间隔"><i aria-hidden="true"></i>${intervals.map((h) => `<label><input type="radio" name="sync-interval" data-sync-setting="interval" value="${h}" ${h === (plan?.interval ?? 0) ? 'checked' : ''} ${ws ? '' : 'disabled'}><span>${h ? h + ' 小时' : '关闭'}</span></label>`).join('')}</div>`;
  const platformsBox = `<section class="sync-platform-list" aria-label="同步平台"><div class="platform-columns" aria-hidden="true"><span>平台</span><span>参与批量</span><span>单独同步</span></div>${rows}</section>`;
  return `<div class="heading"><div><small class="over">WORKSPACE SETTINGS</small><h1>设置</h1></div></div><div class="settings-sections"><section class="panel">${title('平台同步')}${row('Chrome 扩展', '<span data-connection-text class="' + (chromeConnected ? 'sync-connected' : '') + '">' + connectionLabel() + '</span><small class="extension-version" data-version-note>' + esc(versionNote()) + '</small>', action('copy-extension', '', '复制扩展目录') + action('manage-chrome', '', '扩展管理') + action('pair-chrome', '', '连接 Chrome 扩展'))}${row('一键同步', `<span data-batch-note>${esc(batchNote(plan))}</span>`, syncButton('', '一键同步'))}${platformsBox}${row('定时同步', `<span data-plan-note>${esc(planNote(plan))}</span>`, interval)}${row('失败日志', '仅记录未完成或报错的同步；重试成功后保留历史记录。', action('sync-failure-folder', '', '打开失败日志目录', '', ws ? '' : 'disabled'))}</section><section class="panel">${title('本地工作区')}${row('工作区目录', ws ? '<span class="workspace-path">' + esc(ws.root) + '</span>' : '尚未打开工作区。', action('open', '', ws ? '切换工作区' : '打开工作区') + action('init', '', '初始化工作区'))}${row('刷新本地数据', '重新读取作品文件与数据库，不访问平台后台。', action('refresh', '', '刷新', '', ws ? '' : 'disabled'))}</section><section class="panel">${title('关于工作台')}${row('软件版本', `当前 ${esc(release.version || '—')}。${esc(release.error || (release.available ? '新版 ' + release.available + ' · ' + release.summary : '稳定版由 GitHub Releases 分发。'))}`, action('check-update', '', '检查更新') + (release.available ? action('open-release', '', '下载新版') : ''))}${row('使用统计', '自愿向美国区 PostHog 发送安装标识、系统、版本、打开、扩展连接及每日首轮批量同步结果，不发送账号或作品。', action('toggle-stats', '', release.stats?.configured ? (release.stats.enabled ? '关闭使用统计' : '允许使用统计') : '此构建未启用', '', release.stats?.configured ? '' : 'disabled'))}</section></div>`;
}
// Patch just the live connection indicators, never remount an open document editor.
function paintConnection() {
  const pending = root.querySelector('[data-connecting]');
  if (pending) pending.hidden = chromeConnected !== null;
  const warning = root.querySelector('.extension-warning');
  if (warning) warning.hidden = chromeConnected !== false;
  const version = root.querySelector('[data-version-note]');
  if (version) version.textContent = versionNote();
  const text = root.querySelector('[data-connection-text]');
  if (text) {
    text.textContent = connectionLabel();
    text.classList.toggle('sync-connected', chromeConnected === true);
  }
  for (const b of root.querySelectorAll('[data-action="sync-platforms"]'))
    b.disabled = otherSyncDisabled();
}
// Allow one reconnect alarm (30 seconds) plus time for the handshake.
const startupWait = setTimeout(() => setConnection({ connected: false }), 36000);
function setConnection({ connected, version, expectedVersion: expected }) {
  clearTimeout(startupWait);
  chromeConnected = connected === true;
  peerVersion = version ?? null;
  expectedVersion = expected ?? expectedVersion;
  paintConnection();
}
let receivedConnectionEvent = false;
api.onChromeConnection((connected) => {
  receivedConnectionEvent = true;
  setConnection(connected);
});
api
  .chromeStatus()
  .then((status) => {
    if (receivedConnectionEvent) return;
    expectedVersion = status.expectedVersion;
    if (status.connected) setConnection(status);
    else paintConnection();
  })
  .catch(tell);
function render() {
  const rev = ++revision,
    w = selected(),
    ws = state.ws;
  const navScroll = root.querySelector('aside nav')?.scrollTop ?? 0;
  const oldVideo = root.querySelector('.movie-player');
  if (oldVideo) {
    oldVideo.pause();
    oldVideo.removeAttribute('src');
    oldVideo.load();
  }
  library.unmount();
  root.innerHTML =
    nav() +
    `<div class="content"><div class="top"><strong>${esc(ws?.name || '创作工作区')}　/　${state.settings ? '设置' : library.active ? '平台数据' : w ? '作品' : '总览'}</strong><span data-release-notice>${releaseLink()}</span>${syncStatus()}</div><main id="main" tabindex="-1">${ws?.warnings.length ? `<div class="warnings">${ws.warnings.map(esc).join('<br>')}</div>` : ''}${state.settings ? settingsPage() : !ws ? `<section class="panel welcome"><small class="over">LOCAL WORKSPACE</small><h1>打开你的创作工作区</h1><p>选择一个空文件夹开始，或打开之前初始化的工作区。</p><div class="actions">${action('init', '', '初始化工作区', 'primary')}${action('open', '', '打开工作区')}</div><small>作品、平台快照和 AGENTS.md 都保存在你选择的文件夹中。</small></section>` : library.active ? library.main() : w ? work(w) : overview()}</main></div>`;
  root.querySelector('follower-trend')?.show(ws.overview.trend, state.period);
  root.querySelector('aside nav').scrollTop = navScroll;
  if (library.active) {
    library
      .fill(() => rev === revision)
      .then(() => {
        if (rev === revision)
          root.querySelector('aside nav').scrollTop = navScroll;
      });
  }
  if (w)
    fill(w, rev).catch((e) => {
      if (rev === revision) {
        const b = document.querySelector('#source');
        if (b) b.textContent = '资料读取失败';
        tell(e);
      }
    });
}
// Re-read the active source tab even if the manifest snapshot is unchanged.
// Workspace selection, period, current tab and the separate create dialog stay in place.
api.onFilesChanged(async (message) => {
  if (message) return tell(message);
  const previous = state.ws;
  if (!previous || window.manuscript.editing) return;
  try {
    const next = await api.snapshot();
    if (state.ws !== previous || !next || window.manuscript.editing) return;
    const sideScroll = root.querySelector('aside nav')?.scrollTop ?? 0;
    const focused = root.contains(document.activeElement)
      ? document.activeElement.dataset
      : null;
    state.ws = next;
    // A background sync or manuscript edit must not restart a movie mid-playback.
    const movie = root.querySelector('.movie-player');
    if (movie && !movie.paused && selected()) return;
    render();
    root.querySelector('aside nav').scrollTop = sideScroll;
    if (focused?.action)
      root
        .querySelector(
          `[data-action="${CSS.escape(focused.action)}"][data-value="${CSS.escape(focused.value ?? '')}"]`,
        )
        ?.focus({ preventScroll: true });
  } catch (err) {
    tell(err);
  }
});
root.addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-action]');
  if (!b) return;
  const { action: a, value: v } = b.dataset;
  if (a === 'tree' || a === 'more-works') {
    const navScroll = root.querySelector('aside nav').scrollTop;
    const firstNew = state.workLimit;
    if (a === 'tree') {
      state.tree = !state.tree;
      state.workLimit = workPageSize;
    } else state.workLimit += workPageSize;
    // Only the sidebar changed. Leave playback and any unsaved editor intact.
    root.querySelector('aside').outerHTML = nav();
    root.querySelector('aside nav').scrollTop = navScroll;
    const focus = a === 'tree' ? root.querySelector('[data-action="tree"]') : root.querySelectorAll('.worklink')[firstNew];
    focus?.focus({ preventScroll: true });
    return;
  }
  if (a === 'period') {
    selectPeriod(Number(v));
    return;
  }
  if (
    (a === 'tab' && state.tab === v) ||
    (a === 'platform' && state.platform === v)
  )
    return;
  if (window.manuscript.editing) {
    if (!window.manuscript.leave()) return;
    render();
  }
  try {
    if (a === 'catalog-link') {
      await api.postLink(library.platform, v);
      return;
    }
    if (a.startsWith('catalog-')) {
      library.navigate(a, v);
      if (library.active) {
        state.settings = false;
        state.key = null;
      }
      render();
      return;
    }
    if (a === 'copy-extension') { await api.copyExtensionPath(); tell('扩展目录已复制，请在 Chrome 中选择「加载已解压的扩展程序」。'); return; }
    if (a === 'check-update') { release = await api.checkUpdate(); render(); tell(release.error || (release.available ? `有新版本 ${release.available}` : '当前已是最新稳定版。')); return; }
    if (a === 'open-release') { await api.openRelease(); return; }
    if (a === 'toggle-stats') { release.stats = await api.statistics(!release.stats?.enabled); render(); return; }
    if (a === 'manage-chrome') {
      await api.manageChrome();
      return;
    }
    if (a === 'pair-chrome') {
      await api.pairChrome();
      tell('已打开扩展检测页，请查看 Chrome。');
      return;
    }
    if (a === 'sync-failure-folder') {
      if (!(await api.syncFailureFolder())) tell('当前工作区暂无失败日志。');
      return;
    }
    if (a === 'sync-platforms') {
      if (otherSyncDisabled()) return;
      startingSync = true;
      paintConnection();
      try {
        const r = await api.syncPlatforms(v || null);
        state.ws = await api.snapshot();
        tell(
          v
            ? `${creatorLabels[v]}：${r.partialWarning ? '同步未完成，已保存' : '同步'} ${r.count} 条投稿（${r.withMetrics} 条有指标${r.detailCount !== undefined ? '，' + r.detailCount + ' 条本轮取得单篇详情' : ''}），${r.followers === undefined ? '未取得准确粉丝数' : fmt(r.followers) + ' 位粉丝'}。`
            : `本轮成功 ${r.success}，失败 ${r.failed}${r.partial ? `（其中 ${r.partial} 个已保存部分数据）` : ''}，跳过 ${r.skipped}。`,
        );
      } finally {
        startingSync = false;
        if (!window.manuscript.editing) render();
        else paintConnection();
      }
      return;
    }
    if (a === 'open' || a === 'init') {
      const ws = await api.choose(a);
      if (!ws) return;
      library.leave();
      library.expanded = false;
      state.ws = ws;
      state.workLimit = workPageSize;
      state.settings = false;
      state.key = null;
    } else if (a === 'settings') {
      library.leave();
      state.settings = true;
      state.key = null;
    } else if (a === 'refresh') state.ws = await api.snapshot();
    else if (a === 'overview') {
      library.leave();
      state.settings = false;
      state.key = null;
    } else if (a === 'work') {
      library.leave();
      state.settings = false;
      state.key = v;
      state.copyPlatform = null;
      state.tab = 'published';
      state.platform =
        selected().channels.find((c) => c.status === '已发布')?.id ||
        'bilibili';
    } else if (a === 'copy-platform') state.copyPlatform = v;
    else if (a === 'platform') state.platform = v;
    else if (a === 'tab') state.tab = v;
    else if (a === 'new') {
      dialog.querySelector('form').reset();
      dialog.querySelector('.form-error').textContent = '';
      const d = new Date();
      dialog.querySelector('[name=date]').value = new Date(
        +d - d.getTimezoneOffset() * 60000,
      )
        .toISOString()
        .slice(0, 10);
      dialog.showModal();
      return;
    } else if (a === 'folder') {
      await api.folder(state.key, v);
      return;
    } else if (a === 'link') {
      const c = selected().channels.find((c) => c.id === state.platform);
      await api.postLink(c.id, c.posts[Number(v)].post_id);
      return;
    }
    render();
    // A short arrival cue for an explicit navigation, never for a file watcher or sync tick.
    if (
      (a === 'tab' || a === 'platform') &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const panel = root.querySelector(
        a === 'platform' ? '.channel-layout .detail' : '.tabs + *',
      );
      panel?.animate(
        [
          { opacity: 0.65, transform: 'translateY(3px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 140, easing: 'ease-out' },
      );
    }
    root
      .querySelector(`[data-action="${a}"][data-value="${CSS.escape(v)}"]`)
      ?.focus({ preventScroll: true });
  } catch (e) {
    tell(e);
  }
});
dialog.querySelector('[data-close]').onclick = () => dialog.close();
dialog.querySelector('form').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.currentTarget,
    submit = f.querySelector('.primary');
  submit.disabled = true;
  try {
    const key = await api.create(f.elements.title.value, f.elements.date.value);
    state.ws = await api.snapshot();
    library.leave();
    Object.assign(state, {
      settings: false,
      key,
      tab: 'published',
      platform: 'bilibili',
      tree: true,
    });
    dialog.close();
    render();
  } catch (e) {
    f.querySelector('.form-error').textContent = e.message;
  } finally {
    submit.disabled = false;
  }
};
function releaseLink() {
  return release.available ? action('open-release', '', `新版 ${esc(release.available)} 可下载`) : '';
}
function showRelease(info) {
  release = info;
  if (state.settings) { render(); return; }
  const badge = root.querySelector('[data-release-notice]');
  if (badge) badge.innerHTML = releaseLink();
}
api.onRelease(showRelease);
api.releaseStatus().then(showRelease).catch(tell);
api
  .snapshot()
  .then((ws) => {
    state.ws = ws;
    render();
  })
  .catch((e) => {
    render();
    tell(e);
  });
