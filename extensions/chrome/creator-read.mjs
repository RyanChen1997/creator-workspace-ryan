// Runs on the platform's own dashboard tab. Keep this function self-contained:
// MV3 serializes the function, not its module scope. Only fixed first-party GETs.
export async function readCreator(platform, testGet, page = 1, cursor = '0') {
  try {
    const xhs = platform === 'xiaohongshu';
    if (!xhs && platform !== 'douyin') throw Error('未知创作平台');
    const name = xhs ? '小红书' : '抖音',
      origin = xhs
        ? 'https://creator.xiaohongshu.com'
        : 'https://creator.douyin.com';
    const request =
      testGet ??
      (async (route) => {
        if (location.origin !== origin)
          throw Error('创作中心未登录或已跳转，请先在 Chrome 登录。');
        const res = await fetch(origin + route, {
          method: 'GET',
          credentials: 'same-origin',
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok)
          throw Error(
            `创作中心返回 HTTP ${res.status}，请检查登录状态或页面提示。`,
          );
        // Never round a 19-digit author/video ID through a JS double.
        return JSON.parse(await res.text(), (_k, v, ctx) =>
          typeof v === 'number' &&
          Number.isInteger(v) &&
          !Number.isSafeInteger(v) &&
          /^\d+$/.test(ctx?.source ?? '')
            ? ctx.source
            : v,
        );
      });
    async function read(route, stage) {
      try {
        const r = await request(route);
        if (
          r?.code === -100 ||
          /未登录|请先登录|not logged in/i.test(r?.msg ?? r?.status_msg ?? '')
        )
          throw Error('平台登录已过期');
        if (
          !r ||
          typeof r !== 'object' ||
          r.success === false ||
          (r.code != null && r.code !== 0) ||
          (r.status_code != null && r.status_code !== 0)
        )
          throw Error('后台拒绝读取或登录已失效');
        return r;
      } catch (e) {
        throw Error(
          `${name}「${stage}」读取失败：${String(e.message ?? e).slice(0, 150)}`,
        );
      }
    }
    const id = (v) =>
      typeof v === 'string'
        ? v.trim()
        : Number.isSafeInteger(v)
          ? String(v)
          : '';
    const number = (v) => {
      if (typeof v === 'string' && /^\d+$/.test(v)) v = Number(v);
      return Number.isSafeInteger(v) && v >= 0 ? v : undefined;
    };
    const metric = (obj, fields) =>
      Object.fromEntries(
        Object.entries(fields).flatMap(([key, label]) => {
          const v = number(obj?.[key]);
          return v === undefined ? [] : [[label, v]];
        }),
      );
    const date = (t) => {
      const n = number(t);
      if (!n) return null;
      const ms = n < 1e11 ? n * 1000 : n;
      return ms >= 946684800000 && ms <= Date.now()
        ? new Date(ms).toISOString()
        : null;
    };
    const firstString = (...xs) =>
      xs.find((v) => typeof v === 'string' && v.trim()) ?? null;
    const actor = async () => {
      if (xhs) {
        const p = (await read('/api/galaxy/user/info', '账号')).data;
        return { id: id(p?.userId ?? p?.user_id) };
      }
      const p = await read('/web/api/media/user/info/?aid=1128', '账号');
      const u = p.user_info ?? p.user;
      return { id: id(u?.uid), fans: number(u?.follower_count) };
    };
    const user = await actor();
    if (!(xhs ? /^[a-f\d]{24}$/i : /^[1-9]\d{0,23}$/).test(user.id))
      throw Error(`${name}未返回可核对的账号 ID；不按昵称写库。`);
    // The analytics page requests its own list when entered. Observe only that
    // GET response on our temporary tab: never read headers, cookies or sign a request.
    async function noteList() {
      const endpoint = '/api/galaxy/creator/datacenter/note/analyze/list';
      if (testGet)
        return read(
          endpoint + '?type=0&page_size=20&page_num=' + page,
          '笔记分析',
        );
      return new Promise((resolve, reject) => {
        const pager = [...document.querySelectorAll('.d-pagination')].find(
          (el) => el.getClientRects().length,
        );
        const pageCount = Number(
          /(\d+)\s*页/.exec(
            pager?.querySelector('.d-pagination-total')?.textContent ?? '',
          )?.[1],
        );
        if (page > 1 && pageCount > 0 && page > pageCount) {
          resolve({ data: { note_infos: [], has_more: false } });
          return;
        }
        const numbered = [
          ...(pager?.querySelectorAll('.d-pagination-page-content') ?? []),
        ]
          .find((el) => el.textContent.trim() === String(page))
          ?.closest('.d-pagination-page');
        const next =
          page > 1 &&
          (numbered ||
            [
              ...document.querySelectorAll(
                'button, [role="button"], .el-pagination .btn-next, .ant-pagination-next',
              ),
            ].find(
              (e) =>
                e.getClientRects().length &&
                (e.matches('.btn-next,.ant-pagination-next') ||
                  /^(?:下一页|next page)$/i.test(
                    (
                      e.getAttribute('aria-label') ||
                      e.title ||
                      e.textContent
                    ).trim(),
                  )),
            ));
        if (
          page > 1 &&
          (!next ||
            next.disabled ||
            next.classList.contains('disabled') ||
            next.getAttribute('aria-disabled') === 'true')
        ) {
          resolve({
            data: { note_infos: [] },
            // A disabled control is not proof that the previous page was the last.
            blocked: 'source',
          });
          return;
        }
        const originalFetch = window.fetch,
          originalOpen = XMLHttpRequest.prototype.open;
        const matches = (url) => {
          try {
            const u = new URL(url, location.href);
            return (
              u.origin === origin &&
              u.pathname === endpoint &&
              (u.searchParams.get('page_num') ?? '1') === String(page)
            );
          } catch {
            return false;
          }
        };
        const restore = () => {
          clearTimeout(timer);
          if (window.fetch === observeFetch) window.fetch = originalFetch;
          if (XMLHttpRequest.prototype.open === observeOpen)
            XMLHttpRequest.prototype.open = originalOpen;
        };
        const finish = (ok, body) => {
          restore();
          if (
            ok &&
            body &&
            body.success !== false &&
            (body.code == null || body.code === 0) &&
            Array.isArray(body.data?.note_infos)
          )
            resolve(
              pageCount > 0
                ? {
                    ...body,
                    data: { ...body.data, has_more: page < pageCount },
                  }
                : body,
            );
          else
            reject(
              Error(
                '小红书笔记分析页未返回可读列表。请确认页面能正常显示，不会重试被拒绝的请求。',
              ),
            );
        };
        const timer = setTimeout(() => finish(false), 18000);
        function observeFetch(...args) {
          const promise = originalFetch.apply(this, args);
          if (
            matches(args[0]?.url ?? args[0]) &&
            String(
              args[1]?.method ?? args[0]?.method ?? 'GET',
            ).toUpperCase() === 'GET'
          )
            promise
              .then((r) =>
                r.ok
                  ? r
                      .clone()
                      .json()
                      .then((b) => finish(true, b))
                  : finish(false),
              )
              .catch(() => finish(false));
          return promise;
        }
        function observeOpen(method, url, ...rest) {
          if (String(method).toUpperCase() === 'GET' && matches(url))
            this.addEventListener(
              'load',
              () => {
                try {
                  finish(
                    this.status === 200,
                    this.responseType === 'json'
                      ? this.response
                      : JSON.parse(this.responseText),
                  );
                } catch {
                  finish(false);
                }
              },
              { once: true },
            );
          return originalOpen.call(this, method, url, ...rest);
        }
        try {
          window.fetch = observeFetch;
          XMLHttpRequest.prototype.open = observeOpen;
          if (page > 1) {
            next.click();
            return;
          }
          history.pushState(
            {},
            '',
            '/statistics/data-analysis?source=official',
          );
          window.dispatchEvent(new PopStateEvent('popstate'));
        } catch {
          finish(false);
        }
      });
    }
    let rows,
      more,
      blocked,
      nextCursor,
      followers = user.fans;
    if (xhs) {
      const profile = (
        await read('/api/galaxy/creator/home/personal_info', '粉丝')
      ).data;
      followers = number(profile?.fans_count);
      const list = await noteList();
      rows = list.data?.note_infos;
      blocked = list.blocked;
      if (!rows?.length && list.data?.has_more) blocked = 'source';
      more =
        rows?.length > 0 &&
        !(
          list.data.has_more === false ||
          list.data.has_more === 0 ||
          (Number.isSafeInteger(list.data.total) &&
            page * rows.length >= list.data.total)
        );
    } else {
      if (!/^\d{1,24}$/.test(String(cursor))) throw Error('抖音分页游标无效。');
      const list = await read(
        `/janus/douyin/creator/pc/work_list?status=1&count=20&max_cursor=${cursor}`,
        '已发布作品',
      );
      rows = list.data?.work_list ?? list.aweme_list;
      const flag = list.data?.has_more ?? list.has_more;
      more = flag === undefined ? rows?.length >= 20 : Boolean(Number(flag));
      nextCursor = id(list.max_cursor ?? list.data?.max_cursor);
      if (
        more &&
        (!/^\d{1,24}$/.test(nextCursor) || nextCursor === String(cursor))
      )
        blocked = nextCursor === String(cursor) ? 'stalled' : 'source';
    }
    if (!Array.isArray(rows))
      throw Error(`${name}投稿列表格式变化，本次未入库。`);
    const posts = [],
      seen = new Set();
    let excluded = 0;
    for (const item of rows.slice(0, 20)) {
      if (!item || typeof item !== 'object') throw Error('投稿数据格式异常');
      if (
        xhs &&
        (item.is_draft === true ||
          (item.audit_status != null && Number(item.audit_status) !== 1))
      ) {
        excluded++;
        continue;
      }
      if (!xhs) {
        const s = item.status;
        if (typeof s === 'number' && s !== 1) {
          excluded++;
          continue;
        }
        if (
          s?.in_reviewing ||
          s?.is_private ||
          s?.private_status > 0 ||
          s?.is_delete ||
          s?.is_prohibited ||
          item.is_draft ||
          item.timer?.status === 0 ||
          Number(item.public_time) > Date.now() / 1000
        ) {
          excluded++;
          continue;
        }
      }
      const owner = id(xhs ? item.user_id : item.author?.uid);
      if (owner && owner !== user.id) {
        excluded++;
        continue;
      }
      const key = id(xhs ? item.id : item.aweme_id),
        title = xhs
          ? item.title
          : firstString(item.item_title, item.title, item.desc);
      if (
        !(xhs ? /^[a-f\d]{24}$/i : /^[1-9]\d{0,23}$/).test(key) ||
        typeof title !== 'string' ||
        !title.trim()
      )
        throw Error(`${name}稿件缺少准确 ID 或标题，本次未入库。`);
      if (seen.has(key)) continue;
      seen.add(key);
      const metrics = xhs
        ? metric(item, {
            imp_count: '曝光',
            read_count: '观看',
            like_count: '点赞',
            fav_count: '收藏',
            comment_count: '评论',
            share_count: '分享',
            increase_fans_count: '涨粉',
          })
        : metric(item.statistics, {
            play_count: '播放',
            digg_count: '点赞',
            collect_count: '收藏',
            comment_count: '评论',
            share_count: '分享',
            forward_count: '转发',
          });
      if (
        xhs &&
        Number.isFinite(item.coverClickRate) &&
        item.coverClickRate >= 0 &&
        item.coverClickRate <= 1
      )
        metrics['封面点击率'] =
          `${Number((item.coverClickRate * 100).toFixed(2))}%`;
      if (xhs && Number.isFinite(item.view_time_avg) && item.view_time_avg >= 0)
        metrics['平均观看时长'] = `${item.view_time_avg}秒`;
      const src = xhs
        ? firstString(
            item.cover_url,
            item.cover,
            item.cover?.url,
            item.image_url,
            item.images_list?.[0]?.url,
          )
        : firstString(
            item.video?.cover?.url_list?.[0],
            item.video?.origin_cover?.url_list?.[0],
            item.images?.[0]?.url_list?.[0],
            item.cover_url,
          );
      posts.push({
        id: key,
        title: title.trim(),
        description: firstString(item.desc, item.description),
        coverUrl: src,
        // Published aweme_list records use create_time as the displayed post timestamp.
        // Do not apply that fallback to an unrecognised state, a draft or a scheduled item.
        publishedAt: xhs
          ? date(item.post_time)
          : (date(item.public_time) ??
            (Number(item.status_value) === 102 || item.status === 1
              ? date(item.create_time)
              : null)),
        metrics,
      });
    }
    if ((await actor()).id !== user.id)
      throw Error('读取期间账号发生切换，未保存本轮结果。');
    if (page === 1 && !posts.length && followers === undefined && !more)
      throw Error('没有可保存的粉丝数或投稿记录。');
    return {
      platform,
      accountId: user.id,
      ...(followers === undefined ? {} : { followers }),
      posts,
      nextCursor,
      more,
      blocked,
      excluded,
    };
  } catch (e) {
    if (testGet) throw e;
    return { error: String(e.message ?? e).slice(0, 220) };
  }
}
