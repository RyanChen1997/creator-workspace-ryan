'use strict';
// Real Electron with isolated userData; only the native folder picker is stubbed.
const { _electron } = require('playwright-core'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'creator-desktop-test-')),
    root = path.join(tmp, 'workspace');
  fs.mkdirSync(root);
  let electron;
  try {
    electron = await _electron.launch({
      executablePath: require('electron'),
      args: [
        path.resolve(__dirname, '..'),
        `--user-data-dir=${path.join(tmp, 'profile')}`,
      ],
      timeout: 25000,
    });
    const page = await electron.firstWindow();
    page.setDefaultTimeout(7000);
    // Install before the startup timer is registered; no real minute-long wait.
    await page.clock.install();
    await page.reload();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.getByRole('heading', { name: '打开你的创作工作区' }).waitFor();
    await electron.evaluate(({ dialog }, root) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [root],
      });
    }, root);
    await page
      .getByRole('button', { name: '初始化工作区', exact: true })
      .click();
    await page.getByRole('heading', { name: '账号总览' }).waitFor();
    assert.equal(await page.locator('.trow').count(), 7);
    const range = page.getByRole('group', { name: '统计周期' }),
      track = await range.elementHandle();
    await range.getByRole('button', { name: '15 天' }).click();
    assert.ok(
      await track.evaluate(
        (el) => el.isConnected && el.dataset.period === '15',
      ),
    );
    assert.equal(
      await range
        .getByRole('button', { name: '15 天' })
        .getAttribute('aria-pressed'),
      'true',
    );
    await page.getByText('15 天净增粉丝', { exact: true }).waitFor();
    await page.keyboard.press('ArrowRight');
    await page.getByText('近 30 天', { exact: true }).waitFor();
    assert.equal(
      await page.locator('[data-period-heading]').textContent(),
      '30 天净增',
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(
      await range.evaluate(
        (el) => getComputedStyle(el, '::before').transitionDuration,
      ),
      '0s',
    );
    await page.keyboard.press('Home');
    assert.equal(await range.getAttribute('data-period'), '7');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await require('./desktop-trend.cjs')(page);
    assert.equal(await page.locator('.top button').count(), 0);
    assert.match(
      await page.locator('.sync-status').innerText(),
      /上次数据同步时间：尚未同步/,
    );
    await page
      .locator('[data-connecting]', { hasText: '等待 Chrome 扩展重连…' })
      .waitFor();
    assert.equal(await page.locator('.extension-warning').isVisible(), false);
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor();
    assert.equal(await page.locator('.workspace-path').innerText(), fs.realpathSync(root));
    const list = page.getByRole('region', { name: '同步平台' });
    const syncFor = (name) =>
      list
        .getByRole('group', { name, exact: true })
        .getByRole('button', { name: '同步', exact: true });
    const sync = syncFor('B 站');
    assert.equal(
      await list.getByRole('button', { name: '同步', exact: true }).count(),
      7,
    );
    assert.equal(await list.getByRole('switch', { checked: true }).count(), 7);
    assert.ok(
      await list
        .locator('img')
        .evaluateAll(
          (imgs) =>
            imgs.length === 7 &&
            imgs.every((i) => i.complete && i.naturalWidth > 0),
        ),
    );
    for (const name of ['连接 Chrome 扩展', '刷新', '切换工作区', '初始化工作区'])
      await page
        .locator('main')
        .getByRole('button', { name, exact: true })
        .waitFor();
    assert.equal(await sync.isDisabled(), true);
    for (const label of ['小红书', '抖音'])
      assert.equal(await syncFor(label).isDisabled(), true);
    assert.equal(
      await page.locator('[data-connection-text]').textContent(),
      '等待 Chrome 扩展重连…',
    );
    await page.clock.fastForward(65000);
    await page.locator('.extension-warning').waitFor();
    assert.equal(
      await page.locator('[data-connection-text]').textContent(),
      '未连接',
    );
    assert.equal(await sync.isEnabled(), false);
    const interval = page.getByRole('radiogroup', { name: '定时同步间隔' }),
      hours = (name) => interval.getByRole('radio', { name, exact: true }),
      participate = page.getByRole('switch', { name: '抖音参与批量同步' });
    assert.equal(await hours('关闭').isChecked(), true);
    await hours('6 小时').check();
    await page.getByText(/^下次：/).waitFor();
    await participate.uncheck();
    await page.getByRole('button', { name: '总览', exact: false }).click();
    await page.getByRole('button', { name: '设置', exact: true }).click();
    assert.equal(await participate.isChecked(), false);
    assert.equal(await hours('6 小时').isChecked(), true);
    await hours('关闭').check();
    await page.getByText('关闭时不会自动执行。').waitFor();
    const plan = (await page.evaluate(() => window.studio.snapshot())).schedule;
    plan.rows.x.error = '测试：需要登录 X';
    await electron.evaluate(
      ({ BrowserWindow }, p) =>
        BrowserWindow.getAllWindows()[0].webContents.send('cw:sync-state', p),
      plan,
    );
    await page.locator('[data-sync-failure]').waitFor();
    await page.getByTitle('测试：需要登录 X', { exact: true }).waitFor();
    assert.match(
      await page
        .locator('[data-platform-row="x"] [data-platform-note]')
        .innerText(),
      /测试：需要登录 X/,
    );
    plan.rows.x.error = null;
    plan.rows.x.lastSuccess = Date.now();
    await electron.evaluate(
      ({ BrowserWindow }, p) =>
        BrowserWindow.getAllWindows()[0].webContents.send('cw:sync-state', p),
      plan,
    );
    await page.locator('[data-sync-failure]').waitFor({ state: 'hidden' });
    // Exercise renderer notifications without connecting to the user's real Chrome.
    await electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.send(
        'cw:chrome-connection',
        { connected: true, version: '0.8.6', expectedVersion: '0.8.6' },
      ),
    );
    await page.locator('.extension-warning').waitFor({ state: 'hidden' });
    assert.equal(
      await page.locator('[data-connection-text]').textContent(),
      '已连接',
    );
    assert.equal(await page.locator('[data-version-note]').textContent(), '扩展版本 0.8.6');
    assert.equal(await sync.isEnabled(), true);
    for (const label of ['小红书', '抖音'])
      assert.equal(await syncFor(label).isEnabled(), true);
    await electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.send(
        'cw:chrome-connection',
        { connected: false, version: null },
      ),
    );
    await page.locator('.extension-warning').waitFor();
    await page.getByRole('button', { name: '总览', exact: false }).click();
    assert.equal(
      await page.getByRole('button', { name: '连接 Chrome 扩展' }).count(),
      0,
    );
    await require('./desktop-library.cjs')(page, root);
    await page.getByRole('button', { name: '＋ 新建作品' }).click();
    await page.getByLabel('作品名称').fill('烟测作品');
    await page.getByLabel('选题创建日期').fill('2026-06-01');
    await page.getByRole('button', { name: '创建作品', exact: true }).click();
    await page.getByRole('heading', { name: '烟测作品' }).waitFor();
    assert.equal(
      await page.locator('.work-meta time').textContent(),
      '2026-06-01',
    );
    assert.equal(await page.locator('.ch').count(), 7);
    assert.equal(await page.locator('.quick-stats').count(), 0);
    fs.writeFileSync(
      path.join(root, '作品', '烟测作品', '口播脚本.md'),
      '这是本地真实脚本。',
    );
    const scriptTab = page.getByRole('button', { name: '脚本', exact: true });
    await scriptTab.hover();
    assert.equal(
      await scriptTab.evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgba(0, 0, 0, 0)',
    );
    assert.ok((await scriptTab.boundingBox()).width >= 64);
    await scriptTab.click();
    await page.getByText('这是本地真实脚本。').waitFor();
    assert.equal(
      await scriptTab.evaluate((el) => getComputedStyle(el).outlineStyle),
      'none',
    );
    await page.keyboard.press('Tab');
    assert.equal(
      await page
        .locator('.tabs :focus-visible')
        .evaluate((el) => getComputedStyle(el).textDecorationStyle),
      'dotted',
    );
    const workDir = path.join(root, '作品', '烟测作品');
    const yamlFile = path.join(workDir, '作品.yaml');
    fs.writeFileSync(
      yamlFile + '.tmp',
      fs
        .readFileSync(yamlFile, 'utf8')
        .replace('名称: 烟测作品', '名称: 修改后的作品名'),
    );
    fs.renameSync(yamlFile + '.tmp', yamlFile);
    await page
      .getByRole('heading', { name: '修改后的作品名', exact: true })
      .waitFor();
    assert.equal(
      await page.locator('.worklink.active strong').innerText(),
      '修改后的作品名',
    );
    assert.equal(
      await page
        .getByRole('button', { name: '脚本', exact: true })
        .getAttribute('aria-pressed'),
      'true',
    );
    fs.writeFileSync(
      path.join(workDir, '口播脚本.md'),
      '脚本仍在原标签中，自动更新。',
    );
    await page
      .getByText('脚本仍在原标签中，自动更新。', { exact: true })
      .waitFor();
    const { DatabaseSync } = require('node:sqlite'),
      { saveCapture } = require('../src/collection.cjs');
    const db = new DatabaseSync(path.join(root, '.workbench/platform.sqlite'));
    try {
      saveCapture(db, {
        platform: 'bilibili',
        accountId: 'fixture',
        day: '2026-06-10',
        at: '2026-06-10T10:00:00Z',
        followers: 123,
        posts: [
          {
            id: 'BVs',
            title: '真实存储的投稿标题',
            metrics: { 点赞: 0, 收藏: 19 },
          },
        ],
      });
    } finally {
      db.close();
    }
    fs.writeFileSync(
      path.join(root, '作品', '烟测作品', '作品.yaml'),
      '名称: 烟测作品\n创建日期: "2026-06-01"\n平台投稿:\n  - 平台: bilibili\n    投稿ID: BVs\n',
    );
    await page
      .locator('.work-meta .badge')
      .filter({ hasText: '已发布' })
      .waitFor();
    await page.getByRole('button', { name: '平台发布', exact: true }).click();
    await page.getByRole('heading', { name: '真实存储的投稿标题' }).waitFor();
    assert.match(await page.locator('.quick-stats').innerText(), /点赞\s*0/);
    assert.equal(await page.locator('.work-meta .badge').innerText(), '已发布');
    assert.equal(
      await page.locator('.sync-status time').getAttribute('datetime'),
      '2026-06-10T10:00:00.000Z',
    );
    const movieTab = page.getByRole('button', { name: '正片', exact: true });
    await movieTab.click();
    await page.getByRole('heading', { name: '暂无正片' }).waitFor();
    fs.copyFileSync(
      path.join(__dirname, 'fixtures/player-sample.mp4'),
      path.join(workDir, '成片', '正片.mp4'),
    );
    await page.getByRole('button', { name: '平台发布', exact: true }).click();
    await movieTab.click();
    const movie = page.locator('video.movie-player');
    await movie.waitFor();
    await page.waitForFunction(
      () => document.querySelector('video')?.readyState >= 1,
      null,
      { polling: 100 },
    );
    assert.equal(await movie.evaluate((v) => v.duration), 3);
    await movie.evaluate(async (v) => {
      await v.play();
      v.currentTime = 1.5;
    });
    await page.waitForFunction(
      () => document.querySelector('video')?.currentTime > 1.5,
      null,
      { polling: 100 },
    );
    await page.getByRole('button', { name: '平台发布', exact: true }).click();
    assert.equal(await movie.count(), 0);
    await require('./desktop-manuscript.cjs')(page, workDir);
    for (let i = 1; i <= 22; i++) {
      const folder = path.join(root, '作品', `分页${i}`);
      fs.mkdirSync(folder);
      fs.writeFileSync(path.join(folder, '作品.yaml'), `名称: 分页${i}\n`);
    }
    const more = page.getByRole('button', { name: '加载更多', exact: true });
    await more.waitFor();
    const links = page.locator('.worklink');
    assert.equal(await links.count(), 10);
    await more.click();
    assert.equal(await links.count(), 20);
    assert.equal(await more.locator('small').innerText(), '20 / 23');
    await more.click();
    assert.equal(await links.count(), 23);
    assert.equal(await more.count(), 0);
    const tree = page.locator('[data-action="tree"]');
    await tree.click();
    await tree.click();
    assert.equal(await links.count(), 10);
    assert.deepEqual(errors, []);
    if (process.platform === 'darwin') {
      await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
      const opened = electron.waitForEvent('window', { timeout: 10000 });
      await require('node:util').promisify(require('node:child_process').execFile)(
        require('electron'), [path.resolve(__dirname, '..'), `--user-data-dir=${path.join(tmp, 'profile')}`],
        { timeout: 10000 },
      );
      await (await opened).getByRole('heading', { name: '账号总览' }).waitFor();
    }
    console.log(
      'PASS: real Electron init → create → auto-refresh atomic title, open script and publication links',
    );
  } finally {
    if (electron) await electron.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
