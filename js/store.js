// Local-only data store. Everything lives in localStorage on this device.

const KEY = 'nwt.v1';

export const ACCOUNT_TYPES = {
  checking:   { label: 'Checking',        group: 'cash' },
  savings:    { label: 'Savings',         group: 'cash' },
  k401:       { label: '401(k)',          group: 'retirement' },
  roth:       { label: 'Roth IRA',        group: 'retirement' },
  ira:        { label: 'Traditional IRA', group: 'retirement' },
  hsa:        { label: 'HSA',             group: 'retirement' },
  brokerage:  { label: 'Brokerage',       group: 'taxable' },
  crypto:     { label: 'Crypto',          group: 'taxable' },
  property:   { label: 'Property',        group: 'other' },
  otherAsset: { label: 'Other asset',     group: 'other' },
  creditCard: { label: 'Credit card',     group: 'debt', liability: true },
  loan:       { label: 'Loan',            group: 'debt', liability: true },
  mortgage:   { label: 'Mortgage',        group: 'debt', liability: true },
};

export const GROUPS = {
  cash:       'Cash',
  retirement: 'Retirement',
  taxable:    'Taxable investments',
  other:      'Other assets',
  debt:       'Debt',
};

export const isLiability = (acct) => !!ACCOUNT_TYPES[acct.type]?.liability;

const DEFAULT_ACCOUNTS = [
  ['Checking', 'checking'],
  ['Savings', 'savings'],
  ['401(k)', 'k401'],
  ['Roth IRA', 'roth'],
  ['Brokerage', 'brokerage'],
];

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

function freshState() {
  return {
    version: 1,
    accounts: DEFAULT_ACCOUNTS.map(([name, type], i) => ({
      id: uid(), name, type, colorSlot: i, archived: false,
    })),
    // entries[accountId][YYYY-MM-DD] = balance (liabilities stored as positive amount owed)
    entries: {},
    settings: { range: '1Y', customFrom: null, customTo: null, overviewChart: 'stacked', stackMode: 'value', compareMode: 'value', tableShowAll: false },
  };
}

let state = load();
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch (e) {
    console.error('Failed to load data', e);
  }
  return freshState();
}

function normalize(s) {
  const base = freshState();
  return {
    version: 1,
    accounts: Array.isArray(s.accounts) ? s.accounts : base.accounts,
    entries: s.entries && typeof s.entries === 'object' ? s.entries : {},
    settings: { ...base.settings, ...(s.settings || {}) },
  };
}

function save() {
  localStorage.setItem(KEY, JSON.stringify(state));
  invalidate();
  listeners.forEach((fn) => fn());
}

export const subscribe = (fn) => listeners.add(fn);
export const getState = () => state;
export const getSettings = () => state.settings;
export function setSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  save();
}

// ---------- accounts ----------
export const getAccounts = ({ includeArchived = true } = {}) =>
  state.accounts.filter((a) => includeArchived || !a.archived);
export const getAccount = (id) => state.accounts.find((a) => a.id === id);

function nextColorSlot() {
  const used = new Set(state.accounts.map((a) => a.colorSlot));
  for (let i = 0; i < 8; i++) if (!used.has(i)) return i;
  return -1; // beyond 8 accounts: neutral gray
}

export function addAccount({ name, type }) {
  const acct = { id: uid(), name, type, colorSlot: nextColorSlot(), archived: false };
  state.accounts.push(acct);
  save();
  return acct;
}
export function updateAccount(id, patch) {
  const a = getAccount(id);
  if (a) Object.assign(a, patch);
  save();
}
export function deleteAccount(id) {
  state.accounts = state.accounts.filter((a) => a.id !== id);
  delete state.entries[id];
  save();
}
export function moveAccount(id, dir) {
  const i = state.accounts.findIndex((a) => a.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= state.accounts.length) return;
  [state.accounts[i], state.accounts[j]] = [state.accounts[j], state.accounts[i]];
  save();
}

// ---------- entries ----------
export function setBalances(date, balances) {
  for (const [id, value] of Object.entries(balances)) {
    if (!state.entries[id]) state.entries[id] = {};
    state.entries[id][date] = value;
  }
  save();
}
// Removes every account's entry on a date. Returns how many were removed.
export function deleteDate(date) {
  let n = 0;
  for (const id of Object.keys(state.entries)) {
    if (state.entries[id] && date in state.entries[id]) { delete state.entries[id][date]; n++; }
  }
  save();
  return n;
}
export const entriesOnDate = (date) => Object.keys(state.entries).filter((id) => state.entries[id]?.[date] != null && getAccount(id)).length;

