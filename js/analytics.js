import { allDates, getAccounts, netWorthAt, valueAt, signedValueAt, isLiability, ACCOUNT_TYPES, GROUPS, today, accountHistory, isoDate } from './store.js';
import { toDay, daysBetween, fromDay } from './util.js';

// The x-positions for a range: every date with an entry inside it, plus the range start
// (carrying earlier balances forward) so the line begins at the left edge.
export function rangeDates(from, to) {
  const dates = allDates().filter((d) => d >= from && d <= to);
  if (netWorthAt(from) != null && dates[0] !== from) dates.unshift(from);
  return dates;
}

export function totalSeries(from, to) {
  return rangeDates(from, to)
    .map((date) => ({ date, t: toDay(date), v: netWorthAt(date) }))
    .filter((p) => p.v != null);
}

export function accountSeries(acct, from, to, dates = rangeDates(from, to)) {
  return dates
    .map((date) => ({ date, t: toDay(date), v: valueAt(acct.id, date) }))
    .filter((p) => p.v != null);
}

export function change(series) {
  if (!series.length) return null;
  const first = series[0], last = series[series.length - 1];
  const abs = last.v - first.v;
  const pctChange = first.v !== 0 ? abs / Math.abs(first.v) : null;
  return { first, last, abs, pct: pctChange, days: last.t - first.t };
}

function monthEnd(iso) {
  const [y, m] = iso.split('-').map(Number);
  return isoDate(new Date(y, m, 0));
}
function prevDay(iso) { return fromDay(toDay(iso) - 1); }

