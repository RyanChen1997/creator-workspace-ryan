// Parse in Chromium (the extension service worker has no DOMParser).
export function parseChannelFeed(channelId, xml) {
  const atom = 'http://www.w3.org/2005/Atom',
    yt = 'http://www.youtube.com/xml/schemas/2015',
    media = 'http://search.yahoo.com/mrss/';
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const feed = doc.documentElement;
  const child = (el, ns, name) =>
    [...el.children].find((e) => e.namespaceURI === ns && e.localName === name);
  const owner = (el) => {
    const id = child(el, yt, 'channelId')?.textContent;
    // Feeds may omit the UC prefix in yt:channelId; author URI includes it.
    return id === channelId || 'UC' + id === channelId;
  };
  if (
    !/^UC[\w-]{22}$/.test(channelId) ||
    location.origin !== 'https://studio.youtube.com' ||
    location.pathname.split('/')[2] !== channelId ||
    feed.namespaceURI !== atom ||
    feed.localName !== 'feed' ||
    !owner(feed)
  )
    return { error: 'YouTube 订阅源与 Studio 当前频道不符。' };
  const posts = [];
  for (const el of [...feed.children]
    .filter((e) => e.namespaceURI === atom && e.localName === 'entry')
    .slice(0, 20)) {
    const id = child(el, yt, 'videoId')?.textContent,
      title = child(el, atom, 'title')?.textContent?.trim();
    if (!owner(el) || !/^[\w-]{11}$/.test(id ?? '') || !title)
      return { error: 'YouTube 视频标识或所属频道异常。' };
    const field = (n) => el.getElementsByTagNameNS(media, n)[0];
    const views = field('statistics')?.getAttribute('views');
    posts.push({
      id,
      title,
      description: field('description')?.textContent,
      coverUrl: field('thumbnail')?.getAttribute('url'),
      publishedAt: child(el, atom, 'published')?.textContent,
      metrics:
        /^\d+$/.test(views ?? '') && Number.isSafeInteger(Number(views))
          ? { 播放: Number(views) }
          : {},
    });
  }
  return {
    platform: 'youtube',
    accountId: channelId,
    posts,
    ordered: false, // Even an all-old feed must be cross-checked against the owned Studio list.
    more: true, // Atom has no continuation or reliable end-of-inventory marker.
  };
}
export async function collectYoutube(tab) {
  const id = new URL(tab.url).pathname.match(
    /^\/channel\/(UC[\w-]{22})(?:\/|$)/,
  )?.[1];
  if (!id) throw Error('请先在 Chrome 登录 YouTube Studio 并选择频道。');
  const res = await fetch(
    'https://www.youtube.com/feeds/videos.xml?channel_id=' + id,
    {
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    },
  );
  if (!res.ok) throw Error(`YouTube 频道订阅源返回 HTTP ${res.status}。`);
  const xml = await res.text();
  if (xml.length > 1024 * 1024) throw Error('YouTube 订阅源过大。');
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    injectImmediately: true,
    func: parseChannelFeed,
    args: [id, xml],
  });
  return frame?.result;
}
