// Serialized into the dashboard tab by MV3. No page/session credentials leave the tab.
export async function readWechat(
  platform,
  probeOnly = false,
  page = 1,
  since = 0,
) {
  try {
    const mp = platform === 'weixin_mp';
    if (
      (!mp && platform !== 'weixin_channels') ||
      location.origin !==
        (mp ? 'https://mp.weixin.qq.com' : 'https://channels.weixin.qq.com')
    )
      throw Error('请登录对应的微信创作后台。');
    const exact = (v) => {
      if (typeof v === 'string' && /^\d+$/.test(v)) v = Number(v);
      return Number.isSafeInteger(v) && v >= 0 ? v : undefined;
    };
    const published = (v) =>
      exact(v) && v >= 946684800 && v <= Date.now() / 1000
        ? new Date(Number(v) * 1000).toISOString()
        : null;
    const decode = (s) =>
      typeof s === 'string'
        ? JSON.parse(s, (_k, v, ctx) =>
            typeof v === 'number' &&
            !Number.isSafeInteger(v) &&
            /^\d+$/.test(ctx?.source ?? '')
              ? ctx.source
              : v,
          )
        : s;
    async function read(path, body) {
      const stage = mp
        ? `公众号文章列表第 ${page} 页`
        : path.endsWith('/auth_data')
          ? '视频号账号核对'
          : `视频号作品列表第 ${page} 页`;
      const res = await fetch(path, {
        method: body ? 'POST' : 'GET',
        ...(body
          ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            }
          : {}),
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      });
      if (res.status === 401)
        throw Object.assign(Error(`${stage}：需要登录（HTTP 401）。`), {
          needsLogin: true,
        });
      if (!res.ok)
        throw Error(`${stage}：后台拒绝读取（HTTP ${res.status}）。`);
      const r = decode(await res.text());
      const code = mp ? r?.base_resp?.ret : r?.errCode;
      const suffix = /^-?\d{1,10}$/.test(String(code))
        ? `（平台码 ${code}）`
        : '';
      if (
        !mp &&
        path.endsWith('/auth/auth_data') &&
        ['300333', '300334', '300342'].includes(String(code))
      )
        throw Object.assign(Error(`${stage}：未登录或登录已失效${suffix}。`), {
          needsLogin: true,
        });
      if (
        (mp && r?.base_resp?.ret === 200003) ||
        (!mp && /未登录|请先登录|登录过期|not logged in/i.test(r?.errMsg ?? ''))
      )
        throw Object.assign(Error(`${stage}：登录已过期${suffix}。`), {
          needsLogin: true,
        });
      if (code == null) throw Error(`${stage}：后台未返回状态码。`);
      if (code !== 0) throw Error(`${stage}：后台未授权本次读取${suffix}。`);
      return r;
    }
    const metrics = (item, names) =>
      Object.fromEntries(
        Object.entries(names)
          .filter(([k]) => exact(item?.[k]) !== undefined)
          .map(([k, label]) => [label, exact(item[k])]),
      );
    let accountId, followers, more;
    const posts = [],
      seen = new Set();
    function add(post) {
      if (typeof post.title !== 'string' || !post.title.trim())
        throw Error('投稿缺少可识别的标题。');
      if (!seen.has(post.id)) {
        posts.push({ ...post, title: post.title.trim().slice(0, 500) });
        seen.add(post.id);
      }
    }
    if (mp) {
      const identity = () =>
        window.wx?.data?.user_name || window.wx?.data?.userName;
      accountId = identity();
      const token =
        window.wx?.data?.t ?? new URL(location.href).searchParams.get('token');
      if (!/^[1-9]\d*$/.test(token))
        return { needsLogin: true, error: '公众号尚未登录。' };
      if (typeof accountId !== 'string' || !/^[\w@.-]{3,128}$/.test(accountId))
        return { error: '公众号后台已打开，但未能确认当前账号标识。' };
      if (probeOnly) return { ready: true };
      const query = new URLSearchParams({
        sub: 'list',
        sub_action: 'list_ex',
        begin: String((page - 1) * 20),
        count: '20',
        type: '101_1',
        free_publish_type: '1',
        token,
        lang: 'zh_CN',
        f: 'json',
        ajax: '1',
      });
      const result = await read('/cgi-bin/appmsgpublish?' + query);
      const publishedPage = decode(result.publish_page),
        batches = publishedPage?.publish_list;
      if (!Array.isArray(batches)) throw Error('公众号已发表列表格式变化。');
      more = Number.isSafeInteger(publishedPage.total_count)
        ? (page - 1) * 20 + batches.length < publishedPage.total_count
        : batches.length >= 20;
      for (const batch of batches.slice(0, 20)) {
        const info = decode(batch.publish_info);
        if (!Array.isArray(info?.appmsgex))
          throw Error('公众号多图文列表格式变化。');
        for (const item of info.appmsgex) {
          if (item.is_deleted || item.del_status === 1) continue;
          const mid = String(item.appmsgid ?? ''),
            idx = String(item.itemidx ?? '');
          if (!/^[1-9]\d{0,19}$/.test(mid) || !/^[1-9]\d{0,2}$/.test(idx))
            throw Error('文章缺少准确消息 ID 或篇序号。');
          // Remove dashboard/session parameters before crossing the extension bridge.
          let publicUrl;
          try {
            const link = new URL(item.link.replaceAll('&amp;', '&'));
            if (
              link.hostname === 'mp.weixin.qq.com' &&
              !link.port &&
              !link.username &&
              !link.password &&
              (/^\/s\/[\w-]{8,64}$/.test(link.pathname) ||
                link.pathname === '/s')
            ) {
              const clean = new URL(link.pathname, 'https://mp.weixin.qq.com');
              if (link.pathname === '/s')
                for (const k of ['__biz', 'mid', 'idx', 'sn']) {
                  if (link.searchParams.has(k))
                    clean.searchParams.set(k, link.searchParams.get(k));
                }
              publicUrl = clean.href;
            }
          } catch {
            /* No public permalink. */
          }
          add({
            id: `${accountId}:${mid}:${idx}`,
            title: item.title,
            description: item.digest,
            url: publicUrl,
            coverUrl: item.cover,
            publishedAt: published(item.publish_time ?? info.sent_info?.time),
            metrics: metrics(item, {
              read_num: '阅读',
              old_like_num: '点赞',
              like_num: '在看',
              comment_num: '评论',
              share_num: '分享',
              collect_num: '收藏',
            }),
          });
        }
      }
      // The article selector above is not the owner's statistics page. Only
      // take an exact, explicitly labelled total from the account home card.
      function homeFollowers() {
        const labels =
          /^(?:总用户数|用户总数|粉丝总数|总粉丝数|关注者总数|关注人数|总关注人数|关注者|粉丝数)$/;
        for (const el of document.querySelectorAll('span,em,strong,dt,div,p')) {
          if (el.children.length || !labels.test(el.textContent.trim()))
            continue;
          for (
            let tile = el.parentElement, depth = 0;
            tile && depth < 3;
            tile = tile.parentElement, depth++
          ) {
            const parts = tile.innerText.trim().split(/\s+/).filter(Boolean);
            if (parts.length > 2) break;
            const num = parts.find((s) =>
              /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s),
            );
            if (
              parts.length === 2 &&
              parts.includes(el.textContent.trim()) &&
              num
            )
              return exact(num.replaceAll(',', ''));
          }
        }
        return exact(
          window.wx?.cgiData?.total_friend_cnt ??
            window.cgiData?.total_friend_cnt,
        );
      }
      // Dashboard HTML contains JSON assignments. Parse data, never execute the page scripts.
      const optionalDeadline = Date.now() + 16000;
      async function dashboardJson(path, params, pattern, field) {
        const budget = optionalDeadline - Date.now();
        if (budget <= 0) return;
        const res = await fetch(
          path + '?' + new URLSearchParams({ ...params, token, lang: 'zh_CN' }),
          {
            credentials: 'same-origin',
            redirect: 'error',
            cache: 'no-store',
            signal: AbortSignal.timeout(Math.min(5000, budget)),
          },
        );
        if (!res.ok) throw Error('微信统计页不可用');
        const html = await res.text();
        for (const match of html.matchAll(pattern)) {
          try {
            const data = decode(match[1]);
            if (data?.[field]) return data[field];
          } catch {
            /* not a JSON assignment */
          }
        }
      }
      const byKey = new Map(posts.map((p) => [p.id, p]));
      const basicFields = {
        read_num: '阅读',
        old_like_num: '点赞',
        like_num: '在看',
        comment_num: '评论',
        share_num: '分享',
        collect_num: '收藏',
      };
      try {
        const list = await dashboardJson(
          '/cgi-bin/appmsgpublish',
          { sub: 'list', begin: String((page - 1) * 20), count: '20' },
          /\bpublish_page\s*=\s*(\{[\s\S]*?\})\s*;/g,
          'publish_list',
        );
        for (const batch of (Array.isArray(list) ? list : []).slice(0, 20)) {
          let info = batch.publish_info;
          if (typeof info === 'string') {
            try {
              info = decode(info);
            } catch {
              info = decode(
                info.replaceAll('&quot;', '"').replaceAll('&amp;', '&'),
              );
            }
          }
          for (const item of info?.appmsg_info ?? []) {
            let idx = item.itemidx;
            if (!idx && typeof item.content_url === 'string') {
              try {
                idx = new URL(
                  item.content_url.replaceAll('&amp;', '&'),
                ).searchParams.get('idx');
              } catch {}
            }
            const post = byKey.get(`${accountId}:${item.appmsgid}:${idx}`);
            if (!post) continue;
            Object.assign(post.metrics, metrics(item, basicFields));
            post.publishedAt ??= published(
              item.line_info?.send_time ?? info.sent_info?.time,
            );
          }
        }
      } catch {
        /* Optional stats unavailable: keep confirmed articles and report coverage. */
      }
      followers = homeFollowers();
      if (identity() !== accountId) throw Error('读取期间公众号已切换。');
    } else {
      const base = '/cgi-bin/mmfinderassistant-bin/';
      const actor = async () =>
        (await read(base + 'auth/auth_data', { timestamp: Date.now() })).data
          ?.finderUser;
      const user = await actor();
      accountId = user?.finderUsername;
      if (
        typeof accountId !== 'string' ||
        !/^[\w.-]{1,128}@finder$/.test(accountId)
      )
        throw Error('视频号后台未返回可核对的账号 ID。');
      followers = exact(user.fansCount ?? user.fanCount);
      const list = (
        await read(base + 'post/post_list', {
          currentPage: page,
          pageSize: 20,
          timestamp: Date.now(),
        })
      ).data;
      const rows = list?.list;
      more = Number.isSafeInteger(list?.totalCount)
        ? page * 20 < list.totalCount
        : rows?.length >= 20;
      if (!Array.isArray(rows)) throw Error('视频号作品列表格式变化。');
      for (const item of rows.slice(0, 20)) {
        if (item.username && item.username !== accountId)
          throw Error('作品不属于当前视频号。');
        // Only accept explicit public/published evidence. Never guess the meaning of an unknown status enum.
        // Video assistant post-list enums: public=1 (follow=2, self=3), normal=1.
        if (
          item.visibleType !== 1 ||
          item.status !== 1 ||
          item.effectiveTime > Date.now() / 1000
        )
          continue;
        // A Finder list can expose either a decimal ID or the literal export/… ID.
        // Never reconstruct one from the title, or stringify an imprecise JS number.
        const candidates = [
          item.objectId,
          item.finder?.finderObjectId,
          item.exportId,
        ].map((v) =>
          typeof v === 'string' ? v : Number.isSafeInteger(v) ? String(v) : '',
        );
        const id =
          candidates.find((v) => /^[1-9]\d{0,19}$/.test(v)) ??
          candidates.find((v) => /^export\/[\w+/=-]{1,1024}$/.test(v));
        if (!id)
          throw Error(
            '视频号作品未返回可识别的数字或 export/ 标识，本次不写入。',
          );
        const desc = item.desc ?? item.objectDesc;
        // Current post_list uses a list of { shortTitle } records, not a string.
        const nestedTitle = Array.isArray(desc?.shortTitle)
          ? desc.shortTitle.find(
              (t) => typeof t?.shortTitle === 'string' && t.shortTitle.trim(),
            )?.shortTitle
          : undefined;
        const shortTitle = [
          nestedTitle,
          desc?.shortTitle,
          item.shortTitle,
          desc?.mpTitle,
        ].find((s) => typeof s === 'string' && s.trim());
        add({
          id,
          title: shortTitle || '视频号作品',
          description: desc?.description,
          coverUrl: desc?.media?.[0]?.thumbUrl,
          publishedAt: published(
            item.publishTime ?? (item.effectiveTime || item.createTime),
          ),
          metrics: metrics(item, {
            readCount: '播放',
            likeCount: '推荐',
            commentCount: '评论',
            favCount: '喜欢',
            forwardCount: '转发',
          }),
        });
      }
      if (!since && rows.length && !posts.length)
        throw Error('视频号未返回可确认公开发表的作品，本次未写入。');
      if ((await actor())?.finderUsername !== accountId)
        throw Error('读取期间视频号已切换。');
    }
    if (!since && !posts.length && followers === undefined)
      throw Error('本次没有可保存的投稿或粉丝数。');
    return {
      platform,
      accountId,
      posts,
      more,
      ...(followers === undefined ? {} : { followers }),
    };
  } catch (err) {
    // A request/parse exception may contain a dashboard URL or response excerpt.
    return {
      ...(err.needsLogin === true ? { needsLogin: true } : {}),
      error: /^(微信|请|公众号|文章|视频号|作品|读取期间|本次|投稿)/.test(
        err.message,
      )
        ? err.message.slice(0, 120)
        : '微信后台响应不可读，请检查登录状态或页面版本。',
    };
  }
}
