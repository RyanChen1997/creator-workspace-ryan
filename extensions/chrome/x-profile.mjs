// MV3 serializes this function into the dedicated tab's isolated world.
export async function readXProfile() {
  try {
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const waitFor = async (fn) => {
      const end = Date.now() + 12000;
      do {
        const value = fn();
        if (value) return value;
        await pause(250);
      } while (Date.now() < end);
      throw Error('X 未显示当前账号的个人资料或帖子，请检查登录及页面提示。');
    };
    const self = () =>
      document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
    const link = await waitFor(self),
      url = new URL(link.href);
    if (
      location.origin !== 'https://x.com' ||
      url.origin !== location.origin ||
      !/^\/[a-z\d_]{1,15}$/i.test(url.pathname)
    )
      throw Error('无法确认 X 当前账号。');
    const path = url.pathname.toLowerCase(),
      accountId = path.slice(1);
    if (location.pathname.toLowerCase() !== path) link.click();
    const column = () =>
      document.querySelector('[data-testid="primaryColumn"]');
    const scope = await waitFor(() => {
      const col = column();
      return (
        location.pathname.toLowerCase() === path &&
        col?.querySelector('[data-testid="UserName"]') &&
        col.querySelector(
          'article[data-testid="tweet"], [data-testid="emptyState"]',
        ) &&
        col
      );
    });
    const check = () => {
      if (
        self()?.href !== url.href ||
        location.pathname.toLowerCase() !== path ||
        !column()?.querySelector('[data-testid="UserName"]')
      )
        throw Error('读取期间 X 账号或页面发生切换，本轮未保存。');
    };
    const number = (text) => {
      const s = text?.trim();
      if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s)) return undefined;
      const n = Number(s.replaceAll(',', ''));
      return Number.isSafeInteger(n) ? n : undefined;
    };
    const followersEl = [...scope.querySelectorAll('a')].find((a) =>
      [path + '/followers', path + '/verified_followers'].includes(
        a.pathname.toLowerCase(),
      ),
    );
    const followers = number(followersEl?.querySelector('span')?.textContent);
    // Parse named, exact counts only. A public view is not necessarily an analytics impression.
    const labels = {
      回复: /^(?:repl(?:y|ies)|回[复覆])$/i,
      转发: /^(?:reposts?|retweets?|转发|轉發|轉推)$/i,
      点赞: /^(?:likes?|点赞|喜[欢歡]|個喜歡)$/i,
      收藏: /^(?:bookmarks?|书签|書籤|收藏)$/i,
      浏览量: /^(?:views?|浏览量?|瀏覽量?|查看|观看|觀看)$/i,
      曝光: /^(?:impressions?|曝光(?:量|次数)?|展示次数)$/i,
    };
    function labelled(metrics, text) {
      for (const part of (text ?? '').split(/,(?!\d)|[，、;；。]|\.\s+/)) {
        const m =
          /^\s*(\d[\d,]*)\s*(?:次|条|則|个|個)?\s*([a-z\u3400-\u9fff]+)\s*$/i.exec(
            part,
          );
        if (!m) continue;
        const value = number(m[1]),
          name = Object.keys(labels).find((k) => labels[k].test(m[2]));
        if (value !== undefined && name) metrics[name] = value;
      }
    }
    function readPost(row) {
      // Exclude quote cards and nested posts, also when both authors are the same.
      const own = (selector) =>
        [...row.querySelectorAll(selector)].filter((el) => {
          if (el.closest('article') !== row) return false;
          for (let p = el; p && p !== row; p = p.parentElement) {
            if (
              p.matches('[data-testid="quoteTweet"]') ||
              (p.matches('[role="link"]:not(a)') &&
                p.querySelector(
                  '[data-testid="User-Name"], [data-testid="tweetText"]',
                ))
            )
              return false;
          }
          return true;
        });
      const time = own('[data-testid="User-Name"] time')[0],
        permalink = time?.closest('a');
      const match =
        permalink?.origin === location.origin &&
        /^\/([\w]+)\/status\/([1-9]\d{0,19})$/.exec(permalink.pathname);
      if (!match || match[1].toLowerCase() !== accountId) return;
      const id = match[2],
        text = own('[data-testid="tweetText"]')[0]?.textContent?.trim();
      let coverUrl, mediaKind;
      for (const el of own(
        'video[poster], [data-testid="tweetPhoto"] img, [data-testid="videoPlayer"] img, [data-testid="card.wrapper"] img',
      )) {
        const src = el.poster || el.currentSrc || el.src;
        if (!src) continue;
        const u = new URL(src, location.href);
        if (
          u.origin !== 'https://pbs.twimg.com' ||
          u.username ||
          u.password ||
          !/^\/(?:media|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb|card_img)\//.test(
            u.pathname,
          )
        )
          continue;
        coverUrl = u.href;
        mediaKind =
          el.tagName === 'VIDEO' || u.pathname.includes('video_thumb/')
            ? '视频帖'
            : '图片帖';
        break;
      }
      if (!text && !coverUrl) return;
      const metrics = {};
      for (const el of own('[role="group"][aria-label]'))
        labelled(metrics, el.getAttribute('aria-label'));
      for (const [testId, name] of [
        ['reply', '回复'],
        ['retweet', '转发'],
        ['unretweet', '转发'],
        ['like', '点赞'],
        ['unlike', '点赞'],
        ['bookmark', '收藏'],
        ['removeBookmark', '收藏'],
      ]) {
        const el = own(`[data-testid="${testId}"]`)[0];
        if (!el) continue;
        labelled(metrics, el.getAttribute('aria-label'));
        const n = number(el.textContent);
        if (n !== undefined) metrics[name] = n;
      }
      const analytics = own('a[href*="/analytics"]').find(
        (a) =>
          a.origin === location.origin &&
          a.pathname.endsWith(`/status/${id}/analytics`),
      );
      if (analytics) {
        labelled(metrics, analytics.getAttribute('aria-label'));
        const n = number(analytics.textContent);
        if (
          n !== undefined &&
          metrics['曝光'] === undefined &&
          metrics['浏览量'] === undefined
        )
          metrics['浏览量'] = n;
      }
      return {
        id,
        title: text?.slice(0, 500) || `${mediaKind} · #${id}`,
        description: text?.slice(0, 20000) ?? null,
        publishedAt: time.dateTime,
        analyticsAvailable: Boolean(analytics),
        metrics,
        coverUrl,
      };
    }
    // X virtualizes its timeline: retain confirmed rows before each bounded scroll.
    const seen = new Map();
    for (let screen = 0; screen < 6; screen++) {
      check();
      for (const row of column().querySelectorAll(
        'article[data-testid="tweet"]',
      )) {
        if (row.parentElement?.closest('article')) continue;
        const post = readPost(row);
        if (post && !seen.has(post.id)) seen.set(post.id, post);
        if (seen.size === 20) break;
      }
      const doc = document.scrollingElement;
      if (
        screen === 5 ||
        seen.size === 20 ||
        !doc ||
        doc.scrollHeight <= innerHeight
      )
        break;
      const before = scrollY,
        height = doc.scrollHeight;
      window.scrollBy(0, Math.max(500, innerHeight - 80));
      await pause(850);
      if (scrollY === before && doc.scrollHeight === height) break;
    }
    check();
    if (!seen.size && followers === undefined)
      throw Error('X 没有可确认的本人帖子或准确粉丝数。');
    return {
      platform: 'x',
      accountId,
      posts: [...seen.values()],
      ...(followers === undefined ? {} : { followers }),
    };
  } catch (e) {
    return { error: e.message };
  }
}
