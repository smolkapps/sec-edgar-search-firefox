# WORKLOG — SEC EDGAR Search (WebExtension)

## Goal

Maintain and release `sec-edgar-search-firefox` (Firefox MV3 and Chromium MV3) with accurate SEC EDGAR full-text query behavior, minimal permissions, 50-locale UI support, and deterministic build/test verification.

## Actions & Results

### v1.0.0 — Global WebExtension Localization & Verification
- Wired `_locales/<locale>/messages.json` across 50 WebExtension locales (46 languages, including `my` and RTL locales `ar`/`he`) with `src/lib/i18n.ts`, `data-i18n*` hydration, `Intl.NumberFormat` locale normalization, and logical RTL-safe CSS.
- Generated localized Firefox Add-ons (AMO) listing drafts under `store-listings/<locale>/` with `policy_revision.json` parity.
- Added `tests/test_extension_i18n.py` and `test/i18n.test.tsx` covering duplicate-free JSON, 100% key/placeholder parity across all 50 locales, character budgets (`<= 45` name / `<= 132` summary), technical operator preservation, ASCII digits, script purity, and built-bundle parity.

### v1.1.0 — SEC API/URL Fixes, Dual-Browser Packaging, Permissions & UI Polish
- **SEC fair-access User-Agent & retry (`src/lib/client.ts`):** Replaced the default GitHub-URL `User-Agent` (which `efts.sec.gov` rejected with HTTP 403) with `SEC-EDGAR-Search/1.1 hello@smolkapps.com`, restricted custom contact emails to printable ASCII so `Headers` cannot throw `TypeError`, and added one abort-aware retry (`650ms` backoff) for transient 5xx responses.
- **SEC query, form-alias, XSL, and date fixes (`src/lib/edgar.ts`):**
  - Switched hash-routed SPA URLs (`buildSearchPageUrl`) to `%20` percent-encoding with `category=custom` for form filters.
  - Auto-paired one-sided `startdt`/`enddt` bounds (`2001-01-01` or today) and normalized reversed ranges so SEC applies `dateRange=custom`.
  - Expanded `SC 13D`, `SC 13G`, `SC 13D/A`, and `SC 13G/A` to include SEC's post-December-2024 `SCHEDULE 13D`/`SCHEDULE 13G` XML form names.
  - Added multi-word SEC form parsing (`DEF 14A`, `SC 13D`, `SCHEDULE 13D`, `NT 10-K`), comma-space lists (`forms:10-K, 8-K`), and quoted form lists (`form:"DEF 14A",10-K`).
  - Inserted `_source.xsl` into Form 4 / 13F-HR document URLs so links open SEC's rendered HTML view instead of raw XML.
  - Preserved `hits.total.relation` (`"eq" | "gte"`) so capped results display `10,000+` and extracted multi-ticker parentheticals (`MOG-A, MOG-B`).
  - Replaced the non-existent `424B` quick chip with `424B5`.
- **Omnibox, popup & permissions (`src/background/`, `src/popup/`, `public/manifest.json`):**
  - Kept omnibox descriptions as plain text on Firefox (avoiding literal `&quot;`/`&amp;`) while XML-escaping on Chromium.
  - Dropped unused `tabs` permission and unused `https://www.sec.gov/*` host permission (only `https://efts.sec.gov/*` remains).
  - Updated Firefox `strict_min_version` to `140.0` with `data_collection_permissions: { required: ["searchTerms"], optional: ["personallyIdentifyingInfo"] }` and requested optional email consent non-blockingly on submit (running immediately with `DEFAULT_UA` and recording the prompt so declined users are not re-prompted).
  - Hid the contact-email setting on Chromium where custom `User-Agent` headers are dropped in `fetch()` (Chromium issue 571722).
  - Regenerated crisp `16`/`32`/`48`/`96`/`128` PNG icons from `public/icons/icon.svg`, added light mode (`prefers-color-scheme: light`), removed horizontal overflow, cleared stale hits on search errors, guarded empty document/index URLs, and removed decorative warning emoji.
- **Dual-browser packaging (`scripts/`):** Updated `scripts/build-background.mjs` (`firefox140`, `chrome115`), `scripts/finalize.mjs` (`dist/` Firefox MV3 + `dist-chromium/` Chromium MV3), and `scripts/zip.mjs` (version verification + `web-ext-artifacts/SHA256SUMS.txt`).
- **Runtime detection (`src/lib/runtime.ts`):** Separated Firefox (`moz-extension:`) and Chromium (`chrome-extension:`) via `runtime.getURL("")` / `location.protocol` because modern Chromium builds expose `globalThis.browser` alongside `chrome`.

## Verification (v1.1.0)

- `npm run typecheck` — PASS (0 errors)
- `npm test` — PASS (6 test files, 109/109 Vitest tests)
- `npm run build` — PASS (`dist/` Firefox MV3 and `dist-chromium/` Chromium MV3 verified)
- `npm run test:i18n` — PASS (7/7 Python checks across 50 locales, manifests, and built bundles)
- `npm run zip` — PASS (`sec-edgar-search-firefox-1.1.0.zip`, `sec-edgar-search-chromium-1.1.0.zip`, `SHA256SUMS.txt` verified)
- `web-ext@9.1.0 lint --source-dir=dist` — PASS (0 errors, 0 notices; 2 standard React DOM `innerHTML` warnings)
- Live browser checks — Chromium 159 MV3 live popup searches (`10-K`, `DEF 14A`, `SC 13D` -> `SCHEDULE 13D/A`, Form `4` XSL HTML HTTP 200, hidden Chromium contact-email disclosure, dark/light screenshots, 320px RTL zero overflow) and Gecko 156 live temporary add-on install, toolbar popup render, non-blocking search during consent prompt, and native Allow/Deny consent flows passed.

## Next Steps

- Complete independent pre-release review and publish `v1.1.0` on GitHub Releases.
- Refresh all 50 `store-listings/` drafts atomically before any future Firefox Add-ons (AMO) or Chrome Web Store submission.
