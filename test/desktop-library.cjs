'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { saveCapture } = require('../src/collection.cjs');
module.exports = async function desktopLibrary(page, root) {
  const name =
      '没有本地作品也能看到的投稿，这是一条需要省略但应保留完整悬停提示的长标题'.repeat(
        2,
      ),
    file = 'platform-sample.png';
  fs.writeFileSync(
    path.join(root, '.workbench', 'covers', file),
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    ),
  );
  const db = new DatabaseSync(path.join(root, '.workbench/platform.sqlite'));
  try {
    saveCapture(db, {
      platform: 'bilibili',
      accountId: 'fixture',
      day: '2026-06-01',
      at: '2026-06-01T08:00:00Z',
      posts: [
        {
          id: 'BV-demo',
          title: name,
          coverFile: file,
          url: 'https://www.bilibili.com/video/BV-demo',
          description: '线上简介',
          metrics: {
            播放: 801,
            收藏: 0,
            评论: 4,
            互动率: '2.5%',
            '3秒跳出率': '38%',
          },
        },
      ],
    });
  } finally {
    db.close();
  }
  const act = (a, v) =>
    page.locator(
      `[data-action="${a}"]${v === undefined ? '' : `[data-value="${v}"]`}`,
    );
  await act('settings').click();
  await act('refresh').click();
  await act('catalog-tree').click();
  assert.equal(await page.locator('.catalog-branch').count(), 7);
  await act('catalog-branch', 'bilibili').click();
  await page
    .getByRole('heading', { name: 'B 站', level: 1, exact: true })
    .waitFor();
  const table = page.getByRole('table', { name: '已同步投稿' }),
    row = table.locator('tbody tr');
  const post = row.locator('.submission-title');
  await post.waitFor();
  await post.hover();
  assert.equal(await post.getAttribute('title'), name);
  await page.waitForFunction(() => {
    const el = document.querySelector('.submission-title');
    return (
      el?.clientWidth > 0 &&
      el.scrollWidth > el.clientWidth &&
      getComputedStyle(el).textOverflow === 'ellipsis'
    );
  });
  assert.ok(!(await table.innerText()).includes('线上简介'));
  const columns = await table.getByRole('columnheader').allTextContents();
  assert.equal(columns.length, 6);
  for (const [key, value] of [
    ['播放', '801'],
    ['收藏', '0'],
    ['3秒跳出率', '38%'],
  ])
    assert.equal(
      await row
        .locator('td')
        .nth(columns.indexOf(key) - 1)
        .innerText(),
      value,
    );
  assert.equal(
    await page.locator('aside').getByText(name, { exact: true }).count(),
    0,
  );
  assert.match(await act('catalog-branch', 'bilibili').innerText(), /1 条/);
  await page.waitForFunction(
    () => document.querySelector('.submission-row img')?.naturalWidth === 1,
  );
  await act('catalog-branch', 'youtube').click();
  await page.getByRole('heading', { name: '暂无已同步投稿' }).waitFor();
  assert.equal(await page.locator('.submission-row').count(), 0);
  await act('catalog-tree').click();
  assert.equal(await page.locator('.catalog-branch').count(), 0);
  await act('overview').click();
  assert.equal(await page.locator('.worklink').count(), 0);
};
