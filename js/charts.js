// Small hand-rolled SVG charts: line/area with crosshair, signed monthly columns, sparkline, segmented bar.
import { el, fmtDate, fmtMonth, compact, fromDay } from './util.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  return n;
};
export const seriesColor = (slot) => (slot >= 0 && slot < 8 ? `var(--s${slot + 1})` : 'var(--s-other)');

function niceStep(range, count) {
  const raw = range / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}
function niceDomain(min, max, count = 4) {
  if (min === max) { const pad = Math.abs(min) * 0.05 || 1; min -= pad; max += pad; }
  const step = niceStep(max - min, count);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v / step) * step);
  return { lo, hi, ticks };
}

function timeTicks(t0, t1, maxTicks) {
  const span = t1 - t0;
  const out = [];
  if (span <= 0) return [{ t: t0, label: fmtDate(fromDay(t0), { year: false }) }];
  if (span <= 60) {
    const step = Math.max(1, Math.ceil(span / maxTicks / 7)) * 7;
    for (let t = t0; t <= t1; t += step) out.push({ t, label: fmtDate(fromDay(t), { year: false }) });
    return out;
  }
  // month starts
  const months = [];
  const d0 = new Date(t0 * 864e5), d1 = new Date(t1 * 864e5);
  let y = d0.getUTCFullYear(), m = d0.getUTCMonth() + 1;
  if (m > 11) { m = 0; y++; }
  while (Date.UTC(y, m, 1) <= d1.getTime()) {
    months.push({ t: Date.UTC(y, m, 1) / 864e5, y, m });
    m++; if (m > 11) { m = 0; y++; }
  }
  const steps = [1, 2, 3, 6, 12, 24, 36];
  const step = steps.find((s) => months.length / s <= maxTicks) || 48;
  const multiYear = span > 400;
  for (const mo of months) {
    if (step >= 12 ? mo.m !== 0 : mo.m % step !== 0) continue;
    if (step >= 12 && (mo.y % (step / 12)) !== 0) continue;
    const iso = `${mo.y}-${String(mo.m + 1).padStart(2, '0')}-01`;
    out.push({ t: mo.t, label: step >= 12 ? String(mo.y) : multiYear ? fmtMonth(iso, true) : fmtMonth(iso).slice(0, 3) });
  }
  return out;
}

/**
 * Line chart with optional area wash, crosshair and tooltip.
 * series: [{ id, name, color, points: [{t, v, date}] }]
 */
