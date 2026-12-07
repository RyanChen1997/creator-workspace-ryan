'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
module.exports = async function checkManuscript(page, work) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('脚本').click();
  await button('编辑').click();
  assert.equal(
    await page.getByRole('heading', { name: '脚本', exact: true }).count(),
    0,
  );
  const body =
    '## 重复句\n\n**保留**这句。\n\n- [x] 已听完\n\n![封面](封面/测试.png)';
  fs.writeFileSync(
    path.join(work, '封面', '测试.png'),
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    ),
  );
  await page.locator('.CodeMirror').click();
  await page.keyboard.press(
    process.platform === 'darwin' ? 'Meta+a' : 'Control+a',
  );
  await page.keyboard.insertText(body);
  await button('预览').click();
  await page.locator('.md-body h2').filter({ hasText: '重复句' }).waitFor();
  assert.equal(await page.locator('.md-body strong').textContent(), '保留');
  await page.waitForFunction(
    () => document.querySelector('.md-body img')?.naturalWidth === 1,
  );
  assert.equal(await page.locator('.md-body input:checked').count(), 1);
  await button('保存').click();
  await button('编辑').waitFor();
  assert.equal(fs.readFileSync(path.join(work, '口播脚本.md'), 'utf8'), body);
  await button('文章').click();
  await button('编辑').click();
  await page.getByLabel('文章标题').fill('文章独立标题');
  await page.locator('.CodeMirror').click();
  await page.keyboard.insertText('一段正文');
  await button('保存').click();
  await page.getByRole('heading', { name: '文章独立标题' }).waitFor();
  assert.match(
    fs.readFileSync(path.join(work, '文章', '公众号正文.md'), 'utf8'),
    /title: 文章独立标题/,
  );
  await button('编辑').click();
  await page.getByLabel('文章标题').fill('尚未保存');
  const latest = '# 外部标题\n\n外部正文';
  fs.writeFileSync(path.join(work, '文章', '公众号正文.md'), latest);
  await button('保存').click();
  await page.locator('.doc-error').filter({ hasText: '外部修改' }).waitFor();
  assert.equal(await page.getByLabel('文章标题').inputValue(), '尚未保存');
  assert.equal(
    fs.readFileSync(path.join(work, '文章', '公众号正文.md'), 'utf8'),
    latest,
  );
  page.once('dialog', (d) => d.accept());
  await button('取消').click();
  await page.getByRole('heading', { name: '外部标题' }).waitFor();
  fs.writeFileSync(
    path.join(work, '平台文案', 'B站.md'),
    '---\n标题: B 站版\n---\n长简介',
  );
  fs.writeFileSync(
    path.join(work, '平台文案', '小红书.md'),
    '---\n标题: 小红书版\n---\n短简介',
  );
  await button('平台文案').click();
  await page.getByRole('heading', { name: 'B 站版' }).waitFor();
  assert.equal(
    await page.getByRole('heading', { name: '小红书版' }).count(),
    0,
  );
  await button('小红书').click();
  await page.getByRole('heading', { name: '小红书版' }).waitFor();
  await button('YouTube').click();
  await page.getByText('此平台尚无文案。').waitFor();
  assert.equal(await page.getByText('本地源资料', { exact: true }).count(), 0);
};
