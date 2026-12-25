# SEC EDGAR Search (Firefox extension)

Search the U.S. SEC's [EDGAR](https://www.sec.gov/edgar/search/) full-text
filing database straight from the address bar or a popup. Built on EDGAR's
**public** search endpoints — no API key, no account.

> Not affiliated with or endorsed by the U.S. Securities and Exchange
> Commission. EDGAR data is in the public domain.

## Features

- **Address-bar keyword search.** Type `edgar` then a space in the Firefox URL
  bar, then your query — e.g. `edgar "revenue recognition" form:10-K` — and hit
  Enter to open the EDGAR full-text results page. Live suggestions show how your
  query is parsed and offer one-click form narrowings.
- **Popup search UI.** Click the toolbar button for a richer form: free-text
  query, quick form-type chips (10-K, 10-Q, 8-K, DEF 14A, 13F-HR, …), and a
  date range. Results render inline with a direct link to each filing document
  and its filing index.
- **Inline query operators** (usable in the omnibox and parsed identically):
  - `form:10-K` / `forms:10-K,8-K` — restrict to one or more form types
  - `cik:0000320193` — restrict to a CIK (zero-padding optional)
  - `after:YYYY-MM-DD` / `before:YYYY-MM-DD` — date bounds
  - `"quoted phrase"` — exact-phrase search (passed through to EDGAR verbatim)
- **Respects SEC fair access.** Sends a descriptive `User-Agent`; you can add
  your contact email in the popup (stored only in your browser), as the SEC
  requests for automated traffic.

## Endpoints used

All public, documented EDGAR endpoints:

| Purpose | URL |
| --- | --- |
| Full-text search (JSON) | `https://efts.sec.gov/LATEST/search-index` |
| Full-text search (web UI) | `https://www.sec.gov/edgar/search/#/q=…` |
| Ticker → CIK table | `https://www.sec.gov/files/company_tickers.json` |
| Filing documents | `https://www.sec.gov/Archives/edgar/data/…` |

## Project layout

```
_locales/             WebExtension i18n message catalogs across 50 locales (incl. my)
src/
  lib/edgar.ts        Pure query logic: URL builders, command parser,
                      response parser, ticker resolver (no I/O — fully tested)
  lib/client.ts       Thin fetch wrapper (injectable fetch; sets User-Agent)
  lib/i18n.ts         WebExtension i18n bridge (browser/chrome.i18n + data-i18n + RTL)
  background/omnibox.ts  Pure omnibox suggestion/route logic
  background/index.ts    Wires omnibox logic to browser.omnibox (the entry point)
  popup/              React popup (App.tsx, main.tsx, index.html, styles.css)
public/
  manifest.json       Manifest V3 (Firefox / gecko, default_locale: "en")
  icons/              Toolbar + store icons
store-listings/       Localized AMO & Chrome Web Store descriptions (50 locales)
test/                 Vitest unit tests + saved EDGAR fixtures
tests/                Python WebExtension i18n & store-metadata verification suite
scripts/              Build (esbuild background + vite popup), finalize, zip
```

## Build

Requires Node 18+ (developed on Node 24).

```bash
npm install
npm test          # vitest unit tests
npm run test:i18n # python3 WebExtension i18n & character-limit verification
npm run build     # -> dist/  (loadable unpacked extension)
npm run zip       # -> web-ext-artifacts/sec-edgar-search-firefox-<version>.zip
```

`npm run build` does three things:

1. `scripts/build-background.mjs` bundles `src/background/index.ts` into a single
   IIFE at `dist/background/index.js` (esbuild, target firefox115).
2. `vite build` compiles the React popup into `dist/popup/`.
3. `scripts/finalize.mjs` copies the manifest + icons into `dist/` and verifies
   the layout (fails the build if any referenced file is missing).

## Load it in Firefox

1. `npm run build`
2. Open `about:debugging#/runtime/this-firefox`
3. **Load Temporary Add-on…** → pick `dist/manifest.json`
4. Type `edgar ` in the address bar, or click the toolbar icon.

For a permanent install, run `npm run zip` and submit the zip to
[addons.mozilla.org](https://addons.mozilla.org) (AMO), or self-sign with
`web-ext sign`.

## Testing notes

- The query/parse/format logic in `src/lib/edgar.ts` is **pure** and exhaustively
  unit-tested, including error paths.
- Response parsing is tested against **saved fixtures** (`test/fixtures/`) that
  were captured live from the real SEC endpoints and trimmed — tests never hit
  the live site.
- The network client is tested with an injected mock `fetch` (success + HTTP
  error paths).
- The popup is rendered in jsdom with the client mocked.

### Live-data dependency

The saved fixtures are snapshots. If EDGAR changes its JSON shape (field names
in `efts.sec.gov` hits, or the `company_tickers.json` schema), the parsers and
their fixtures must be refreshed. Re-capture with a declared User-Agent:

```bash
curl -H "User-Agent: you you@example.com" \
  "https://efts.sec.gov/LATEST/search-index?q=%22climate+change%22&forms=10-K"
```

## License

MIT — see [LICENSE](./LICENSE).