export function monthlyChanges(from, to) {
  const out = [];
  const t = today();
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    const start = `${y}-${String(m).padStart(2, '0')}-01`;
    let end = monthEnd(start);
    if (end > t) end = t;
    if (end > to) end = to;
    const prev = netWorthAt(prevDay(start < from ? from : start));
    const cur = netWorthAt(end);
    if (prev != null && cur != null) out.push({ month: start, date: end, delta: cur - prev, value: cur });
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

export function allocation(date) {
  const groups = {};
  let assets = 0, debt = 0;
  for (const a of getAccounts()) {
    const v = valueAt(a.id, date);
    if (v == null || v === 0) continue;
    const g = ACCOUNT_TYPES[a.type]?.group || 'other';
    if (isLiability(a)) { debt += v; continue; }
    groups[g] = (groups[g] || 0) + v;
    assets += v;
  }
  const parts = Object.entries(groups)
    .filter(([, v]) => v > 0)
    .map(([g, v]) => ({ group: g, name: GROUPS[g], value: v, share: assets ? v / assets : 0 }));
  const order = ['cash', 'retirement', 'taxable', 'other'];
  parts.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  return { parts, assets, debt };
}

const MILESTONES = [1e4, 2.5e4, 5e4, 7.5e4, 1e5, 1.5e5, 2e5, 2.5e5, 3e5, 4e5, 5e5, 6e5, 7.5e5, 1e6, 1.25e6, 1.5e6, 2e6, 2.5e6, 3e6, 4e6, 5e6, 7.5e6, 1e7];

// Builds plain-language insights for the selected range. Each insight: {id, title, body, tone, extra?}
export function buildInsights(from, to) {
  const out = [];
  const series = totalSeries(from, to);
  if (series.length === 0) return out;
  const ch = change(series);
  const accounts = getAccounts();
  const lastDate = series[series.length - 1].date;

  // 1. Headline change + annualized rate
  if (series.length > 1) {
    let body = `Net worth went from ${fmt(ch.first.v)} to ${fmt(ch.last.v)}, ${ch.abs >= 0 ? 'up' : 'down'} ${fmt(Math.abs(ch.abs))}`;
    if (ch.pct != null) body += ` (${pctStr(ch.pct)})`;
    body += '.';
    if (ch.days >= 60 && ch.first.v > 0 && ch.last.v > 0) {
      const cagr = Math.pow(ch.last.v / ch.first.v, 365 / ch.days) - 1;
      body += ` That's a ${pctStr(cagr)} annualized pace, including new contributions.`;
    }
    out.push({ id: 'headline', title: ch.abs >= 0 ? 'Growing' : 'Shrinking', body, tone: ch.abs >= 0 ? 'up' : 'down' });
  }

  // 2. All-time high / drawdown (looks at full history, not just the range)
  const full = allDates().map((d) => ({ date: d, v: netWorthAt(d) })).filter((p) => p.v != null);
  if (full.length > 1) {
    const peak = full.reduce((a, b) => (b.v >= a.v ? b : a));
    const current = full[full.length - 1];
    if (peak.date === current.date) {
      out.push({ id: 'ath', title: 'All-time high', body: `${fmt(current.v)} is the highest net worth you've recorded.`, tone: 'up' });
    } else if (peak.v > 0) {
      const dd = (current.v - peak.v) / peak.v;
      out.push({ id: 'ath', title: 'Off the peak', body: `You're ${fmt(peak.v - current.v)} (${pctStr(Math.abs(dd), false)}) below your high of ${fmt(peak.v)} on ${dateStr(peak.date)}.`, tone: 'down' });
    }
    // Biggest drawdown in range
    let runPeak = series[0], worst = null;
    for (const p of series) {
      if (p.v > runPeak.v) runPeak = p;
      const dd = runPeak.v > 0 ? (p.v - runPeak.v) / runPeak.v : 0;
      if (!worst || dd < worst.dd) worst = { dd, from: runPeak, to: p };
    }
    if (worst && worst.dd < -0.02) {
      out.push({ id: 'drawdown', title: 'Biggest dip', body: `Your largest drop in this period was ${pctStr(Math.abs(worst.dd), false)} (${fmt(worst.from.v - worst.to.v)}), from ${dateStr(worst.from.date)} to ${dateStr(worst.to.date)}.`, tone: 'neutral' });
    }
  }

  // 3. Account movers
  const dates = rangeDates(from, to);
  const movers = accounts.map((a) => {
    const s = accountSeries(a, from, to, dates);
    const c = change(s);
    if (!c || s.length < 2) return null;
    const signed = isLiability(a) ? -c.abs : c.abs; // paying debt down counts as a gain
    return { a, c, signed };
  }).filter(Boolean);
  if (movers.length > 1) {
    const byAbs = [...movers].sort((x, y) => y.signed - x.signed);
    const top = byAbs[0];
    const totalGain = movers.reduce((s, m) => s + m.signed, 0);
    if (top.signed > 0) {
      let body = `${top.a.name} added the most: ${fmt(top.signed)}`;
      if (totalGain > 0 && top.signed <= totalGain) body += `, ${pctStr(top.signed / totalGain, false)} of your total gain`;
      body += '.';
      out.push({ id: 'top', title: 'Biggest contributor', body, tone: 'up' });
    }
    const growth = movers.filter((m) => !isLiability(m.a) && m.c.first.v > 100 && m.c.pct != null).sort((x, y) => y.c.pct - x.c.pct);
    if (growth.length > 1) {
      const best = growth[0], worst = growth[growth.length - 1];
      out.push({ id: 'pct', title: 'Fastest growing', body: `${best.a.name} grew fastest at ${pctStr(best.c.pct)}. ${worst.a.name} changed the least at ${pctStr(worst.c.pct)}.`, tone: 'neutral' });
    }
    const losers = byAbs.filter((m) => m.signed < 0);
    if (losers.length) {
      const l = losers[losers.length - 1];
      out.push({ id: 'down', title: 'Pulling back', body: `${l.a.name} ${isLiability(l.a) ? 'grew by' : 'dropped'} ${fmt(Math.abs(l.signed))} over this period.`, tone: 'down' });
    }
  }

  // 4. Allocation
  const alloc = allocation(lastDate);
  if (alloc.assets > 0 && alloc.parts.length) {
    const cash = alloc.parts.find((p) => p.group === 'cash');
    const ret = alloc.parts.find((p) => p.group === 'retirement');
    const bits = [];
    if (ret) bits.push(`${pctStr(ret.share, false)} sits in retirement accounts`);
    if (cash) bits.push(`${pctStr(cash.share, false)} is cash`);
    let body = bits.length ? cap(bits.join(' and ')) + '.' : '';
    if (alloc.debt > 0) body += ` You owe ${fmt(alloc.debt)} in debt.`;
    out.push({ id: 'alloc', title: 'Where your money is', body: body.trim(), tone: 'neutral', extra: { allocation: alloc } });
  }

  // 5. Monthly pace + milestone projection
  const months = monthlyChanges(from, to);
  if (months.length >= 2) {
    const avg = months.reduce((s, m) => s + m.delta, 0) / months.length;
    const best = months.reduce((a, b) => (b.delta > a.delta ? b : a));
    const worst = months.reduce((a, b) => (b.delta < a.delta ? b : a));
    let body = `On average you ${avg >= 0 ? 'gained' : 'lost'} ${fmt(Math.abs(avg))} a month. Best month: ${monthStr(best.month)} (${signed(best.delta)}).`;
    if (worst.delta < 0) body += ` Worst: ${monthStr(worst.month)} (${signed(worst.delta)}).`;
    const positive = months.filter((m) => m.delta > 0).length;
    body += ` ${positive} of ${months.length} months were up.`;
    out.push({ id: 'monthly', title: 'Monthly pace', body, tone: avg >= 0 ? 'up' : 'down' });

    const current = ch.last.v;
    const next = MILESTONES.find((m) => m > current);
    if (avg > 0 && next) {
      const monthsAway = (next - current) / avg;
      if (monthsAway < 600) {
        const when = new Date(); when.setMonth(when.getMonth() + Math.ceil(monthsAway));
        out.push({ id: 'milestone', title: `Next milestone: ${fmt(next)}`, body: `You're ${fmt(next - current)} away. At your average pace that's about ${monthsAway < 1.5 ? 'a month' : `${Math.round(monthsAway)} months`} out, around ${monthStr(isoDate(when))}.`, tone: 'neutral' });
      }
    }
  }

  // 6. Update habit / staleness
  const lastAny = allDates()[allDates().length - 1];
  if (lastAny) {
    const ago = daysBetween(lastAny, today());
    const inRange = allDates().filter((d) => d >= from && d <= to).length;
    const stale = accounts.filter((a) => !a.archived && accountHistory(a.id).length && daysBetween(accountHistory(a.id).at(-1).date, today()) > 30);
    let body = `${ago === 0 ? 'You updated today' : ago === 1 ? 'Last update was yesterday' : `Last update was ${ago} days ago`}. ${inRange} update${inRange === 1 ? '' : 's'} in this period.`;
    if (stale.length) body += ` ${stale.map((a) => a.name).join(', ')} ${stale.length === 1 ? 'hasn’t' : 'haven’t'} been updated in over a month.`;
    out.push({ id: 'habit', title: 'Update habit', body, tone: ago > 14 || stale.length ? 'warn' : 'neutral' });
  }

  return out;
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const fmt = (v) => usd.format(v);
const signed = (v) => `${v >= 0 ? '+' : '−'}${fmt(Math.abs(v))}`;
const pctStr = (v, sign = true) => `${sign && v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(1)}%`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthStr = (iso) => { const [y, m] = iso.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const dateStr = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}`; };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export { signedValueAt };
