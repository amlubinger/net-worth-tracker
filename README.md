# Net Worth

A private net worth tracker that installs on your iPhone as an app (PWA).
You enter balances by hand; everything is stored **only on your device** (localStorage). No server, no accounts, no tracking.

## Features

- **Update balances** for any date (checking, savings, 401(k), Roth IRA, brokerage, and more, including debts like credit cards and loans). Skip days whenever you like: the last known balance carries forward.
- **Charts** of total net worth and of each account, with a touch-and-drag crosshair. Compare accounts in dollars or as % change.
- **Time ranges:** 1M, 3M, 6M, YTD, 1Y, 3Y, All, or a custom date range. Every chart and insight follows the selected range.
- **Insights:** change and annualized pace, all-time high and biggest dip, top contributing account, fastest growing account, monthly gains and losses, allocation (cash, retirement, taxable), next milestone projection, and reminders about stale accounts.
- **Backup:** export JSON (restorable) or CSV (spreadsheet), and restore from a backup.
- Works offline, supports dark mode.

## Install on iPhone

1. Open the site in **Safari**.
2. Tap **Share**, then **Add to Home Screen**.
3. Launch it from the home screen icon.

Data saved inside the installed app is kept separately from Safari's, and iOS does not auto-clear it like regular website data. Still, export a backup from **Settings** now and then (it opens the share sheet, so you can save it to Files or iCloud Drive).

## Hosting

It's a static site with no build step, hosted on GitHub Pages: **Settings → Pages → Deploy from a branch → `main` / `(root)`**.

When you change the app, bump `VERSION` in `sw.js` (and `APP_VERSION` in `index.html`) so installed copies pick up the update. The update applies the next time you open the app after it has loaded once.

## Local development

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Files

| Path | Purpose |
| --- | --- |
| `index.html` | App shell and tab bar |
| `js/store.js` | Data model and localStorage persistence |
| `js/analytics.js` | Series, monthly changes, allocation, insights |
| `js/charts.js` | SVG line, bar, sparkline and segmented-bar charts |
| `js/app.js` | Screens and routing |
| `sw.js` | Offline caching |
