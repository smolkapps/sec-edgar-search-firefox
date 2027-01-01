# SEC EDGAR Search

Search the U.S. SEC's [EDGAR](https://www.sec.gov/edgar/search/) full-text filing database from your browser address bar or a toolbar popup. Queries go straight to EDGAR's public search endpoint with no account, no API key, no paywall, and no telemetry. Free and open source under the MIT license.

> Independent tool; not affiliated with or endorsed by the U.S. Securities and Exchange Commission. Per [sec.gov](https://www.sec.gov/about/privacy-information), information posted on SEC.gov is public information and may be copied or distributed.

| Dark mode (10-K + date filter) | Light mode (DEF 14A + date filter) |
| --- | --- |
| ![SEC EDGAR Search popup in dark mode showing 10-K results for "revenue recognition" filed after 2024-01-01](marketing/screenshots/popup-dark-results.png) | ![SEC EDGAR Search popup in light mode showing DEF 14A proxy results for "executive compensation" filed after 2024-01-01](marketing/screenshots/popup-light-filters.png) |

## What it does

- **Address-bar search (`edgar`).** Type `edgar` and a space in the URL bar, followed by your query (for example, `edgar "revenue recognition" form:10-K` or `edgar cik:320193 form:10-K`), and press Enter to open SEC's full-text search page with those filters applied. As you type, inline suggestions preview the parsed filters and offer quick form narrowings (`10-K`, `10-Q`, `8-K`, `DEF 14A`). Pressing Enter on an empty `edgar` prompt opens the EDGAR search home page.
- **Address-bar query operators** (parsed in the `edgar ` omnibox; the popup uses form chips and date inputs instead):
  - `form:10-K`, `forms:10-K, 8-K`, `form:DEF 14A`, `form:"DEF 14A"`, `form:SC 13D`, `form:SCHEDULE 13D`, `form:NT 10-K` (repeatable; `SC 13D` and `SC 13G` automatically include SEC's post-December-2024 `SCHEDULE 13D` and `SCHEDULE 13G` filings)
  - `cik:0000320193` (zero-padding is optional; repeatable)
  - `after:YYYY-MM-DD` and `before:YYYY-MM-DD` (also `from:` and `to:`; EDGAR full-text search coverage starts in 2001, one-sided bounds pair automatically with `2001-01-01` or today, and reversed dates swap automatically)
  - `"quoted phrase"` (passed through to EDGAR verbatim)
- **Toolbar popup.** Click the toolbar icon to run full-text searches inline, toggle 13 common SEC form chips (`10-K`, `10-Q`, `8-K`, `S-1`, `DEF 14A`, `13F-HR`, `4`, `3`, `SC 13D`, `SC 13G`, `424B5`, `20-F`, `6-K`), filter by filing dates, and open the filing document, the filing index, or the full EDGAR search page in a new tab. When SEC returns an `xsl` stylesheet directory on XML forms such as Form 4 or 13F-HR, the document link opens SEC's rendered HTML view instead of raw XML. When SEC caps the reported hit count at 10,000 (`relation: "gte"`), the popup displays `10,000+`.
- **Light, dark, and 54 interface locales.** Follows your browser's system color scheme (`prefers-color-scheme`) and ships WebExtension `_locales/` translations across 54 locales in Firefox (including `nb`, `nn`, `no`, `fa`, `ur`, `my` and 4 RTL languages: `ar`, `he`, `fa`, `ur`) and 50 strictly Chrome Web Store-valid locales in Chromium (`my`, `nb`, `nn`, `ur` omitted from the Chromium bundle). SEC EDGAR filings themselves are indexed in their original submitted text (mostly English), so use English terms when searching filing bodies.

## Install

Store listings on Firefox Add-ons (AMO) and the Chrome Web Store aren't live yet. Until signed store packages are published, you can install the prebuilt v1.1.1 packages from [GitHub Releases](https://github.com/smolkapps/sec-edgar-search-firefox/releases) or build from source.

### Firefox (140+)

1. Download `sec-edgar-search-firefox-1.1.1.zip` from [GitHub Releases](https://github.com/smolkapps/sec-edgar-search-firefox/releases) (or run `npm run build` locally to generate `dist/`).
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on...** and select the downloaded `.zip` file (or `dist/manifest.json` if building locally).
4. Type `edgar ` in the address bar or click the toolbar icon.

Standard Firefox release builds only keep temporary add-ons loaded until the browser restarts. Permanent installation on standard Firefox release builds waits on a future AMO listing (or a Firefox build that allows unsigned add-ons).

### Chrome, Edge, Brave, and other Chromium browsers

1. Download `sec-edgar-search-chromium-1.1.1.zip` from [GitHub Releases](https://github.com/smolkapps/sec-edgar-search-firefox/releases) and unzip it into a permanent folder (or run `npm run build` locally to generate `dist-chromium/`).
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the unzipped folder (or `dist-chromium/`).

## Privacy and permissions

The extension requests zero browsing-history or `tabs` permissions. Its manifest only declares `host_permissions` for `https://efts.sec.gov/*` (the public EDGAR full-text search JSON endpoint). Clicking filing links or `Open on EDGAR` opens regular browser tabs on `www.sec.gov` without needing extra host permissions.

In Firefox 140+, the manifest declares `data_collection_permissions`:

- `required: ["searchTerms"]`, because full-text queries you submit in the popup are sent to `efts.sec.gov`.
- `optional: ["personallyIdentifyingInfo"]`, which is requested in Firefox if you enter your own contact email in the popup for SEC's fair-access `User-Agent` header. Searches run immediately with the default `User-Agent` (`SEC-EDGAR-Search/1.1 hello@smolkapps.com`) so the popup never blocks behind Firefox's permission prompt; once granted, subsequent searches use your custom email. If you leave the field blank or decline, the extension keeps using the default `User-Agent` and won't prompt again unless you clear and re-enter an email.

Your optional contact email stays in your browser's `localStorage` and isn't sent anywhere other than `efts.sec.gov`. Because Chromium currently drops custom `User-Agent` headers in `fetch()` (Chromium issue 571722), the contact-email setting is shown in Firefox only. No analytics, tracking, or third-party servers are contacted.

## Public SEC endpoints used

| Purpose | URL | How it's used |
| --- | --- | --- |
| Full-text search (JSON) | `https://efts.sec.gov/LATEST/search-index` | Called by popup `fetch()` (`host_permissions`) |
| Full-text search (web UI) | `https://www.sec.gov/edgar/search/#/q=...` | Opened in a browser tab from omnibox / popup |
| Filing documents & indexes | `https://www.sec.gov/Archives/edgar/data/...` | Opened in a browser tab from popup results |
| Ticker to CIK table | `https://www.sec.gov/files/company_tickers.json` | Exported library helper (`src/lib/client.ts`), not fetched by the UI |

## Build and test from source

Requires Node 18+ (tested on Node 24) and Python 3 (for the i18n and manifest check).

```bash
npm install
npm run typecheck  # TypeScript check
npm test           # Vitest unit, omnibox, popup, and i18n tests
npm run build      # builds dist/ (Firefox MV3) and dist-chromium/ (Chromium MV3)
npm run test:i18n  # Python check across 54 Firefox / 50 Chromium locales, manifests, and built bundles
npm run zip        # writes both browser zips and SHA256SUMS.txt to web-ext-artifacts/
```

`npm run build` runs three steps:

1. `scripts/build-background.mjs` bundles `src/background/index.ts` as an IIFE to `dist/background/index.js` via esbuild (targets `firefox140` and `chrome115`).
2. `vite build` builds the React popup into `dist/popup/`.
3. `scripts/finalize.mjs` copies `manifest.json`, `_locales/` (54 locales), and PNG icons into `dist/` (Firefox MV3), generates `dist-chromium/` with `background.service_worker` and the 50 Chrome Web Store-valid locales (Chromium MV3), checks that versions match `package.json`, and checks that every referenced file exists.

## Project layout

```text
_locales/             WebExtension message catalogs across 54 locales (50 CWS-valid in Chromium build)
src/
  lib/edgar.ts        Pure query builders, command parser, response parser, ticker helper
  lib/client.ts       Fetch client with SEC fair-access User-Agent and single 5xx retry
  lib/i18n.ts         WebExtension i18n bridge (browser/chrome.i18n + data-i18n + RTL)
  lib/runtime.ts      Firefox vs Chromium runtime detection (moz-extension vs chrome-extension)
  background/         Omnibox parser/suggestions + WebExtension event wiring
  popup/              React popup UI (App.tsx, main.tsx, index.html, styles.css)
public/
  manifest.json       Firefox MV3 manifest (source of truth; Chromium manifest derived at build)
  icons/              SVG source + 16/32/48/96/128 PNG icons
store-listings/       Localized store listing drafts across 54 locales (policy_revision synced)
test/                 Vitest unit, client, omnibox, popup, and i18n tests + saved SEC fixtures
tests/                Python WebExtension i18n, manifest, and built-bundle parity suite
scripts/              Build, dual-browser finalize, and self-contained ZIP/SHA256 packager
```

## License

MIT. See [LICENSE](./LICENSE).
