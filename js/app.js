import * as store from './store.js';
import { ACCOUNT_TYPES, GROUPS, isLiability } from './store.js';
import { el, money, signedMoney, pct, compact, parseMoney, fmtDate, RANGES, RANGE_NAMES, resolveRange, daysBetween, toDay } from './util.js';
import { totalSeries, accountSeries, rangeDates, change, monthlyChanges, buildInsights } from './analytics.js';
import { lineChart, stackedChart, changeBars, sparkline, segmentedBar, seriesColor } from './charts.js';

const main = document.getElementById('main');
const titleEl = document.getElementById('title');
const actionEl = document.getElementById('header-action');
const GROUP_COLORS = { cash: 'var(--s1)', retirement: 'var(--s7)', taxable: 'var(--s3)', other: 'var(--s4)' };
const GROUP_INK = { other: '#0b0b0b' };

// ---------- routing ----------
const routes = {
  '': overview,
  update: updateView,
  insights: insightsView,
  table: tableView,
  settings: settingsView,
  account: accountView,
};

function render() {
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  const view = routes[name] || overview;
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === (name === 'account' ? '' : name || '')));
  actionEl.replaceChildren();
  main.replaceChildren();
  view(arg);
  main.focus({ preventScroll: true });
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
store.subscribe(() => { if (!document.querySelector('dialog[open]')) render(); });

const setTitle = (t) => { titleEl.textContent = t; document.title = t === 'Net Worth' ? 'Net Worth' : `${t} · Net Worth`; };
const hasData = () => store.allDates().length > 0;

// ---------- shared UI ----------
function rangeBar() {
  const s = store.getSettings();
  const bar = el('div', { class: 'range-bar' });
  const seg = el('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Time range' });
  for (const [key, label] of RANGES) {
    seg.append(el('button', { role: 'tab', 'aria-selected': String(s.range === key), class: s.range === key ? 'on' : '', onclick: () => store.setSettings({ range: key }) }, label));
  }
  bar.append(seg);
  if (s.range === 'CUSTOM') {
    const r = resolveRange(s);
    bar.append(el('div', { class: 'custom-range' },
      el('label', {}, 'From ', el('input', { type: 'date', value: r.from, onchange: (e) => store.setSettings({ customFrom: e.target.value }) })),
      el('label', {}, 'To ', el('input', { type: 'date', value: r.to, onchange: (e) => store.setSettings({ customTo: e.target.value }) }))));
  }
  return bar;
}

function delta(ch, rangeKey) {
  if (!ch || ch.days === 0 && ch.abs === 0) return el('div', { class: 'delta muted' }, 'Add more entries to see change');
  const dir = ch.abs > 0 ? 'up' : ch.abs < 0 ? 'down' : 'flat';
  return el('div', { class: `delta ${dir}` },
    el('span', { class: 'arrow', 'aria-hidden': 'true' }, dir === 'up' ? '▲' : dir === 'down' ? '▼' : '■'),
    ` ${signedMoney(ch.abs)}`, ch.pct != null ? ` (${pct(ch.pct)})` : '',
    el('span', { class: 'muted' }, ` · ${RANGE_NAMES[rangeKey]}`));
}

function card(...children) { return el('section', { class: 'card' }, ...children); }

function emptyState() {
  return card(el('div', { class: 'empty' },
    el('h2', {}, 'Start tracking'),
    el('p', {}, 'Enter today’s balances for your accounts. Come back whenever you like: daily, weekly or monthly all work.'),
    el('a', { class: 'btn primary', href: '#/update' }, 'Enter balances'),
    el('button', { class: 'btn ghost', onclick: () => { if (confirm('Load two years of made-up sample data? You can clear it later in Settings.')) store.loadSampleData(); } }, 'Try with sample data')));
}