export function lineChart({ series, height = 220, area = false, yFormat = compact, tipFormat = yFormat, emptyText = 'No data yet' }) {
  const root = el('div', { class: 'chart' });
  const tip = el('div', { class: 'chart-tip', role: 'status', 'aria-live': 'polite' });
  root.append(tip);
  const pts = series.flatMap((s) => s.points);
  if (pts.length === 0) {
    root.append(el('div', { class: 'chart-empty', style: { height: `${height}px` } }, emptyText));
    return root;
  }

  const draw = () => {
    const width = root.clientWidth || 340;
    root.querySelector('svg')?.remove();
    const m = { top: 12, right: 12, bottom: 26, left: 48 };
    const W = width - m.left - m.right, H = height - m.top - m.bottom;
    const ts = [...new Set(pts.map((p) => p.t))].sort((a, b) => a - b);
    const t0 = ts[0], t1 = ts[ts.length - 1];
    const vals = pts.map((p) => p.v);
    const { lo, hi, ticks } = niceDomain(Math.min(...vals), Math.max(...vals), height < 160 ? 3 : 4);
    const x = (t) => m.left + (t1 === t0 ? W / 2 : ((t - t0) / (t1 - t0)) * W);
    const y = (v) => m.top + H - ((v - lo) / (hi - lo || 1)) * H;

    const s = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': series.map((x) => x.name).join(', ') + ' chart' });
    const grid = svg('g', { class: 'grid' });
    for (const v of ticks) {
      grid.append(svg('line', { x1: m.left, x2: width - m.right, y1: y(v), y2: y(v) }));
      const label = svg('text', { x: m.left - 8, y: y(v), 'text-anchor': 'end', 'dominant-baseline': 'middle', class: 'axis-label' });
      label.textContent = yFormat(v);
      grid.append(label);
    }
    if (lo < 0 && hi > 0) grid.append(svg('line', { x1: m.left, x2: width - m.right, y1: y(0), y2: y(0), class: 'zero' }));
    for (const tk of timeTicks(t0, t1, Math.max(2, Math.floor(W / 56)))) {
      const label = svg('text', { x: x(tk.t), y: height - 6, 'text-anchor': 'middle', class: 'axis-label' });
      label.textContent = tk.label;
      grid.append(label);
    }
    s.append(grid);

    for (const ser of series) {
      if (!ser.points.length) continue;
      const d = ser.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
      if (area) {
        const a = `${d}L${x(ser.points.at(-1).t).toFixed(1)},${m.top + H}L${x(ser.points[0].t).toFixed(1)},${m.top + H}Z`;
        s.append(svg('path', { d: a, class: 'area', style: `fill:${ser.color}` }));
      }
      s.append(svg('path', { d, class: 'line', style: `stroke:${ser.color}` }));
      if (ser.points.length === 1 || series.length === 1) {
        const last = ser.points.at(-1);
        s.append(svg('circle', { cx: x(last.t), cy: y(last.v), r: 4, class: 'dot', style: `fill:${ser.color}` }));
      }
    }

    // crosshair layer
    const cross = svg('g', { class: 'cross', visibility: 'hidden' });
    const vline = svg('line', { y1: m.top, y2: m.top + H });
    cross.append(vline);
    const dots = series.map((ser) => { const c = svg('circle', { r: 4, class: 'dot', style: `fill:${ser.color}` }); cross.append(c); return c; });
    s.append(cross);
    const hit = svg('rect', { x: m.left, y: 0, width: W, height, fill: 'transparent', class: 'hit' });
    s.append(hit);

    const valueAtT = (ser, t) => {
      let v = null;
      for (const p of ser.points) { if (p.t <= t) v = p.v; else break; }
      return v;
    };
    const show = (clientX) => {
      const r = s.getBoundingClientRect();
      const px = clientX - r.left;
      let best = ts[0];
      for (const t of ts) if (Math.abs(x(t) - px) < Math.abs(x(best) - px)) best = t;
      const cx = x(best);
      vline.setAttribute('x1', cx); vline.setAttribute('x2', cx);
      cross.setAttribute('visibility', 'visible');
      tip.replaceChildren(el('div', { class: 'tip-date' }, fmtDate(fromDay(best))));
      const rows = series.map((ser, i) => ({ ser, v: valueAtT(ser, best), i })).filter((r) => r.v != null);
      rows.sort((a, b) => b.v - a.v);
      series.forEach((ser, i) => {
        const v = valueAtT(ser, best);
        if (v == null) { dots[i].setAttribute('visibility', 'hidden'); return; }
        dots[i].setAttribute('visibility', 'visible');
        dots[i].setAttribute('cx', cx); dots[i].setAttribute('cy', y(v));
      });
      for (const { ser, v } of rows) {
        tip.append(el('div', { class: 'tip-row' },
          series.length > 1 ? el('span', { class: 'tip-key', style: { background: ser.color } }) : null,
          el('strong', {}, tipFormat(v)),
          series.length > 1 ? el('span', { class: 'tip-name' }, ser.name) : null));
      }
      tip.classList.add('show');
      const tw = tip.offsetWidth;
      let left = cx + 12;
      if (left + tw > width - 4) left = cx - tw - 12;
      tip.style.left = `${Math.max(4, left)}px`;
    };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.classList.remove('show'); };
    hit.addEventListener('pointerdown', (e) => show(e.clientX));
    hit.addEventListener('pointermove', (e) => show(e.clientX));
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('pointercancel', hide);
    hit.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') setTimeout(hide, 1800); });
    root.prepend(s);
  };

  observe(root, draw);
  return root;
}