export function deleteEntry(accountId, date) {
  if (state.entries[accountId]) delete state.entries[accountId][date];
  save();
}

// Sorted [{date, value}] per account, cached until the next save.
let cache = null;
function invalidate() { cache = null; }
function build() {
  const series = {};
  const dates = new Set();
  for (const acct of state.accounts) {
    const e = state.entries[acct.id] || {};
    const arr = Object.keys(e).sort().map((date) => ({ date, value: Number(e[date]) }));
    series[acct.id] = arr;
    arr.forEach((p) => dates.add(p.date));
  }
  cache = { series, dates: [...dates].sort() };
  return cache;
}
export const accountHistory = (id) => (cache || build()).series[id] || [];
export const allDates = () => (cache || build()).dates;

// Balance of an account on a date, carrying the last known value forward. null if no data yet.
export function valueAt(id, date) {
  const arr = accountHistory(id);
  let lo = 0, hi = arr.length - 1, ans = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].date <= date) { ans = arr[mid].value; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}
export function lastEntry(id, beforeOrOn) {
  const arr = accountHistory(id);
  for (let i = arr.length - 1; i >= 0; i--) if (!beforeOrOn || arr[i].date <= beforeOrOn) return arr[i];
  return null;
}

// Signed contribution to net worth (liabilities negative).
export function signedValueAt(acct, date) {
  const v = valueAt(acct.id, date);
  if (v == null) return null;
  return isLiability(acct) ? -v : v;
}
export function netWorthAt(date) {
  let total = 0, any = false;
  for (const a of state.accounts) {
    const v = signedValueAt(a, date);
    if (v != null) { total += v; any = true; }
  }
  return any ? total : null;
}

// ---------- import / export ----------
export const exportJSON = () => JSON.stringify({ app: 'net-worth-tracker', exportedAt: new Date().toISOString(), ...state }, null, 2);

export function exportCSV() {
  const accts = state.accounts;
  const header = ['date', ...accts.map((a) => `"${a.name.replace(/"/g, '""')}"`), 'net_worth'];
  const rows = allDates().map((d) => [
    d,
    ...accts.map((a) => (state.entries[a.id]?.[d] ?? '')),
    netWorthAt(d)?.toFixed(2) ?? '',
  ]);
  return [header, ...rows].map((r) => r.join(',')).join('\n');
}

export function importJSON(text) {
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed.accounts) || typeof parsed.entries !== 'object') {
    throw new Error('That file does not look like a Net Worth export.');
  }
  state = normalize(parsed);
  save();
}

export function resetAll() {
  state = freshState();
  save();
}

// Realistic-ish demo history so the charts have something to show.
export function loadSampleData() {
  const s = freshState();
  const [chk, sav, k401, roth, brk] = s.accounts;
  let v = { [chk.id]: 4200, [sav.id]: 15000, [k401.id]: 62000, [roth.id]: 21000, [brk.id]: 18000 };
  const today = new Date();
  const start = new Date(today); start.setDate(start.getDate() - 730);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
    const market = (rnd() - 0.488) * 0.016 + (d.getMonth() === 3 && d.getFullYear() === today.getFullYear() - 1 ? -0.006 : 0);
    v[k401.id] = v[k401.id] * (1 + market) + (d.getDate() === 15 ? 950 : 0);
    v[roth.id] = v[roth.id] * (1 + market * 1.1) + (d.getDate() === 1 ? 580 : 0);
    v[brk.id] = v[brk.id] * (1 + market * 1.3) + (d.getDate() === 20 ? 300 : 0);
    if (d.getDate() === 20) v[chk.id] -= 300;
    v[chk.id] = Math.max(800, v[chk.id] + (d.getDate() === 1 || d.getDate() === 15 ? 2600 : 0) - rnd() * 260);
    if (d.getDate() === 2) { v[sav.id] += 700; v[chk.id] -= 700; }
    if (rnd() < 0.45 || d.getTime() === today.getTime()) {
      const date = isoDate(d);
      for (const [id, val] of Object.entries(v)) {
        (s.entries[id] ||= {})[date] = Math.round(val * 100) / 100;
      }
    }
  }
  state = s;
  save();
}

export function isoDate(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export const today = () => isoDate(new Date());