// ---------- Overview ----------
function overview() {
  setTitle('Net Worth');
  actionEl.append(el('a', { class: 'icon-btn', href: '#/update', 'aria-label': 'Update balances' }, '+'));
  if (!hasData()) { main.append(emptyState()); return; }
  const s = store.getSettings();
  const range = resolveRange(s);
  const series = totalSeries(range.from, range.to);
  const ch = change(series);
  const current = store.netWorthAt(store.today());

  main.append(rangeBar());
  main.append(card(
    el('div', { class: 'hero-label' }, 'Net worth'),
    el('div', { class: 'hero' }, money(current)),
    delta(ch, range.key),
  ));

  // Chart card: Combined (stacked) / Total / Compare
  const mode = ['stacked', 'total', 'compare'].includes(s.overviewChart) ? s.overviewChart : 'stacked';
  const modeSeg = el('div', { class: 'segmented small' },
    ...[['stacked', 'Combined'], ['total', 'Total'], ['compare', 'Compare']].map(([k, l]) =>
      el('button', { class: mode === k ? 'on' : '', 'aria-pressed': String(mode === k), onclick: () => store.setSettings({ overviewChart: k }) }, l)));
  const titles = { stacked: 'All accounts', total: 'Net worth', compare: 'Accounts compared' };
  const chartCard = card(el('div', { class: 'card-head' }, el('h2', {}, titles[mode]), modeSeg));
  const subSeg = (key, opts) => el('div', { class: 'sub-controls' }, el('div', { class: 'segmented small' },
    ...opts.map(([k, l]) => el('button', { class: s[key] === k ? 'on' : '', 'aria-pressed': String(s[key] === k), onclick: () => store.setSettings({ [key]: k }) }, l))));
  const dates = rangeDates(range.from, range.to);
  const accts = store.getAccounts().filter((a) => store.accountHistory(a.id).length);
  if (mode === 'total') {
    chartCard.append(lineChart({ series: [{ id: 'nw', name: 'Net worth', color: 'var(--s1)', points: series }], area: true, tipFormat: (v) => money(v) }));
  } else if (mode === 'stacked') {
    const share = s.stackMode === 'share';
    chartCard.append(subSeg('stackMode', [['value', '$'], ['share', '% of total']]));
    const shown = accts.filter((a) => !share || !isLiability(a));
    const layers = shown.map((a) => ({ id: a.id, name: a.name, color: seriesColor(a.colorSlot), negative: isLiability(a), values: dates.map((d) => store.signedValueAt(a, d) || 0) }));
    let total = dates.map((d) => store.netWorthAt(d) ?? 0);
    if (share) {
      const sums = dates.map((_, i) => layers.reduce((acc, L) => acc + Math.max(0, L.values[i]), 0));
      layers.forEach((L) => { L.values = L.values.map((v, i) => (sums[i] ? v / sums[i] : 0)); });
      total = null;
    }
    const fmtShare = (v) => `${Math.round(v * 100)}%`;
    chartCard.append(stackedChart({
      ts: dates.map(toDay), layers, total,
      yFormat: share ? fmtShare : compact,
      fixedDomain: share ? { lo: 0, hi: 1, ticks: [0, 0.25, 0.5, 0.75, 1] } : null,
      tipFormat: share ? (v) => `${(v * 100).toFixed(1)}%` : (v) => money(Math.abs(v)) ,
    }));
    chartCard.append(el('p', { class: 'hint chart-note' }, share
      ? 'Each account’s share of your total assets over time.'
      : shown.some(isLiability) ? 'Accounts stacked on top of each other. Debts sit below zero; the dark line is net worth.' : 'Accounts stacked on top of each other. The top edge is your net worth.'));
    chartCard.append(el('div', { class: 'legend' }, [...layers].reverse().map((x) => el('span', { class: 'legend-item' }, el('span', { class: 'swatch', style: { background: x.color } }), x.name))));
  } else {
    const compare = s.compareMode;
    chartCard.append(subSeg('compareMode', [['value', '$'], ['pct', '% change']]));
    const ser = accts.map((a) => {
      let points = accountSeries(a, range.from, range.to, dates);
      if (compare === 'pct' && points.length) {
        const base = points[0].v;
        points = base ? points.map((p) => ({ ...p, v: (p.v - base) / Math.abs(base) })) : [];
      }
      return { id: a.id, name: a.name, color: seriesColor(a.colorSlot), points };
    }).filter((x) => x.points.length);
    const fmtPct = (v) => pct(v, Math.abs(v) < 0.1 ? 1 : 0);
    chartCard.append(lineChart({ series: ser, yFormat: compare === 'pct' ? fmtPct : compact, tipFormat: compare === 'pct' ? (v) => pct(v) : (v) => money(v) }));
    chartCard.append(el('div', { class: 'legend' }, ser.map((x) => el('span', { class: 'legend-item' }, el('span', { class: 'line-key', style: { background: x.color } }), x.name))));
  }
  main.append(chartCard);

  // Accounts list
  const list = el('div', { class: 'acct-list' });
  const visible = store.getAccounts().filter((a) => !a.archived || store.valueAt(a.id, store.today()));
  for (const a of visible) {
    const pts = accountSeries(a, range.from, range.to, dates);
    const c = change(pts);
    const cur = store.valueAt(a.id, store.today());
    const good = c ? (isLiability(a) ? c.abs < 0 : c.abs > 0) : false;
    const bad = c ? (isLiability(a) ? c.abs > 0 : c.abs < 0) : false;
    list.append(el('a', { class: 'acct-row', href: `#/account/${a.id}` },
      el('span', { class: 'swatch', style: { background: seriesColor(a.colorSlot) } }),
      el('span', { class: 'acct-name' }, el('span', {}, a.name), el('small', {}, ACCOUNT_TYPES[a.type]?.label || '')),
      sparkline(pts, seriesColor(a.colorSlot)),
      el('span', { class: 'acct-val' },
        el('span', {}, cur == null ? '—' : (isLiability(a) ? '−' : '') + money(cur)),
        c && c.abs !== 0 ? el('small', { class: good ? 'up' : bad ? 'down' : '' }, `${c.abs > 0 ? '▲' : '▼'} ${pct(c.pct)}`) : el('small', { class: 'muted' }, ' '))));
  }
  main.append(card(el('div', { class: 'card-head' }, el('h2', {}, 'Accounts')), list));

  // Top insights teaser
  const ins = buildInsights(range.from, range.to).filter((i) => i.id !== 'headline').slice(0, 2);
  if (ins.length) {
    main.append(card(el('div', { class: 'card-head' }, el('h2', {}, 'Insights'), el('a', { href: '#/insights', class: 'link' }, 'See all')),
      ...ins.map(insightRow)));
  }
}

