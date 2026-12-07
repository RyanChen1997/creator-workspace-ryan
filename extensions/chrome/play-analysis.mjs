// Creator Center → single archive → 播放分析. These are the same read-only
// requests used by data-center-web; both are scoped to the current BV number.
const base = 'https://member.bilibili.com/x/web/data/archive_diagnose/';
const enabled = (v) => v === true || v === 1;
const integer = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;

export function qualityMetrics(info, detail) {
  const g = detail?.guest_interact,
    out = {};
  if (!g || !enabled(info?.play_analysis_offline_data_ready)) return out;
  // Raw rate values are in basis points. No conversion from public counters.
  const rate = (label, value, max = 10000) => {
    if (integer(value, max)) out[label] = `${value / 100}%`;
  };
  rate('互动率', g.interact_rate, Number.MAX_SAFE_INTEGER);
  if (enabled(info.play_analysis_daily_data_ready)) {
    rate('3秒跳出率', g.crash_rate);
    rate('播放转粉率', g.play_trans_fan_rate);
  }
  // The cover tile shows a star score or a peer comparison, NOT absolute CTR.
  // Mirror what the creator sees, including the low-comparison text branch.
  if (enabled(g.tm_new) && integer(g.tm_pass_rate, 10000)) {
    out['封标点击表现'] =
      g.tm_pass_rate >= 4000
        ? `超过${Math.round(g.tm_pass_rate / 100)}%同类稿件`
        : '封标有优化空间';
  } else if (!enabled(g.tm_new) && integer(g.tm_star, 50)) {
    out['封标点击评分'] = `${g.tm_star / 10}星`;
  }
  return out;
}
export async function enrichPosts(posts, read) {
  // A detail failure must not erase already-read list stats or make old rates
  // appear freshly measured. Keep a bounded budget, stop on service refusal.
  const deadline = Date.now() + 55_000;
  let limited = false,
    unavailable = 0,
    errors = 0;
  for (const [i, post] of posts.entries()) {
    if (Date.now() >= deadline || limited) {
      unavailable++;
      continue;
    }
    if (i) await new Promise((r) => setTimeout(r, 180));
    const url = (name) => base + name + '?bvid=' + encodeURIComponent(post.id);
    try {
      const info = await read(url('grey'));
      if ([false, 0].includes(info?.play_analysis_offline_data_ready))
        post.analysisNotReady = true;
      if (
        !enabled(info?.play_analysis_offline_data_ready) ||
        info.grey !== 1 ||
        !enabled(info.archive_match)
      ) {
        unavailable++;
        continue;
      }
      const detail = await read(url('play_analyze'));
      const quality = qualityMetrics(info, detail);
      if (Object.keys(quality).length) Object.assign(post.metrics, quality);
      else unavailable++;
    } catch (e) {
      if (e.code === -101 || e.code === 401) throw e;
      unavailable++;
      errors++;
      if (
        [403, 412, 429, -403, -412, -352, -509].includes(e.code) ||
        e.name === 'TimeoutError'
      )
        limited = true;
    }
  }
  return { unavailable, errors, limited };
}
