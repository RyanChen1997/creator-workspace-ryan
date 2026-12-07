'use strict';
const assert = require('node:assert/strict');

module.exports = async function checkTrend(page) {
  const chart = page.locator('follower-trend');
  const days = Array.from({ length: 31 }, (_, i) => ({
    day: `2026-12-${String(i + 1).padStart(2, '0')}`,
    value: i < 23 ? null : [100, 105, null, 110, 109, 109, null, 120][i - 23],
  }));
  await chart.evaluate((el, days) => el.show(days, 7), days);
  const plot = chart.getByRole('slider');
  assert.equal(await plot.getAttribute('aria-valuemax'), '7');
  assert.equal(await chart.locator('.ft-line').count(), 1); // Never span missing dates.
  assert.equal(await chart.locator('.ft-dot').count(), 5);
  assert.equal(await chart.locator('.ft-bar').count(), 3);
  assert.equal(await chart.locator('.ft-bar.loss').count(), 1);
  assert.equal(await chart.locator('.ft-bar.flat').count(), 1);
  await plot.focus();
  await plot.press('Home');
  assert.match(await plot.getAttribute('aria-valuetext'), /12-25，粉丝总数 105，较昨日 \+5/);
  await plot.press('ArrowRight');
  assert.match(await plot.getAttribute('aria-valuetext'), /12-26，粉丝总数 —，较昨日 —/);
  await plot.press('End');
  assert.match(await plot.getAttribute('aria-valuetext'), /12-31，粉丝总数 120，较昨日 —/);
  const points = chart.locator('.ft-dot');
  await points.nth(2).hover();
  assert.match(await chart.locator('.ft-tip').innerText(), /2026\/12\/28[\s\S]*109[\s\S]*-1/);
  for (const period of [15, 30]) {
    await chart.evaluate((el, { days, period }) => el.show(days, period), { days, period });
    assert.equal(await plot.getAttribute('aria-valuemax'), String(period));
  }
  await chart.evaluate(el => el.show([], 7));
  assert.equal(await chart.locator('.ft-empty').count(), 1);
};
