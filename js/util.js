import { isoDate, today, allDates } from './store.js';

const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const money = (v, cents = false) => (v == null || isNaN(v) ? '—' : (cents ? usd2 : usd0).format(v));
export function compact(v) {
  if (v == null) return '—';
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  if (a >= 1e6) return `${s}$${trim(a / 1e6)}M`;
  if (a >= 1e4) return `${s}$${trim(a / 1e3)}K`;
  return `${s}$${Math.round(a).toLocaleString('en-US')}`;
}
const trim = (n) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1).replace(/\.0$/, '') : n.toFixed(2).replace(/\.?0+$/, ''));
export const signedMoney = (v) => (v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v)));
export const pct = (v, digits = 1) => (v == null || !isFinite(v) ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(digits)}%`);
export const plainPct = (v, digits = 0) => (v == null || !isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`);

export function parseMoney(str) {
  if (str == null) return null;
  const clean = String(str).replace(/[$,\s]/g, '');
  if (clean === '') return null;
  const n = Number(clean);
  return isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

// ---------- dates ----------
export const toDay = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
export const fromDay = (n) => { const d = new Date(n * 864e5); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`; };
export const daysBetween = (a, b) => toDay(b) - toDay(a);
export function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1 + n, 1);
  const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
  dt.setDate(Math.min(d, last));
  return isoDate(dt);
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(iso, { year = true } = {}) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}${year ? `, ${y}` : ''}`;
}
export const fmtMonth = (iso, short = false) => { const [y, m] = iso.split('-').map(Number); return short ? `${MONTHS[m - 1]} ’${String(y).slice(2)}` : `${MONTHS[m - 1]} ${y}`; };

// ---------- time ranges ----------
export const RANGES = [
  ['1M', '1M'], ['3M', '3M'], ['6M', '6M'], ['YTD', 'YTD'], ['1Y', '1Y'], ['3Y', '3Y'], ['ALL', 'All'], ['CUSTOM', 'Custom'],
];
export const RANGE_NAMES = { '1M': 'the last month', '3M': 'the last 3 months', '6M': 'the last 6 months', YTD: 'this year', '1Y': 'the last year', '3Y': 'the last 3 years', ALL: 'all time', CUSTOM: 'this period' };

export function resolveRange(settings) {
  const t = today();
  const dates = allDates();
  const first = dates[0] || t;
  let from, to = t;
  switch (settings.range) {
    case '1M': from = addMonths(t, -1); break;
    case '3M': from = addMonths(t, -3); break;
    case '6M': from = addMonths(t, -6); break;
    case 'YTD': from = `${t.slice(0, 4)}-01-01`; break;
    case '1Y': from = addMonths(t, -12); break;
    case '3Y': from = addMonths(t, -36); break;
    case 'CUSTOM':
      from = settings.customFrom || first;
      to = settings.customTo || t;
      if (from > to) [from, to] = [to, from];
      break;
    default: from = first;
  }
  if (from < first) from = first; // never start before the first data point
  return { from, to, key: settings.range };
}

export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return n;
}
