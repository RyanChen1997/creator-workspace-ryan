'use strict';
// The store supplies consecutive calendar days, including one extra comparison
// day for a 30-day view. Never substitute the last non-null sample for yesterday.
function trendWindow(series, period) {
  const start = Math.max(0, series.length - period);
  return series.slice(start).map(({ day, value }, i) => {
    const yesterday = series[start + i - 1]?.value;
    return { day, value, delta: value == null || yesterday == null ? null : value - yesterday };
  });
}
const countLabel = new Intl.NumberFormat('en-US');
const numberLabel = n => n == null ? '—' : countLabel.format(n);
const deltaLabel = n => n == null ? '—' : (n > 0 ? '+' : '') + numberLabel(n);
function niceStep(span) {
  const power = 10 ** Math.floor(Math.log10(Math.max(1, span)));
  return power * [1, 2, 5, 10].find(step => step * power >= span);
}
class FollowerTrend extends HTMLElement {
  connectedCallback() {
    this.resize = new ResizeObserver(() => this.draw());
    this.resize.observe(this);
  }
  disconnectedCallback() { this.resize.disconnect(); }
  show(series, period) {
    this.days = trendWindow(series, period);
    this.period = period;
    this.active = null;
    this.width = null;
    this.draw();
  }
  draw() {
    const width = this.clientWidth;
    if (!this.days || !width || width === this.width) return;
    this.width = width;
    const days = this.days, samples = days.filter(d => d.value != null);
    const heading = `<header><h2>粉丝走势</h2><div><span>近 ${this.period} 天</span><small>已记录 ${samples.length} / ${this.period} 天</small></div></header>`;
    if (!samples.length) {
      this.innerHTML = heading + '<p class="ft-empty">暂无完整的粉丝快照</p>';
      return;
    }
    const latest = days.lastIndexOf(samples.at(-1));
    const values = samples.map(d => d.value), min = Math.min(...values), max = Math.max(...values);
    const step = niceStep(Math.max(1, (max - min) / 2));
    const lo = Math.max(0, Math.floor(min / step) * step - (min === max ? step : 0));
    const hi = Math.ceil(max / step) * step + (min === max ? step : 0);
    const deltas = days.map(d => d.delta ?? 0);
    const lowDelta = Math.min(0, ...deltas), highDelta = Math.max(0, ...deltas);
    const labelLength = Math.max(numberLabel(hi).length, deltaLabel(lowDelta).length, deltaLabel(highDelta).length);
    const left = Math.max(44, labelLength * 7 + 10);
    const right = width - Math.max(56, labelLength * 8 + 12);
    const dx = (right - left) / (days.length - 1), x = i => left + i * dx;
    const y = v => 99 - (v - lo) / (hi - lo) * 68;
    const dy = v => 183 - (v - lowDelta) / (highDelta - lowDelta || 1) * 38;
    const zero = dy(0), bar = Math.min(15, dx * 0.5);
    const text = (px, py, label, cls = '', anchor = 'start') => `<text x="${px}" y="${py}" class="${cls}" text-anchor="${anchor}">${label}</text>`;
    const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
    const grid = ticks.map(v => `<line class="ft-grid" x1="${left}" x2="${right}" y1="${y(v)}" y2="${y(v)}"/>${text(left - 9, y(v) + 4, numberLabel(v), '', 'end')}`).join('');
    // Fill each contiguous run independently. Isolated measurements are dots.
    const runs = []; let run;
    days.forEach((d, i) => {
      if (d.value == null) { run = null; return; }
      if (!run) { run = []; runs.push(run); }
      run.push([x(i), y(d.value)]);
    });
    const line = runs.filter(r => r.length > 1).map(r => {
      const path = 'M' + r.map(p => p.join(' ')).join(' L');
      return `<path class="ft-area" d="${path} V105 H${r[0][0]} Z"/><path class="ft-line" d="${path}"/>`;
    }).join('');
    const points = runs.flat().map(([px, py]) => `<circle class="ft-dot" cx="${px}" cy="${py}" r="3"/>`).join('');
    const bars = days.map((d, i) => {
      if (d.delta == null) return '';
      const yy = dy(d.delta);
      return `<rect class="ft-bar ${d.delta < 0 ? 'loss' : d.delta === 0 ? 'flat' : ''}" x="${x(i) - bar / 2}" y="${d.delta === 0 ? zero - 1 : Math.min(zero, yy)}" width="${bar}" height="${Math.max(2, Math.abs(zero - yy))}" rx="2"/>`;
    }).join('');
    const deltaTicks = [highDelta, lowDelta].filter(v => v !== 0 && Math.abs(dy(v) - zero) >= 14)
      .map(v => text(left - 9, dy(v) + 4, deltaLabel(v), '', 'end')).join('');
    const last = days[latest];
    const stride = Math.ceil((days.length - 1) / Math.max(2, Math.min(8, Math.floor((right - left) / 58))));
    const dates = days.map((d, i) => i === days.length - 1 || (i % stride === 0 && days.length - 1 - i >= stride / 2) ? text(x(i), 207, d.day.slice(5).replace('-', '/'), '', 'middle') : '').join('');
    this.innerHTML = heading + `<svg viewBox="0 0 ${width} 215" class="ft-plot" tabindex="0" role="slider" aria-label="按日期查看粉丝数与每日净增，使用左右方向键" aria-valuemin="1" aria-valuemax="${days.length}">
      ${text(0, 14, '粉丝总数', 'ft-caption')}${grid}${line}${points}
      ${text(x(latest) + 10, y(last.value) + 4, numberLabel(last.value), 'ft-latest')}
      ${text(0, 133, '每日净增', 'ft-caption')}<line class="ft-zero" x1="${left}" x2="${right}" y1="${zero}" y2="${zero}"/>${text(left - 9, zero + 4, '0', '', 'end')}${deltaTicks}${bars}
      ${last.delta == null ? '' : text(x(latest) + bar / 2 + 6, dy(last.delta) + 4, deltaLabel(last.delta), 'ft-growth' + (last.delta < 0 ? ' loss' : ''))}${dates}
      <g class="ft-guide" visibility="hidden" pointer-events="none"><line y1="21" y2="187"/><circle r="4"/></g>
    </svg><div class="ft-tip" hidden><b></b><span>粉丝总数<strong></strong></span><span>较昨日<strong></strong></span></div>`;
    const svg = this.querySelector('svg'), tip = this.querySelector('.ft-tip'), guide = svg.querySelector('.ft-guide');
    const select = (i, visible = true) => {
      this.active = visible ? i : null;
      const d = days[i];
      svg.setAttribute('aria-valuenow', i + 1);
      svg.setAttribute('aria-valuetext', `${d.day}，粉丝总数 ${numberLabel(d.value)}，较昨日 ${deltaLabel(d.delta)}`);
      guide.setAttribute('visibility', visible ? 'visible' : 'hidden');
      tip.hidden = !visible;
      if (!visible) return;
      guide.setAttribute('transform', `translate(${x(i)},0)`);
      const dot = guide.querySelector('circle');
      dot.setAttribute('visibility', d.value == null ? 'hidden' : 'visible');
      dot.setAttribute('cy', d.value == null ? 0 : y(d.value));
      tip.querySelector('b').textContent = d.day.replaceAll('-', '/');
      const [total, delta] = tip.querySelectorAll('strong');
      total.textContent = numberLabel(d.value);
      delta.textContent = deltaLabel(d.delta);
      tip.style.left = `${Math.max(0, x(i) + 14 + tip.offsetWidth <= width ? x(i) + 14 : x(i) - 14 - tip.offsetWidth)}px`;
    };
    svg.onpointermove = svg.onpointerdown = e => select(Math.max(0, Math.min(days.length - 1, Math.round((e.clientX - svg.getBoundingClientRect().left - left) / dx))));
    svg.onpointerleave = svg.onblur = () => select(latest, false);
    svg.onfocus = () => select(this.active ?? latest);
    svg.onkeydown = e => {
      const i = this.active ?? latest;
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: days.length - 1 }[e.key];
      if (next == null) return;
      e.preventDefault();
      select(Math.min(days.length - 1, Math.max(0, next)));
    };
    select(this.active ?? latest, this.active != null);
  }
}
customElements.define('follower-trend', FollowerTrend);
