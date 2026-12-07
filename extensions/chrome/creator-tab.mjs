import { readCreator } from './creator-read.mjs';
import { readWechat } from './wechat-read.mjs';
import { readXContent, xContent, xContentRedirect, addXOverview } from './x-dashboard.mjs';
import { enrichXAnalytics } from './x-analytics.mjs';
import { collectYoutube } from './youtube-feed.mjs';
import { studioHistoryPage } from './youtube-history.mjs';
import { enrichXhsCopy } from './xhs-copy.mjs';
import { enrichWorkPanels } from './work-panels.mjs';
import { enrichChannels } from './channels-detail.mjs';
import { enrichMp } from './mp-detail.mjs';
import { readRecent, windowMs } from './recent-history.mjs';
export const landing = Object.freeze({
  xiaohongshu: 'https://creator.xiaohongshu.com/statistics',
  douyin: 'https://creator.douyin.com/creator-micro/content/manage',
  weixin_channels: 'https://channels.weixin.qq.com/platform/post/list',
  weixin_mp: 'https://mp.weixin.qq.com/',
  x: xContent,
  youtube: 'https://studio.youtube.com/',
});
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function mpRead(
  tabId,
  probeOnly = false,
  page = 1,
  since = Date.now() - windowMs,
) {
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: readWechat,
    args: ['weixin_mp', probeOnly, page, since],
  });
  return frame?.result;
}
// This runs only for a manual sync and only in the tab we created. Leave it
// open once handed to the user, even if the job times out or they switch tabs.
async function loginAndReadMp(tabId, until) {
  const tab = await chrome.tabs.update(tabId, {
    url: landing.weixin_mp,
    active: true,
  });
  await chrome.windows.update(tab.windowId, { focused: true });
  let identityError;
  while (Date.now() < until) {
    await pause(750);
    const info = await chrome.tabs.get(tabId).catch(() => null);
    if (!info) throw Error('公众号登录页已关闭，本轮同步已取消。');
    if (info.status !== 'complete' || !info.url?.startsWith(landing.weixin_mp))
      continue;
    // Probe only page state; do not poll the article API during login.
    const state = await mpRead(tabId, true).catch(() => null);
    if (state?.ready) {
      const result = await mpRead(tabId);
      if (result?.needsLogin)
        throw Error('公众号登录尚未生效，页面已保留，请确认后重新同步。');
      return result;
    }
    identityError = state?.needsLogin ? null : state?.error;
  }
  throw Error(
    identityError || '等待公众号登录超时，登录页已保留。登录后可再次点击同步。',
  );
}
// Use a dedicated background tab: never reload, scroll, or close the user's editing tab.
const loginTabs = new Map();
export async function showLogin(platform, temporaryId) {
  const url =
    platform === 'bilibili'
      ? 'https://member.bilibili.com/'
      : platform === 'weixin_channels'
        ? 'https://channels.weixin.qq.com/login.html'
        : landing[platform];
  const existing =
    loginTabs.has(platform) &&
    (await chrome.tabs.get(loginTabs.get(platform)).catch(() => null));
  const reuse =
    existing &&
    (platform !== 'weixin_channels' ||
      existing.url?.split(/[?#]/)[0] === url) &&
    (existing.url?.startsWith(new URL(url).origin + '/') ||
      (!existing.url && existing.id === temporaryId));
  let tab;
  if (reuse) tab = await chrome.tabs.update(existing.id, { active: true });
  else if (temporaryId != null) {
    const info = await chrome.tabs.get(temporaryId);
    tab = await chrome.tabs.update(temporaryId, {
      active: true,
      ...((
        platform === 'weixin_channels'
          ? info.url?.split(/[?#]/)[0] !== url
          : !info.url?.startsWith(new URL(url).origin + '/')
      )
        ? { url }
        : {}),
    });
  } else tab = await chrome.tabs.create({ url, active: true });
  loginTabs.set(platform, tab.id);
  await chrome.windows.update(tab.windowId, { focused: true });
  return tab.id;
}
export async function collectFromCreator(platform, batch = false, onProgress) {
  if (!Object.hasOwn(landing, platform)) throw Error('未知平台');
  let url = landing[platform];
  if (platform === 'weixin_mp') {
    const home = (
      await chrome.tabs.query({ url: 'https://mp.weixin.qq.com/cgi-bin/home*' })
    ).find((t) => new URL(t.url).pathname === '/cgi-bin/home');
    if (home) url = home.url;
  }
  const tab = await chrome.tabs.create({ url, active: false });
  let handedToUser = false;
  let handoffAttempted = false;
  const loginDeadline = Date.now() + 100000; // Leave time for the read before the bridge deadline.
  try {
    const handoff = async (reason) => {
      handoffAttempted = true;
      handedToUser = (await showLogin(platform, tab.id)) === tab.id;
      throw Object.assign(
        Error(
          (reason ? reason + ' ' : '') +
            '需要登录，已打开平台登录页。完成登录后请再次同步。',
        ),
        { needsLogin: true },
      );
    };
    const until = Date.now() + 18000;
    const earlyRead = ['douyin', 'x', 'youtube'].includes(platform);
    const target = new URL(url);
    let loaded, waiting = '等待目标页面开始导航', tabStatus = 'unknown';
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 250));
      const info = await chrome.tabs.get(tab.id);
      tabStatus = info.status;
      // tab.url is the committed document; pendingUrl is not safe to read from.
      if (earlyRead && (info.url === 'about:blank' || (!info.url && info.status !== 'complete'))) {
        waiting = '尚未进入目标后台';
        continue;
      }
      if (info.status !== 'complete' &&
          !(earlyRead && info.url?.startsWith(target.origin + '/'))) {
        waiting = '正在导航，尚未到达目标后台';
        continue;
      }
      if (platform === 'x') {
        const redirect = xContentRedirect(info.url);
        if (redirect?.needsLogin) return await handoff(redirect.error);
        if (redirect) throw Error(redirect.error);
      }
      if (
        !info.url?.startsWith(target.origin + '/') ||
        (platform !== 'weixin_mp' &&
          /\/(?:login|passport|signin)(?:[-./?#]|$)/i.test(
            new URL(info.url).pathname,
          ))
      )
        return await handoff();
      if (earlyRead) {
        const path = new URL(info.url).pathname;
        if (platform === 'youtube' && !/^\/channel\/UC[\w-]{22}(?:\/|$)/.test(path)) {
          waiting = path === '/' ? '停在 Studio 首页，等待进入频道页' : '已到 Studio 其他页面，等待进入频道页';
          continue;
        }
        if (platform !== 'youtube' && path !== target.pathname) {
          waiting = platform === 'x' ? '已到 X，等待进入内容分析页' : '已到抖音创作中心，等待进入作品管理页';
          continue;
        }
      }
      loaded = info;
      break;
    }
    if (!loaded) throw Error(earlyRead
      ? `创作中心页面加载超时：${waiting}（标签页状态：${tabStatus}）。`
      : '创作中心页面加载超时');
    const now = Date.now(),
      since = now - windowMs;
    let owner;
    const getPage = async (n, prev) => {
      if (platform === 'x') return readXContent(tab.id, owner, n, prev?.pageKey ?? '');
      if (platform === 'weixin_mp') return mpRead(tab.id, false, n, since);
      if (platform === 'youtube')
        return n === 1
          ? collectYoutube(loaded)
          : studioHistoryPage(tab.id, owner, n, prev);
      return (
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          ...(earlyRead ? { injectImmediately: true } : {}),
          world: 'MAIN',
          func: platform === 'weixin_channels' ? readWechat : readCreator,
          args: platform === 'weixin_channels'
            ? [platform, false, n, since]
            : [platform, null, n, prev?.nextCursor ?? '0'],
        })
      )[0]?.result;
    };
    let result = await getPage(1);
    if (result?.needsLogin && (batch || platform !== 'weixin_mp'))
      return await handoff(
        ['x', 'weixin_channels'].includes(platform) ? result.error : undefined,
      );
    if (platform === 'weixin_mp' && result?.needsLogin) {
      handedToUser = true;
      result = await loginAndReadMp(tab.id, loginDeadline);
    }
    if (!result || result.error)
      throw Error(
        result?.error ?? '未能读取创作中心，请检查 Chrome 站点授权及登录状态',
      );
    owner = result.accountId;
    result = await readRecent(
      result,
      async (n, prev) => {
        const response = await getPage(n, prev);
        if (response?.needsLogin)
          return handoff(
            platform === 'weixin_channels' ? response.error : undefined,
          );
        return response;
      },
      now,
    );
    if (platform === 'x') {
      await addXOverview(result);
      await enrichXAnalytics(result, onProgress);
    } else if (platform === 'weixin_channels')
      await enrichChannels(result, tab.id);
    else if (platform === 'weixin_mp') await enrichMp(result, tab.id);
    else await enrichWorkPanels(result, onProgress);
    if (platform === 'xiaohongshu') await enrichXhsCopy(result);
    return result;
  } catch (e) {
    // Some dashboards keep the original URL and render a login form in-place.
    // Only hand off on positive evidence; never treat rate limits/schema errors as login.
    let loginNeeded =
      e.needsLogin === true ||
      /HTTP 401|未登录或已跳转|请先在 Chrome 登录 YouTube|登录已过期/.test(
        e.message,
      );
    if (
      !loginNeeded &&
      !handedToUser &&
      !handoffAttempted &&
      platform !== 'weixin_mp'
    ) {
      const info = await chrome.tabs.get(tab.id).catch(() => null);
      if (info?.url?.startsWith(new URL(url).origin + '/')) {
        const [probe] = await chrome.scripting
          .executeScript({
            target: { tabId: tab.id },
            injectImmediately: true,
            func: () => {
              const txt = document.body?.innerText ?? '';
              return (
                !!document.querySelector(
                  'input[type="password"],input[autocomplete="current-password"]',
                ) ||
                /扫码登录|请登录后|登录后继续|sign in to continue|log in to x/i.test(
                  txt.slice(0, 1500),
                )
              );
            },
          })
          .catch(() => []);
        loginNeeded = probe?.result === true;
      }
    }
    if (!handedToUser && !handoffAttempted && loginNeeded) {
      handedToUser = (await showLogin(platform, tab.id)) === tab.id;
      throw Object.assign(
        Error(
          (e.needsLogin ? e.message + ' ' : '') +
            '需要登录，已打开平台登录页。完成登录后请再次同步。',
        ),
        { needsLogin: true },
      );
    }
    throw e;
  } finally {
    const info = await chrome.tabs.get(tab.id).catch(() => null);
    if (
      info &&
      !handedToUser &&
      !info.active &&
      (!info.url || info.url.startsWith(new URL(url).origin + '/'))
    )
      await chrome.tabs.remove(tab.id).catch(() => {});
  }
}