// ---------- Update balances ----------
function updateView() {
  setTitle('Update balances');
  const accts = store.getAccounts({ includeArchived: false });
  let date = store.today();
  const form = el('form', { class: 'update-form', autocomplete: 'off' });
  const dateInput = el('input', { type: 'date', value: date, max: store.today(), required: true });
  const rows = el('div', { class: 'card' });
  const inputs = new Map();

  const fillRows = () => {
    rows.replaceChildren();
    for (const a of accts) {
      const existing = store.getState().entries[a.id]?.[date];
      const prev = store.lastEntry(a.id, date);
      const prevBefore = existing != null ? (store.accountHistory(a.id).filter((p) => p.date < date).at(-1) || null) : prev;
      const input = el('input', {
        type: 'text', inputmode: 'decimal', enterkeyhint: 'next',
        placeholder: prevBefore ? money(prevBefore.value, true).replace('$', '') : '0.00',
        value: existing != null ? String(existing) : '',
        'aria-label': `${a.name} balance`,
      });
      inputs.set(a.id, input);
      const same = prevBefore ? el('button', { type: 'button', class: 'chip', onclick: () => { input.value = String(prevBefore.value); input.dispatchEvent(new Event('input')); } }, 'Same') : null;
      rows.append(el('label', { class: 'update-row' },
        el('span', { class: 'swatch', style: { background: seriesColor(a.colorSlot) } }),
        el('span', { class: 'acct-name' },
          el('span', {}, a.name, isLiability(a) ? el('small', { class: 'tag' }, 'owed') : null),
          el('small', {}, prevBefore ? `Last: ${money(prevBefore.value, true)} · ${fmtDate(prevBefore.date)}` : 'No entries yet')),
        el('span', { class: 'money-input' }, el('span', { class: 'prefix' }, '$'), input),
        same));
    }
    if (!accts.length) rows.append(el('p', { class: 'muted pad' }, 'No active accounts. Add one in Settings.'));
  };
  // Delete-this-date button, shown only when the selected date already has entries.
  const deleteBox = el('div', { class: 'delete-date' });
  const fillDelete = () => {
    const n = store.entriesOnDate(date);
    deleteBox.replaceChildren();
    if (!n) return;
    deleteBox.append(el('button', { type: 'button', class: 'btn danger block', onclick: () => {
      if (!confirm(`Delete all ${n} balance${n > 1 ? 's' : ''} entered for ${fmtDate(date)}? This can't be undone.`)) return;
      store.deleteDate(date);
      toast(`Deleted entries for ${fmtDate(date)}`);
    } }, `Delete entries for ${fmtDate(date)}`));
  };
  // Recent dates as quick picks, so a mistaken date is easy to find.
  const recent = el('div', { class: 'recent-dates' });
  const fillRecent = () => {
    const dates = store.allDates().slice(-6).reverse();
    recent.replaceChildren();
    if (!dates.length) return;
    recent.append(el('span', { class: 'muted small' }, 'Recent:'), ...dates.map((d) =>
      el('button', { type: 'button', class: `chip${d === date ? ' on' : ''}`, onclick: () => { dateInput.value = d; dateInput.dispatchEvent(new Event('change')); } }, fmtDate(d, { year: false }))));
  };
  const refresh = () => { fillRows(); fillDelete(); fillRecent(); };
  dateInput.addEventListener('change', () => { date = dateInput.value || store.today(); refresh(); });
  refresh();

  const status = el('p', { class: 'form-status', role: 'status' });
  form.append(
    card(el('label', { class: 'date-row' }, el('span', {}, 'Date'), dateInput),
      recent,
      el('p', { class: 'hint' }, 'Leave a field blank to keep its last balance. Saving a date that already has entries replaces them.')),
    rows,
    status,
    el('button', { type: 'submit', class: 'btn primary block' }, 'Save balances'),
    deleteBox);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const balances = {};
    const bad = [];
    for (const [id, input] of inputs) {
      const v = parseMoney(input.value);
      if (v === null) continue;
      if (isNaN(v)) bad.push(store.getAccount(id).name); else balances[id] = v;
    }
    if (bad.length) { status.textContent = `Check the amount for ${bad.join(', ')}.`; status.className = 'form-status error'; return; }
    if (!Object.keys(balances).length) { status.textContent = 'Enter at least one balance.'; status.className = 'form-status error'; return; }
    store.setBalances(date, balances);
    toast(`Saved ${Object.keys(balances).length} balance${Object.keys(balances).length > 1 ? 's' : ''} for ${fmtDate(date)}`);
    location.hash = '#/';
  });
  main.append(form);
  setTimeout(() => inputs.values().next().value?.focus?.({ preventScroll: true }), 50);
}

