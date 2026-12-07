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
    await electron.evaluate(({ clipboard }) => { clipboard.writeText = () => {}; });
    await page.locator('[data-action="copy-extension"]').click();
    await page.locator('#notice').filter({ hasText: '扩展目录已复制' }).waitFor();
    const ext = path.join(profile, 'browser-extensions/chrome');
    assert.equal(JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'))).key, require('../extensions/chrome/manifest.json').key);
    assert.ok(fs.existsSync(path.join(ext, 'worker.js')));
    console.log('PASS: packaged application, actual renderer/assets, sample data and bundled extension preparation');
  } finally { await electron?.close(); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exitCode = 1; });