/**
 * Stacked area chart: every account layered so the top edge is the total.
 * layers: [{ id, name, color, values: number[] }] aligned to ts (day numbers). Negative layers (debts) stack below zero.
 * total: number[] net worth per t, drawn as a line when debts exist.
 */
export function stackedChart({ ts, layers, total, height = 240, yFormat = compact, tipFormat = yFormat, totalLabel = 'Net worth', emptyText = 'No data yet', fixedDomain = null }) {
  const root = el('div', { class: 'chart' });
  const tip = el('div', { class: 'chart-tip' });
  root.append(tip);
  if (!ts.length || !layers.length) {
    root.append(el('div', { class: 'chart-empty', style: { height: `${height}px` } }, emptyText));
    return root;
  }
  // cumulative bounds per layer
  const n = ts.length;
  const posBase = new Array(n).fill(0), negBase = new Array(n).fill(0);
  const bands = layers.map((L) => {
    const lo = [], hi = [];
    for (let i = 0; i < n; i++) {
      const v = L.values[i] || 0;
      if (!L.negative && v >= 0) { lo.push(posBase[i]); posBase[i] += v; hi.push(posBase[i]); }
      else { hi.push(negBase[i]); negBase[i] += v; lo.push(negBase[i]); }
    }
    return { ...L, lo, hi };
  });
  const hasNeg = negBase.some((v) => v < 0);

  const draw = () => {
    const width = root.clientWidth || 340;
    root.querySelector('svg')?.remove();
    const m = { top: 12, right: 12, bottom: 26, left: 48 };
    const W = width - m.left - m.right, H = height - m.top - m.bottom;
    const t0 = ts[0], t1 = ts[n - 1];
    const { lo, hi, ticks } = fixedDomain || niceDomain(Math.min(0, ...negBase), Math.max(...posBase, 0), 4);
    const x = (t) => m.left + (t1 === t0 ? W / 2 : ((t - t0) / (t1 - t0)) * W);
    const y = (v) => m.top + H - ((v - lo) / (hi - lo || 1)) * H;
    const s = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': `Stacked chart of ${layers.map((l) => l.name).join(', ')}` });
    const grid = svg('g', { class: 'grid' });
    for (const v of ticks) {
      grid.append(svg('line', { x1: m.left, x2: width - m.right, y1: y(v), y2: y(v), class: v === 0 ? 'zero' : null }));
      const label = svg('text', { x: m.left - 8, y: y(v), 'text-anchor': 'end', 'dominant-baseline': 'middle', class: 'axis-label' });
      label.textContent = yFormat(v);
      grid.append(label);
    }
    for (const tk of timeTicks(t0, t1, Math.max(2, Math.floor(W / 56)))) {
      const label = svg('text', { x: x(tk.t), y: height - 6, 'text-anchor': 'middle', class: 'axis-label' });
      label.textContent = tk.label;
      grid.append(label);
    }
    s.append(grid);
    const single = n === 1;
    for (const b of bands) {
      if (b.values.every((v) => !v)) continue;
      let d;
      if (single) { // one date: draw a block so it is still visible
        const cx = x(ts[0]);
        d = `M${cx - 12},${y(b.hi[0])}H${cx + 12}V${y(b.lo[0])}H${cx - 12}Z`;
      } else {
        d = ts.map((t, i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(b.hi[i]).toFixed(1)}`).join('');
        for (let i = n - 1; i >= 0; i--) d += `L${x(ts[i]).toFixed(1)},${y(b.lo[i]).toFixed(1)}`;
        d += 'Z';
      }
      s.append(svg('path', { d, class: 'stack', style: `fill:${b.color}` }));
    }
    if (hasNeg && total && !single) {
      const d = ts.map((t, i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(total[i]).toFixed(1)}`).join('');
      s.append(svg('path', { d, class: 'line total-line' }));
    }

    const cross = svg('g', { class: 'cross', visibility: 'hidden' });
    const vline = svg('line', { y1: m.top, y2: m.top + H });
    cross.append(vline);
    s.append(cross);
    const hit = svg('rect', { x: m.left - 8, y: 0, width: W + 16, height, fill: 'transparent' });
    s.append(hit);
    const show = (clientX) => {
      const r = s.getBoundingClientRect();
      const px = clientX - r.left;
      let bi = 0;
      for (let i = 0; i < n; i++) if (Math.abs(x(ts[i]) - px) < Math.abs(x(ts[bi]) - px)) bi = i;
      const cx = x(ts[bi]);
      vline.setAttribute('x1', cx); vline.setAttribute('x2', cx);
      cross.setAttribute('visibility', 'visible');
      tip.replaceChildren(el('div', { class: 'tip-date' }, fmtDate(fromDay(ts[bi]))));
      if (total) tip.append(el('div', { class: 'tip-row tip-total' }, el('strong', {}, tipFormat(total[bi])), el('span', { class: 'tip-name' }, totalLabel)));
      // top of the stack first, matching what the eye sees
      for (const b of [...bands].reverse()) {
        const v = b.values[bi];
        if (!v) continue;
        tip.append(el('div', { class: 'tip-row' }, el('span', { class: 'tip-key', style: { background: b.color } }), el('strong', {}, tipFormat(v)), el('span', { class: 'tip-name' }, b.name)));
      }
      tip.classList.add('show');
      const tw = tip.offsetWidth;
      let left = cx + 12;
      if (left + tw > width - 4) left = cx - tw - 12;
      tip.style.left = `${Math.max(4, left)}px`;
    };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.classList.remove('show'); };
    hit.addEventListener('pointerdown', (e) => show(e.clientX));
    hit.addEventListener('pointermove', (e) => show(e.clientX));
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('pointercancel', hide);
    hit.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') setTimeout(hide, 2200); });
    root.prepend(s);
  };
  observe(root, draw);
  return root;
}