// ---------- Table ----------
function tableView() {
  setTitle('Table');
  actionEl.append(el('a', { class: 'icon-btn', href: '#/update', 'aria-label': 'Add entry' }, '+'));
  if (!hasData()) { main.append(emptyState()); return; }
  const range = resolveRange(store.getSettings());
  main.append(rangeBar());
  const entries = store.getState().entries;
  const accts = store.getAccounts();
  const dates = store.allDates().filter((d) => d >= range.from && d <= range.to).reverse();

  const thead = el('thead', {}, el('tr', {},
    el('th', { class: 'sticky' }, 'Date'),
    ...accts.map((a) => el('th', { class: 'num' }, el('span', { class: 'swatch sm', style: { background: seriesColor(a.colorSlot) } }), a.name)),
    el('th', { class: 'num' }, 'Net worth'),
    el('th', { class: 'act' }, el('span', { class: 'sr' }, 'Actions'))));
  const tbody = el('tbody');
  for (const d of dates) {
    const nw = store.netWorthAt(d);
    tbody.append(el('tr', { onclick: (e) => { if (!e.target.closest('button')) dateDialog(d); } },
      el('td', { class: 'sticky' }, fmtDate(d)),
      ...accts.map((a) => {
        const v = entries[a.id]?.[d];
        if (v != null) return el('td', { class: 'num' }, (isLiability(a) ? '−' : '') + money(v));
        const carried = store.valueAt(a.id, d);
        return el('td', { class: 'num carried', title: 'No entry this day; last balance carried forward' }, carried == null ? '' : (isLiability(a) ? '−' : '') + money(carried));
      }),
      el('td', { class: 'num strong' }, money(nw)),
      el('td', { class: 'act' },
        el('button', { class: 'row-btn', 'aria-label': `Edit ${fmtDate(d)}`, onclick: () => dateDialog(d) }, '✎'),
        el('button', { class: 'row-btn danger', 'aria-label': `Delete ${fmtDate(d)}`, onclick: () => {
          if (confirm(`Delete all entries for ${fmtDate(d)}?`)) { store.deleteDate(d); toast(`Deleted ${fmtDate(d)}`); }
        } }, '✕'))));
  }
  main.append(card(
    el('div', { class: 'card-head' }, el('h2', {}, `${dates.length} entr${dates.length === 1 ? 'y' : 'ies'}`), el('span', { class: 'muted small' }, 'Tap a row to edit')),
    dates.length ? el('div', { class: 'table-scroll' }, el('table', { class: 'data-table' }, thead, tbody))
      : el('p', { class: 'muted pad' }, 'No entries in this range.'),
    el('p', { class: 'hint' }, 'Gray values had no entry that day, so the previous balance carries forward.')));
}

