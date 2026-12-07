'use strict';
// Run against an already built executable. All workspaces, preferences and data are synthetic.
const { _electron } = require('playwright-core');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const assert = require('node:assert/strict');
const { init, create } = require('../src/workspace.cjs');
const { saveCapture } = require('../src/collection.cjs');
const executablePath = process.argv[2];
if (!executablePath) throw Error('请提供打包后的工作台可执行文件路径');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-packaged-'));
  const root = path.join(dir, '示例工作区'), profile = path.join(dir, 'profile');
  let electron;
  try {
    fs.mkdirSync(root); fs.mkdirSync(profile);
    // Exercise a returning user who declined, without polluting production analytics.
    const usageFile = path.join(profile, 'usage-statistics.json');
    const declined = JSON.stringify({ decided: true });
    fs.writeFileSync(usageFile, declined);
    const w = init(root), title = '给创作者做一个本地工作台';
    create(w, title, '2026-06-08');
    create(w, '从脚本到第一版成片', '2026-06-01');
    fs.copyFileSync(path.join(__dirname, '../resources/brand/creator-workspace.png'), path.join(root, '.workbench/covers/demo.png'));
    const at = '2026-06-09T09:00:00Z';
    const db = new (require('node:sqlite').DatabaseSync)(path.join(root, '.workbench/platform.sqlite'));
    saveCapture(db, { platform: 'bilibili', accountId: 'sample', at, day: at.slice(0, 10), followers: 1580, posts: [{ id: 'BVdemo', publishedAt: at, title, description: '脚本、封面、成片和发布后的数据，放进同一个作品目录。', coverFile: 'demo.png', metrics: { 播放: 4286, 点赞: 308, 收藏: 92 } }] });
    fs.writeFileSync(path.join(root, '作品', title, '作品.yaml'), `名称: ${title}\n创建日期: "2026-06-08"\n平台投稿:\n  - 平台: bilibili\n    投稿ID: BVdemo\n`);
    db.close(); w.db.close(); fs.writeFileSync(path.join(profile, 'last-workspace.json'), JSON.stringify(root));
    electron = await _electron.launch({ executablePath: path.resolve(executablePath), args: [`--user-data-dir=${profile}`, '--host-resolver-rules=MAP api.github.com ~NOTFOUND, MAP us.i.posthog.com ~NOTFOUND'], timeout: 20000 });
    const page = await electron.firstWindow(); page.setDefaultTimeout(8000);
    await page.locator('aside [data-action="work"]').filter({ hasText: title }).click();
    await page.locator('.quick-stats').filter({ hasText: '点赞' }).waitFor();
    assert.ok(await page.locator('.quick-stats').getByText('308').count());
    if (process.argv[3]) await page.screenshot({ path: process.argv[3], animations: 'disabled' });
    await page.locator('[data-action="settings"]').click();
    assert.equal(await electron.evaluate(({ app }) => app.isPackaged), true);
    assert.equal(await electron.evaluate(({ app }) => app.getName()), 'Ryan自媒体工作台');
    assert.equal(await page.title(), 'Ryan自媒体工作台');
    const ext = fs.realpathSync(path.join(profile, 'browser-extensions/chrome'));
    assert.equal(await page.locator('[data-extension-dir]').count(), 0);
    assert.equal(await page.locator('[data-action="copy-extension"], [data-action="manage-chrome"]').count(), 0);
    if (process.platform === 'darwin') {
      await electron.evaluate(({ clipboard }) => {
        clipboard.writeText = (value) => { globalThis.copiedExtensionPath = value; };
        process.getBuiltinModule('node:child_process').execFile = (_file, args, cb) => { globalThis.pairPageUrl = args.at(-1); cb(null); };
        // If a real desktop owns 47863, the bridge retries on connect. Use an isolated port in this test.
        const http = process.getBuiltinModule('node:http');
        const listen = http.Server.prototype.listen;
        http.Server.prototype.listen = function (port, ...args) { return listen.call(this, port === 47863 ? 0 : port, ...args); };
      });
      await page.locator('[data-action="pair-chrome"]').click();
      await page.locator('#notice').filter({ hasText: '扩展目录已复制' }).waitFor();
      const copied = await electron.evaluate(() => globalThis.copiedExtensionPath);
      assert.equal(fs.realpathSync(copied), ext);
      const url = new URL(await electron.evaluate(() => globalThis.pairPageUrl));
      const res = await fetch(url.origin + '/pair-directory', { method: 'POST', headers: { Origin: url.origin, Authorization: `Bearer ${url.hash.slice(1)}` } });
      assert.deepEqual(await res.json(), { directory: copied });
    }
    assert.equal(JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'))).key, require('../extensions/chrome/manifest.json').key);
    assert.ok(fs.existsSync(path.join(ext, 'worker.js')));
    assert.equal(fs.readFileSync(usageFile, 'utf8'), declined);
    console.log('PASS: packaged application, renderer/assets, extension preparation and persisted telemetry opt-out');
  } finally { await electron?.close(); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exitCode = 1; });
