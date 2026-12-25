# WORKLOG — SEC EDGAR Search (Firefox / WebExtension)

## Goal

Execute full global WebExtension localization (`_locales/<locale>/messages.json` + `store-listings/<locale>/`) and deterministic CI verification (`tests/test_extension_i18n.py`) for `sec-edgar-search-firefox`, adhering to the Modular Cross-Portfolio App & Store Localization Playbook (Adapter E: Browser Extensions) and the UI/copy restraint guidelines.

## Actions & Results

1. **Codebase & Layer-1 Semantics Audit**
   - Inspected `public/manifest.json`, `src/popup/{App.tsx,main.tsx,index.html,styles.css}`, `src/background/{index.ts,omnibox.ts}`, `src/lib/{edgar.ts,client.ts}`, `scripts/{build-background.mjs,finalize.mjs,zip.mjs}`, and existing Vitest unit tests (`70/70` baseline pass).
   - Identified that the original hardcoded `manifest.json` `description` was 144 characters (exceeding Chrome Web Store / AMO's 132-character limit) and that `.meta .idx` used physical `margin-left: auto` rather than logical RTL-safe CSS.
   - Separated localizable human UI copy (29 message keys) from immutable SEC EDGAR protocol tokens (`edgar` omnibox keyword, `form:`, `forms:`, `cik:`, `after:YYYY-MM-DD`, `before:YYYY-MM-DD`, `CIK`, `User-Agent`, `HTTP`, and filing form codes `10-K`, `10-Q`, `8-K`, `S-1`, `DEF 14A`, `13F-HR`, `4`, `3`, `SC 13D`, `SC 13G`, `424B`, `20-F`, `6-K`).

2. **WebExtension i18n Wiring (`manifest.json`, `src/lib/i18n.ts`, Popup, Omnibox, Build)**
   - Updated `public/manifest.json` to set `"default_locale": "en"`, `"name": "__MSG_appName__"`, `"description": "__MSG_appDesc__"`, and `"action.default_title": "__MSG_actionTitle__"`.
   - Added `src/lib/i18n.ts` bridging `browser.i18n.getMessage` / `chrome.i18n.getMessage` with single-pass `$PLACEHOLDER$` & `$1`..`$9` fallback resolution against `_locales/en/messages.json` (preserving literal `$` characters inside user queries such as `"$100M"`), `applyDataI18n` DOM hydration (`data-i18n`, `data-i18n-placeholder`, `data-i18n-title`, `data-i18n-aria-label`), `Intl.NumberFormat` locale tag normalization (`es_419` -> `es-419`), and `<html lang dir>` RTL detection (`ar`, `he`, `fa`, `ur`).
   - Wired `src/popup/index.html`, `src/popup/main.tsx`, `src/popup/App.tsx`, `src/background/omnibox.ts` (with `escapeXml` applied after message substitution so Firefox's XML omnibox parser stays safe across all localized punctuation), and `src/background/index.ts`.
   - Updated `src/popup/styles.css` to use logical `margin-inline-start: auto`, `dir="ltr"` isolation on form chips, dates, tickers, and email input, comfortable `1.4–1.45` vertical line height for tall scripts (`my`, `th`, Indic), and `flex-wrap: wrap` for `+35%` horizontal expansion (`de`, `ru`, `el`, `fi`, `ta`, `ml`).
   - Updated `scripts/finalize.mjs` to copy `_locales/` into `dist/_locales/` and assert `default_locale === "en"` and `dist/_locales/en/messages.json` presence during every build.

3. **50-Locale Catalog & Storefront Metadata Generation**
   - Generated `_locales/<locale>/messages.json` across 50 global WebExtension locales (all 45 required locales including Burmese `my`, plus `bg`, `et`, `fil`, `lt`, `lv`):
     `ar`, `bg`, `bn`, `ca`, `cs`, `da`, `de`, `el`, `en`, `en_GB`, `es`, `es_419`, `et`, `fi`, `fil`, `fr`, `gu`, `he`, `hi`, `hr`, `hu`, `id`, `it`, `ja`, `kn`, `ko`, `lt`, `lv`, `ml`, `mr`, `ms`, `my`, `nl`, `no`, `pl`, `pt_BR`, `pt_PT`, `ro`, `ru`, `sk`, `sl`, `sv`, `ta`, `te`, `th`, `tr`, `uk`, `vi`, `zh_CN`, `zh_TW`.
   - Generated matching localized store listings under `store-listings/<locale>/{name.txt,summary.txt,description.txt,metadata.json}` and `store-listings/policy_revision.json` (`policy_revision: "2026-12-25-public-edgar-v1"`), documenting Layer-1 filing language honesty (SEC EDGAR filings are indexed primarily in their original English text), local-only `User-Agent` email storage, and SEC non-affiliation.

4. **Verification Suite (`tests/test_extension_i18n.py` & `test/i18n.test.tsx`)**
   - Added `tests/test_extension_i18n.py` (`npm run test:i18n`) verifying strict duplicate-free JSON, `"default_locale": "en"`, 45+ locale coverage including `my`, 100% key and placeholder parity across all 50 locales (1,450 message entries), `len(appName) <= 45` & `len(appDesc) <= 132` in both Unicode code points and UTF-16 code units, technical operator preservation, ASCII numeral integrity, Unicode script purity, store-listing `policy_revision` parity, and `dist/` bundle parity.
   - Added `test/i18n.test.tsx` covering Firefox/Chromium `i18n` bridge priority, literal `$` safety in substitutions, `data-i18n*` DOM hydration, RTL document direction, XML escaping in omnibox descriptions, and full popup + omnibox rendering across the 5 structural canary catalogs (`en`, `de`, `ja`, `ar`, `my`).

## Decisions & Rationale

- **Single-pass template tokenization in `formatCatalogMessage`:** Prevents user queries containing `$100M` from being re-parsed as positional `$100` placeholders after named `$QUERY$` substitution.
- **Canonical `_locales/` at repository root copied by `scripts/finalize.mjs` into `dist/_locales/`:** Eliminates duplicate checked-in locale trees while ensuring both unpacked `dist/` and `web-ext-artifacts/*.zip` have `_locales/` at the WebExtension package root.
- **Layer-1 capability honesty in localized store descriptions:** Every non-English store listing explicitly notes that SEC EDGAR filings are indexed in their original submitted text (primarily English), preventing user confusion when searching localized UI against English regulatory filings.

## Current State & Verification

- `npm run typecheck` — PASS (0 TypeScript errors)
- `npm test` — PASS (6 test files, 79/79 Vitest tests)
- `npm run test:i18n` — PASS (7/7 Python `unittest` checks across 50 locales)
- `npm run build` — PASS (`dist/` verified with `manifest.json`, `_locales/`, `background/index.js`, `popup/`, `icons/`)
- `npm run zip` — PASS (`web-ext-artifacts/sec-edgar-search-firefox-1.0.0.zip`, 59 files)

## Next Steps

- Submit the packaged `web-ext-artifacts/sec-edgar-search-firefox-1.0.0.zip` and per-locale `store-listings/<locale>/` metadata to Firefox Add-ons (AMO) and, if targeting Chromium browsers, add a Chromium `background.service_worker` manifest variant using the same `_locales/` tree.