function dateDialog(date) {
  const entries = store.getState().entries;
  const accts = store.getAccounts().filter((a) => !a.archived || entries[a.id]?.[date] != null);
  const inputs = new Map();
  const fields = accts.map((a) => {
    const v = entries[a.id]?.[date];
    const input = el('input', { type: 'text', inputmode: 'decimal', value: v != null ? String(v) : '', placeholder: 'no entry', 'aria-label': `${a.name} balance` });
    inputs.set(a.id, input);
    return el('label', { class: 'field row' },
      el('span', {}, el('span', { class: 'swatch sm', style: { background: seriesColor(a.colorSlot) } }), a.name, isLiability(a) ? ' (owed)' : ''),
      el('span', { class: 'money-input' }, el('span', { class: 'prefix' }, '$'), input));
  });
  fields.push(el('p', { class: 'hint' }, 'Clear a field to remove that account’s entry for this day.'));
  openDialog(fmtDate(date), fields, [
    { label: 'Delete day', cls: 'danger', fn: () => {
      if (!confirm(`Delete all entries for ${fmtDate(date)}?`)) return false;
      store.deleteDate(date); toast(`Deleted ${fmtDate(date)}`); return true;
    } },
    { label: 'Save', cls: 'primary', fn: () => {
      const set = {}, clear = [];
      for (const [id, input] of inputs) {
        const v = parseMoney(input.value);
        if (v === null) { if (entries[id]?.[date] != null) clear.push(id); continue; }
        if (isNaN(v)) { input.focus(); return false; }
        set[id] = v;
      }
      clear.forEach((id) => store.deleteEntry(id, date));
      if (Object.keys(set).length) store.setBalances(date, set);
      toast(`Saved ${fmtDate(date)}`);
      return true;
    } },
  ]);
}

// ---------- Insights ----------
function insightRow(i) {
  const icon = { up: '▲', down: '▼', warn: '!', neutral: '●' }[i.tone] || '●';
  const row = el('div', { class: `insight ${i.tone}` },
    el('span', { class: 'insight-icon', 'aria-hidden': 'true' }, icon),
    el('div', {}, el('h3', {}, i.title), el('p', {}, i.body)));
  return row;
}

