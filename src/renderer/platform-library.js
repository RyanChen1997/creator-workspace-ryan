'use strict';
// A separate, read-only route. A platform submission never creates a local work.
function createPlatformLibrary({ api, esc, action, logo, fmt, ws, error }) {
  const lib = {
    active: false,
    expanded: false,
    platform: null,
    page: 0,
  };
  let cacheOwner,
    listing,
    observer,
    images = new Map();
  const platforms = () => ws()?.overview.platforms ?? [];
  const current = () => platforms().find((p) => p.id === lib.platform);
  const headline = (p) =>
    `<div class="heading catalog-heading"><div><small class="over">PLATFORM LIBRARY</small><div class="catalog-heading-line"><h1>${p ? esc(p.name) : '平台数据'}</h1>${p ? `<span class="catalog-total">${fmt(p.postCount)} 条投稿</span>` : ''}</div></div></div>`;
  const pic = (p) =>
    `<span class="submission-cover" role="img" aria-label="${esc(p.title)}的线上封面"><small>${p.cover_file ? '载入封面…' : '暂无封面'}</small>${p.cover_file ? `<img data-library-cover="${esc(p.post_id)}" alt="" hidden>` : ''}</span>`;
  function nav() {
    if (!ws()) return '';
    return (
      action(
        'catalog-tree',
        '',
        '▤　平台数据 <small>' + (lib.expanded ? '▾' : '▸') + '</small>',
        'nav ' + (lib.active && !lib.platform ? 'active' : ''),
        `aria-expanded="${lib.expanded}"`,
      ) +
      (lib.expanded
        ? `<div class="catalog-tree">${platforms()
            .map((p) => {
              const selected = lib.active && lib.platform === p.id;
              return action(
                'catalog-branch',
                p.id,
                `${logo(p)}<b>${esc(p.name)}</b><small>${p.postCount} 条</small>`,
                'catalog-branch ' + (selected ? 'current' : ''),
                selected ? 'aria-current="page"' : '',
              );
            })
            .join('')}</div>`
        : '')
    );
  }
  function main() {
    const p = current();
    return (
      headline(p) +
      '<div id="catalog-view" aria-live="polite">正在读取投稿…</div>'
    );
  }
  function postTable(posts) {
    const keys = new Set(posts.flatMap((p) => Object.keys(p.metrics)));
    const priority = [
      '播放',
      '观看',
      '阅读',
      '展示',
      '点赞',
      '收藏',
      '互动率',
      '3秒跳出率',
      '播放转粉率',
      '封标点击表现',
      '封标点击评分',
    ];
    const columns = [
      ...priority.filter((k) => keys.has(k)),
      ...[...keys].filter((k) => !priority.includes(k)),
    ];
    const row = (p) => {
      const label = esc(p.title),
        date =
          p.published_at && Number.isFinite(Date.parse(p.published_at))
            ? new Date(p.published_at).toLocaleDateString('zh-CN')
            : null;
      const name = p.url
        ? action(
            'catalog-link',
            p.post_id,
            label,
            'submission-title link',
            `title="${label}"`,
          )
        : `<span class="submission-title" title="${label}" tabindex="0">${label}</span>`;
      const cells = columns
        .map(
          (k, i) =>
            `<td${i === 0 ? ' class="lead-value"' : ''}>${Object.hasOwn(p.metrics, k) ? fmt(p.metrics[k]) : '<span class="no-value" aria-label="本次未采集">—</span>'}</td>`,
        )
        .join('');
      return `<tr class="submission-row"><th scope="row"><div class="submission-id">${pic(p)}<div class="submission-name">${name}<small>${esc(p.post_id)}${date ? ' · ' + esc(date) : ''}</small>${p.detailAt && p.detailAt !== p.at ? `<small title="${esc(p.detailAt)}">详情沿用 ${esc(new Date(p.detailAt).toLocaleString('zh-CN'))}</small>` : ''}</div></div></th>${cells}</tr>`;
    };
    return `<div class="submission-scroll" role="region" aria-label="投稿数据表，可滚动" tabindex="0"><table class="submission-table" aria-label="已同步投稿"><thead><tr><th scope="col">稿件</th>${columns.map((k) => `<th scope="col">${esc(k)}</th>`).join('')}</tr></thead><tbody>${posts.map(row).join('')}</tbody></table></div>`;
  }
  function pager(result) {
    const pages = Math.ceil(result.total / result.size);
    return pages <= 1
      ? ''
      : `<div class="tools catalog-pages">${action('catalog-page', result.page - 1, '上一页', '', result.page === 0 ? 'disabled' : '')}<small>${result.page + 1} / ${pages}</small>${action('catalog-page', result.page + 1, '下一页', '', result.page + 1 === pages ? 'disabled' : '')}</div>`;
  }
  function hydrate(isCurrent) {
    const nodes = document.querySelectorAll('[data-library-cover]');
    if (!nodes.length) return;
    const cache = images,
      platform = lib.platform;
    observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting || !isCurrent()) continue;
          observer.unobserve(e.target);
          const img = e.target.querySelector('img'),
            id = img.dataset.libraryCover;
          if (!cache.has(id))
            cache.set(
              id,
              api.onlineCover(platform, id).catch(() => null),
            );
          cache.get(id).then((url) => {
            if (!img.isConnected || !isCurrent()) return;
            const caption = img.previousElementSibling;
            caption.textContent = '暂无封面';
            if (!url) return;
            img.onload = () => {
              caption.hidden = true;
              img.hidden = false;
            };
            img.onerror = () => {
              img.hidden = true;
              caption.hidden = false;
            };
            img.src = url;
          });
        }
      },
      { rootMargin: '180px' },
    );
    nodes.forEach((img) => observer.observe(img.parentElement));
  }
  function unmount() {
    observer?.disconnect();
    observer = null;
  }
  async function fill(isCurrent) {
    if (!lib.active || !lib.platform) return;
    const view = document.querySelector('#catalog-view');
    if (!view) return;
    const id = lib.platform,
      owner = ws();
    if (
      cacheOwner !== owner ||
      listing?.id !== id ||
      listing?.page !== lib.page
    ) {
      cacheOwner = owner;
      images = new Map();
      listing = {
        id,
        page: lib.page,
        promise: api.platformPosts(id, lib.page),
      };
    }
    try {
      const r = await listing.promise;
      if (!isCurrent()) return;
      lib.page = r.page;
      view.innerHTML = r.posts.length
        ? `${postTable(r.posts)}${pager(r)}`
        : `<section class="panel"><h2>暂无已同步投稿</h2><p class="hint">当前工作区还没有${esc(current().name)}的投稿记录。</p></section>`;
      hydrate(isCurrent);
    } catch (e) {
      if (isCurrent()) {
        listing = null;
        view.textContent = '投稿读取失败。';
        error(e);
      }
    }
  }
  function leave() {
    lib.active = false;
    lib.platform = null;
    lib.page = 0;
    listing = null;
    images = new Map();
  }
  function navigate(a, v) {
    if (a === 'catalog-tree') {
      lib.expanded = !lib.expanded;
      if (lib.expanded && !lib.active) {
        lib.active = true;
        lib.platform = (
          platforms().find((p) => p.postCount > 0) ?? platforms()[0]
        )?.id;
      }
      return;
    }
    lib.active = true;
    if (a === 'catalog-branch') {
      lib.platform = v;
      lib.expanded = true;
      lib.page = 0;
    } else if (a === 'catalog-page') {
      lib.page = Number(v);
    }
  }
  return Object.assign(lib, { nav, main, fill, unmount, leave, navigate });
}
