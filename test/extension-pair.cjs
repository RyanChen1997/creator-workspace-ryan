'use strict';
// Real MV3 worker & content origin; temporary Chrome profile and ephemeral bridge.
// No production browser, port, pairing key, account, or platform API is used.
const { chromium } = require('playwright-core'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { startBridge } = require('../src/chrome-bridge.cjs'),
  { extensionId } = require('../src/pair-page.cjs');
(async () => {
  let ctx,
    connected = false,
    confirmations = 0,
    managers = 0,
    page;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-extension-smoke-'));
  let bridge = await startBridge(
    'a'.repeat(48),
    0,
    (v) => (connected = v),
    async () => {
      confirmations++;
      await (await ctx.newPage()).goto(bridge.pairingUrl());
    },
    () => managers++,
  );
  try {
    const ext = path.join(tmp, 'ext');
    fs.cpSync(path.resolve(__dirname, '../extensions/chrome'), ext, {
      recursive: true,
    });
    for (const name of ['worker.js', 'manifest.json']) {
      const f = path.join(ext, name);
      fs.writeFileSync(
        f,
        fs.readFileSync(f, 'utf8').replaceAll('47863', String(bridge.port)),
      );
    }
    ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
      executablePath: process.env.CHROMIUM || undefined,
      headless: true,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--enable-unsafe-extension-debugging'],
    });
    page = ctx.pages()[0];
    await page.goto(bridge.pairingUrl());
    await page.getByText(/未检测到工作台扩展/).waitFor();
    assert.equal(connected, false);
    assert.equal(await page.locator('#install-guide').isVisible(), true);
    assert.equal(await page.evaluate(() => location.hash), '');
    await page.goto('about:blank');
    await page.goto(bridge.pairingUrl().split('#')[0]);
    await page.getByText('此配对链接已失效').waitFor();
    assert.equal(await page.locator('#install-guide').isVisible(), false);
    await page.goto('about:blank');
    await page.goto(bridge.pairingUrl());
    const managerResponse = page.waitForResponse(r => r.url().endsWith('/extension-manager'));
    await page.getByRole('button', { name: '打开 Chrome 扩展管理页' }).click();
    assert.equal((await managerResponse).status(), 204);
    assert.equal(managers, 1);
    const confirmationPage = ctx.waitForEvent('page', { timeout: 12000 });
    const cdp = await ctx.browser().newBrowserCDPSession();
    assert.equal((await cdp.send('Extensions.loadUnpacked', { path: ext })).id, extensionId);
    const popup = await confirmationPage;
    await page.getByText('已检测到扩展，等待确认').waitFor();
    assert.equal(connected, false);
    await popup.locator('#pair').click();
    await popup.locator('#status.connected').waitFor();
    assert.equal(connected, true);
    await page.goto('about:blank');
    await page.goto(bridge.pairingUrl());
    await page.getByText('扩展已连接', { exact: true }).waitFor();
    await popup.locator('#forget').click();
    await popup.getByText('未配对', { exact: true }).waitFor();
    assert.equal(connected, false);
    await popup.locator('#pair').click();
    await popup.locator('#status.connected').waitFor();
    assert.equal(confirmations, 1);
    assert.equal(connected, true);
    // No popup polling or detection page may help the worker reconnect.
    await page.goto('about:blank');
    for (const tab of ctx.pages()) if (tab !== page) await tab.close();
    // Losing the alarm must not leave a retained secret without a reconnect timer.
    const worker = ctx.serviceWorkers()[0];
    assert.ok(await worker.evaluate(() => chrome.alarms.clear('connect')));
    const port = bridge.port;
    await bridge.close();
    assert.equal(connected, false);
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const version = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'))).version;
    async function restartAndWait(timeout) {
      let reported;
      bridge = await startBridge('a'.repeat(48), port, (v, ver) => { connected = v; reported = ver; });
      const deadline = Date.now() + timeout;
      while (!connected && Date.now() < deadline) await wait(100);
      assert.ok(connected, 'paired extension reconnects without opening any extension page');
      assert.equal(reported, version);
    }
    await wait(2300); // First fast retry happens while desktop is still down.
    await restartAndWait(10000);
    const alarm = await worker.evaluate(() => chrome.alarms.get('connect'));
    assert.equal(alarm?.periodInMinutes, 0.5);
    // Stop the extension worker, discarding all in-memory timers. Only a Chrome
    // event may start it again; do not evaluate inside it or leave a popup open.
    await bridge.close();
    const sw = await ctx.newCDPSession(page);
    await sw.send('ServiceWorker.enable');
    await sw.send('ServiceWorker.stopAllWorkers');
    await wait(1500);
    const targets = await cdp.send('Target.getTargets');
    assert.ok(!targets.targetInfos.some(t => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${extensionId}/`)), 'extension worker actually stopped');
    await restartAndWait(70000);
    console.log('PASS: cold worker wake → missing → manager action → install → automatic detection → confirm → forget/pair → reconnect after desktop restart.');
  } finally {
    await ctx?.close();
    await bridge.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