function insightsView() {
  setTitle('Insights');
  if (!hasData()) { main.append(emptyState()); return; }
  const range = resolveRange(store.getSettings());
  main.append(rangeBar());
  const ins = buildInsights(range.from, range.to);
  const alloc = ins.find((i) => i.id === 'alloc');

  main.append(card(el('div', { class: 'card-head' }, el('h2', {}, 'Highlights')), ...ins.filter((i) => i.id !== 'alloc').map(insightRow)));

  const months = monthlyChanges(range.from, range.to);
  main.append(card(el('div', { class: 'card-head' }, el('h2', {}, 'Monthly change')),
    el('p', { class: 'hint' }, 'How much net worth moved each month. Includes market moves and money you added.'),
    changeBars({ data: months }),
    el('div', { class: 'legend' },
      el('span', { class: 'legend-item' }, el('span', { class: 'swatch', style: { background: 'var(--pos)' } }), 'Gain'),
      el('span', { class: 'legend-item' }, el('span', { class: 'swatch', style: { background: 'var(--neg)' } }), 'Loss'))));

  if (alloc) {
    const parts = alloc.extra.allocation.parts.map((p) => ({ ...p, color: GROUP_COLORS[p.group], ink: GROUP_INK[p.group] }));
    const table = el('table', { class: 'table' },
      el('tbody', {}, ...alloc.extra.allocation.parts.map((p) => el('tr', {}, el('td', {}, p.name), el('td', { class: 'num' }, money(p.value)), el('td', { class: 'num muted' }, `${(p.share * 100).toFixed(1)}%`))),
        alloc.extra.allocation.debt > 0 ? el('tr', {}, el('td', {}, 'Debt'), el('td', { class: 'num' }, `−${money(alloc.extra.allocation.debt)}`), el('td', {})) : null));
    main.append(card(el('div', { class: 'card-head' }, el('h2', {}, alloc.title)), el('p', { class: 'hint' }, alloc.body), segmentedBar(parts), table));
  }

  // Per-account performance table for the range
  const dates = rangeDates(range.from, range.to);
  const rows = store.getAccounts().map((a) => ({ a, c: change(accountSeries(a, range.from, range.to, dates)) })).filter((r) => r.c);
  if (rows.length) {
    main.append(card(el('div', { class: 'card-head' }, el('h2', {}, 'Account changes')),
      el('table', { class: 'table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Account'), el('th', { class: 'num' }, 'Start'), el('th', { class: 'num' }, 'Now'), el('th', { class: 'num' }, 'Change'))),
        el('tbody', {}, ...rows.map(({ a, c }) => el('tr', {},
          el('td', {}, el('span', { class: 'swatch sm', style: { background: seriesColor(a.colorSlot) } }), a.name),
          el('td', { class: 'num' }, compact(c.first.v)), el('td', { class: 'num' }, compact(c.last.v)),
          el('td', { class: 'num' }, pct(c.pct))))))));
  }
}

// ---------- Account detail ----------
function accountView(id) {
  const a = store.getAccount(id);
  if (!a) { location.hash = '#/'; return; }
  setTitle(a.name);
  actionEl.append(el('button', { class: 'icon-btn text', onclick: () => accountDialog(a) }, 'Edit'));
  main.prepend(el('a', { href: '#/', class: 'back' }, '‹ Overview'));
  const range = resolveRange(store.getSettings());
  const pts = accountSeries(a, range.from, range.to);
  const c = change(pts);
  const cur = store.valueAt(a.id, store.today());
  main.append(rangeBar());
  main.append(card(
    el('div', { class: 'hero-label' }, `${ACCOUNT_TYPES[a.type]?.label || ''}${isLiability(a) ? ' · amount owed' : ''}${a.archived ? ' · archived' : ''}`),
    el('div', { class: 'hero' }, money(cur)),
    c ? delta(c, range.key) : null,
    lineChart({ series: [{ id: a.id, name: a.name, color: seriesColor(a.colorSlot), points: pts }], area: true, tipFormat: (v) => money(v, true), emptyText: 'No entries in this range' })));

  const hist = [...store.accountHistory(a.id)].reverse();
  const list = el('div', { class: 'history' });
  hist.forEach((p, i) => {
    const prev = hist[i + 1];
    const d = prev ? p.value - prev.value : null;
    list.append(el('div', { class: 'hist-row' },
      el('span', {}, fmtDate(p.date)),
      el('span', { class: 'num' }, money(p.value, true)),
      el('span', { class: 'num muted small' }, d == null ? '' : signedMoney(d)),
      el('button', { class: 'chip', 'aria-label': `Edit entry for ${fmtDate(p.date)}`, onclick: () => entryDialog(a, p) }, 'Edit')));
  });
  main.append(card(el('div', { class: 'card-head' }, el('h2', {}, `History`), el('span', { class: 'muted small' }, `${hist.length} entries`)),
    hist.length ? list : el('p', { class: 'muted pad' }, 'No entries yet.')));
}

