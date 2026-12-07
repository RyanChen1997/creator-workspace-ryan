// For the two secondary X analytics views only. The in-page readers validate
// the owner and wait for their own DOM; outstanding images must not block them.
export async function readXPanelTab(url, func, args) {
  const target = new URL(url);
  const tab = await chrome.tabs.create({ url, active: false });
  const stop = hint => ({ stop: 'unavailable', hint });
  try {
    const until = Date.now() + 18000;
    let attempts = 0;
    while (Date.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 250));
      const info = await chrome.tabs.get(tab.id);
      if (info.active) return stop('tab_activated');
      if (!info.url || info.url === 'about:blank' || info.pendingUrl) continue;
      const current = new URL(info.url);
      if (current.origin !== target.origin || current.pathname !== target.pathname)
        return stop('tab_redirected');
      attempts++;
      try {
        const [frame] = await chrome.scripting.executeScript({
          target: { tabId: tab.id }, world: 'ISOLATED', injectImmediately: true, func, args,
        });
        if (frame?.result != null) return frame.result;
      } catch (error) {
        if (!/frame (?:with ID \d+ )?was removed|execution context was destroyed|document (?:was )?unloaded/i.test(error.message)) throw error;
      }
      if (attempts === 2) return stop('x_document_lost');
    }
    return stop('tab_timeout');
  } finally {
    const info = await chrome.tabs.get(tab.id).catch(() => null);
    if (info && !info.active && (!info.url || info.url.startsWith('https://x.com/')))
      await chrome.tabs.remove(tab.id).catch(() => {});
  }
}