/** Signed monthly change columns. data: [{ month, delta }] */
export function changeBars({ data, height = 180 }) {
  const root = el('div', { class: 'chart' });
  const tip = el('div', { class: 'chart-tip' });
  root.append(tip);
  if (!data.length) {
    root.append(el('div', { class: 'chart-empty', style: { height: `${height}px` } }, 'Need at least two months of data'));
    return root;
  }
  const draw = () => {
    const width = root.clientWidth || 340;
    root.querySelector('svg')?.remove();
    const m = { top: 12, right: 8, bottom: 26, left: 48 };
    const W = width - m.left - m.right, H = height - m.top - m.bottom;
    const vals = data.map((d) => d.delta);
    const { lo, hi, ticks } = niceDomain(Math.min(0, ...vals), Math.max(0, ...vals), 4);
    const y = (v) => m.top + H - ((v - lo) / (hi - lo || 1)) * H;
    const band = W / data.length;
    const bw = Math.max(2, Math.min(24, band - 2));
    const s = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Monthly change in net worth' });
    const grid = svg('g', { class: 'grid' });
    for (const v of ticks) {
      grid.append(svg('line', { x1: m.left, x2: width - m.right, y1: y(v), y2: y(v), class: v === 0 ? 'zero' : null }));
      const t = svg('text', { x: m.left - 8, y: y(v), 'text-anchor': 'end', 'dominant-baseline': 'middle', class: 'axis-label' });
      t.textContent = compact(v);
      grid.append(t);
    }
    const every = Math.ceil(data.length / Math.max(2, Math.floor(W / 44)));
    data.forEach((d, i) => {
      if ((data.length - 1 - i) % every !== 0) return;
      const t = svg('text', { x: m.left + band * i + band / 2, y: height - 6, 'text-anchor': 'middle', class: 'axis-label' });
      t.textContent = data.length > 12 ? fmtMonth(d.month, true) : fmtMonth(d.month).slice(0, 3);
      grid.append(t);
    });
    s.append(grid);
    data.forEach((d, i) => {
      const cx = m.left + band * i + band / 2;
      const y0 = y(0), y1 = y(d.delta);
      const h = Math.abs(y1 - y0);
      const r = Math.min(4, h, bw / 2);
      const xl = cx - bw / 2, xr = cx + bw / 2;
      let path;
      if (d.delta >= 0) path = `M${xl},${y0}V${y1 + r}Q${xl},${y1} ${xl + r},${y1}H${xr - r}Q${xr},${y1} ${xr},${y1 + r}V${y0}Z`;
      else path = `M${xl},${y0}V${y1 - r}Q${xl},${y1} ${xl + r},${y1}H${xr - r}Q${xr},${y1} ${xr},${y1 - r}V${y0}Z`;
      const bar = svg('path', { d: path, class: `bar ${d.delta >= 0 ? 'pos' : 'neg'}` });
      const hit = svg('rect', { x: m.left + band * i, y: m.top, width: band, height: H, fill: 'transparent', tabindex: 0, 'aria-label': `${fmtMonth(d.month)}: ${compact(d.delta)}` });
      const show = () => {
        s.querySelectorAll('.bar.hover').forEach((b) => b.classList.remove('hover'));
        bar.classList.add('hover');
        tip.replaceChildren(el('div', { class: 'tip-date' }, fmtMonth(d.month)),
          el('div', { class: 'tip-row' }, el('strong', {}, `${d.delta >= 0 ? '+' : '−'}${compact(Math.abs(d.delta))}`), el('span', { class: 'tip-name' }, d.delta >= 0 ? 'gain' : 'loss')));
        tip.classList.add('show');
        const tw = tip.offsetWidth;
        let left = cx + bw / 2 + 8;
        if (left + tw > width - 4) left = cx - bw / 2 - tw - 8;
        tip.style.left = `${Math.max(4, left)}px`;
      };
      const hide = () => { bar.classList.remove('hover'); tip.classList.remove('show'); };
      hit.addEventListener('pointerenter', show);
      hit.addEventListener('pointerdown', show);
      hit.addEventListener('focus', show);
      hit.addEventListener('pointerleave', hide);
      hit.addEventListener('blur', hide);
      s.append(bar, hit);
    });
    root.prepend(s);
  };
  observe(root, draw);
  return root;
}