function entryDialog(a, p) {
  const input = el('input', { type: 'text', inputmode: 'decimal', value: String(p.value) });
  openDialog(`${a.name} · ${fmtDate(p.date)}`, [el('label', { class: 'field' }, el('span', {}, 'Balance'), el('span', { class: 'money-input' }, el('span', { class: 'prefix' }, '$'), input))], [
    { label: 'Delete', cls: 'danger', fn: () => { if (confirm('Delete this entry?')) { store.deleteEntry(a.id, p.date); return true; } return false; } },
    { label: 'Save', cls: 'primary', fn: () => { const v = parseMoney(input.value); if (v == null || isNaN(v)) return false; store.setBalances(p.date, { [a.id]: v }); return true; } },
  ]);
}

// ---------- Settings ----------
function settingsView() {
  setTitle('Settings');
  const accts = store.getAccounts();
  const list = el('div', { class: 'settings-list' });
  accts.forEach((a, i) => {
    list.append(el('div', { class: 'set-row' },
      el('span', { class: 'swatch', style: { background: seriesColor(a.colorSlot) } }),
      el('span', { class: 'acct-name' }, el('span', {}, a.name), el('small', {}, `${ACCOUNT_TYPES[a.type]?.label}${a.archived ? ' · archived' : ''}`)),
      el('button', { class: 'chip', disabled: i === 0, 'aria-label': `Move ${a.name} up`, onclick: () => store.moveAccount(a.id, -1) }, '↑'),
      el('button', { class: 'chip', disabled: i === accts.length - 1, 'aria-label': `Move ${a.name} down`, onclick: () => store.moveAccount(a.id, 1) }, '↓'),
      el('button', { class: 'chip', onclick: () => accountDialog(a) }, 'Edit')));
  });
  main.append(card(el('div', { class: 'card-head' }, el('h2', {}, 'Accounts'), el('button', { class: 'link', onclick: () => accountDialog(null) }, '+ Add account')), list));

  const fileInput = el('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const text = await f.text();
      if (confirm('Replace all data on this device with this backup?')) { store.importJSON(text); toast('Backup restored'); }
    } catch (err) { alert(err.message || 'Could not read that file.'); }
    e.target.value = '';
  } });
  const lastBackup = localStorage.getItem('nwt.lastBackup');
  main.append(card(el('div', { class: 'card-head' }, el('h2', {}, 'Your data')),
    el('p', { class: 'hint' }, 'Everything is stored only on this device. Nothing is sent to a server. Export a backup now and then so you can restore it on a new phone.',
      lastBackup ? ` Last backup: ${fmtDate(lastBackup)} (${daysBetween(lastBackup, store.today())} days ago).` : ' You haven’t made a backup yet.'),
    el('div', { class: 'btn-col' },
      el('button', { class: 'btn', onclick: () => { download(`net-worth-backup-${store.today()}.json`, store.exportJSON(), 'application/json'); localStorage.setItem('nwt.lastBackup', store.today()); } }, 'Export backup (JSON)'),
      el('button', { class: 'btn', onclick: () => download(`net-worth-${store.today()}.csv`, store.exportCSV(), 'text/csv') }, 'Export spreadsheet (CSV)'),
      el('button', { class: 'btn', onclick: () => fileInput.click() }, 'Restore from backup'),
      fileInput,
      el('button', { class: 'btn ghost', onclick: () => { if (confirm('Replace all data with made-up sample data?')) store.loadSampleData(); } }, 'Load sample data'),
      el('button', { class: 'btn danger', onclick: () => { if (confirm('Delete ALL accounts and balances on this device? This cannot be undone.') && confirm('Are you sure? Export a backup first if you want to keep it.')) store.resetAll(); } }, 'Erase all data'))));

  const persist = el('span', { class: 'muted' }, 'Checking…');
  navigator.storage?.persisted?.().then((p) => { persist.textContent = p ? 'Protected from automatic clearing' : 'Not yet protected. Add to Home Screen for best results.'; }).catch(() => { persist.textContent = 'Unknown'; });
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  main.append(card(el('div', { class: 'card-head' }, el('h2', {}, 'About')),
    el('p', { class: 'hint' }, `Installed as app: ${standalone ? 'yes' : 'no. In Safari tap Share, then Add to Home Screen.'}`),
    el('p', { class: 'hint' }, 'Storage: ', persist),
    el('p', { class: 'hint' }, `Version ${window.APP_VERSION || ''}`)));
}

function accountDialog(a) {
  const name = el('input', { type: 'text', value: a?.name || '', required: true, maxlength: 40, placeholder: 'e.g. Fidelity 401(k)' });
  const type = el('select', {}, ...Object.entries(GROUPS).map(([g, gl]) =>
    el('optgroup', { label: gl }, ...Object.entries(ACCOUNT_TYPES).filter(([, t]) => t.group === g).map(([k, t]) => el('option', { value: k, selected: (a?.type || 'checking') === k }, t.label)))));
  const archived = el('input', { type: 'checkbox', checked: !!a?.archived });
  const fields = [
    el('label', { class: 'field' }, el('span', {}, 'Name'), name),
    el('label', { class: 'field' }, el('span', {}, 'Type'), type),
    el('p', { class: 'hint' }, 'Debt types (credit card, loan, mortgage) subtract from net worth. Enter them as the amount owed.'),
  ];
  if (a) fields.push(el('label', { class: 'field check' }, archived, el('span', {}, 'Archived (closed account; hidden from Update, history still counts)')));
  const buttons = [];
  if (a) buttons.push({ label: 'Delete', cls: 'danger', fn: () => {
    if (!confirm(`Delete ${a.name} and all ${store.accountHistory(a.id).length} of its entries? To keep history, archive it instead.`)) return false;
    store.deleteAccount(a.id); if (location.hash.includes(a.id)) location.hash = '#/'; return true;
  } });
  buttons.push({ label: a ? 'Save' : 'Add', cls: 'primary', fn: () => {
    const n = name.value.trim(); if (!n) { name.focus(); return false; }
    if (a) store.updateAccount(a.id, { name: n, type: type.value, archived: archived.checked });
    else store.addAccount({ name: n, type: type.value });
    return true;
  } });
  openDialog(a ? 'Edit account' : 'New account', fields, buttons);
}

// ---------- helpers ----------
function openDialog(title, fields, buttons) {
  const dlg = el('dialog', { class: 'sheet' });
  const form = el('form', { method: 'dialog' });
  form.append(el('h2', {}, title), ...fields, el('div', { class: 'dialog-actions' },
    el('button', { type: 'button', class: 'btn ghost', onclick: () => dlg.close() }, 'Cancel'),
    ...buttons.map((b) => el('button', { type: b.cls === 'primary' ? 'submit' : 'button', class: `btn ${b.cls}`, onclick: (e) => {
      e.preventDefault();
      const ok = b.fn();
      if (ok) dlg.close();
    } }, b.label))));
  dlg.append(form);
  dlg.addEventListener('close', () => { dlg.remove(); render(); });
  document.body.append(dlg);
  dlg.showModal();
}

function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const file = new File([blob], filename, { type });
  // iOS: the share sheet lets you save to Files / AirDrop / email.
  if (navigator.canShare?.({ files: [file] }) && /iPhone|iPad|iPod/.test(navigator.userAgent)) {
    navigator.share({ files: [file], title: filename }).catch(() => {});
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toast(msg) {
  const t = el('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2400);
}

// ---------- boot ----------
render();
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e));
}