export function sparkline(points, color, { width = 84, height = 28 } = {}) {
  const s = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'spark', 'aria-hidden': 'true' });
  if (points.length < 2) return s;
  const vals = points.map((p) => p.v);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const t0 = points[0].t, t1 = points.at(-1).t;
  const x = (t) => 2 + ((t - t0) / (t1 - t0 || 1)) * (width - 4);
  const y = (v) => height - 3 - ((v - lo) / (hi - lo || 1)) * (height - 6);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  s.append(svg('path', { d, class: 'line thin', style: `stroke:${color}` }));
  return s;
}

/** Tall segmented bar: parts [{name, value, share, color}] */
export function segmentedBar(parts) {
  const wrap = el('div', { class: 'seg' });
  const bar = el('div', { class: 'seg-bar', role: 'img', 'aria-label': parts.map((p) => `${p.name} ${Math.round(p.share * 100)}%`).join(', ') });
  for (const p of parts) {
    if (p.share <= 0) continue;
    const block = el('div', { class: 'seg-part', style: { flexGrow: p.share, background: p.color, color: p.ink || '#fff' }, title: `${p.name}: ${Math.round(p.share * 100)}%` });
    block.append(el('span', {}, `${Math.round(p.share * 100)}%`));
    bar.append(block);
  }
  const legend = el('div', { class: 'legend' }, parts.filter((p) => p.share > 0).map((p) =>
    el('span', { class: 'legend-item' }, el('span', { class: 'swatch', style: { background: p.color } }), p.name)));
  wrap.append(bar, legend);
  // Hide labels that don't fit their block.
  requestAnimationFrame(() => bar.querySelectorAll('.seg-part').forEach((b) => {
    const sp = b.firstChild; if (sp && sp.offsetWidth + 12 > b.clientWidth) sp.style.visibility = 'hidden';
  }));
  return wrap;
}

function observe(root, draw) {
  let lastW = 0;
  const ro = new ResizeObserver(() => {
    const w = root.clientWidth;
    if (w && w !== lastW) { lastW = w; draw(); }
  });
  ro.observe(root);
}
