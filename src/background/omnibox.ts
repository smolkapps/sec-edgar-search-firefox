/**
 * Pure omnibox-suggestion logic, separated from the browser APIs so it can be
 * unit-tested without a WebExtension environment.
 *
 * The background script registers the keyword "edgar" (set in manifest.json).
 * When the user types `edgar <text>` in the address bar and presses Enter, we
 * open the EDGAR full-text search results page for that query. As they type we
 * offer inline suggestions describing what will happen and surface any parsed
 * operators (form:, cik:, before:, after:).
 */

import {
  parseCommand,
  buildSearchPageUrl,
  ParsedCommand,
  COMMON_FORMS,
  FTS_UI,
} from "../lib/edgar";
import { t } from "../lib/i18n";

export interface OmniboxSuggestion {
  content: string; // what gets committed if chosen
  description: string; // shown in the dropdown
}

/**
 * Escape XML entities for Chromium's omnibox description markup.
 * Firefox treats omnibox descriptions as plain text and displays entities
 * literally, so callers only enable escaping on Chromium.
 */
export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatDescription(text: string, escapeMarkup: boolean): string {
  return escapeMarkup ? escapeXml(text) : text;
}

/** Build the idle default suggestion description shown right after typing `edgar `. */
export function buildIdleSuggestion(escapeMarkup = false): {
  description: string;
} {
  return {
    description: formatDescription(t("omniboxIdleHint"), escapeMarkup),
  };
}

/** Human-readable summary of the parsed command, for the suggestion text. */
export function describeCommand(parsed: ParsedCommand): string {
  const bits: string[] = [];
  if (parsed.q) bits.push(`“${parsed.q}”`);
  else bits.push(t("omniboxAllFilings"));
  if (parsed.forms?.length) {
    bits.push(t("omniboxFormsFilter", [parsed.forms.join(", ")]));
  }
  if (parsed.ciks?.length) {
    bits.push(t("omniboxCikFilter", [parsed.ciks.join(", ")]));
  }
  if (parsed.startdt) {
    bits.push(t("omniboxAfterDate", [parsed.startdt]));
  }
  if (parsed.enddt) {
    bits.push(t("omniboxBeforeDate", [parsed.enddt]));
  }
  return bits.join("  •  ");
}

/**
 * Build the default suggestion (the highlighted first row) for the current
 * input text. Returns null if there's nothing to search yet.
 */
export function buildDefaultSuggestion(
  input: string,
  escapeMarkup = false
): {
  description: string;
} | null {
  const parsed = parseCommand(input);
  if (
    !parsed.q &&
    !parsed.forms &&
    !parsed.ciks &&
    !parsed.startdt &&
    !parsed.enddt
  ) {
    return null;
  }
  const summary = describeCommand(parsed);
  return {
    description: formatDescription(
      t("omniboxDefaultSuggestion", [summary]),
      escapeMarkup
    ),
  };
}

/**
 * Build the list of inline suggestions shown beneath the default row.
 * We offer quick form-type narrowings if the user hasn't picked a form yet.
 */
export function buildSuggestions(
  input: string,
  escapeMarkup = false
): OmniboxSuggestion[] {
  const parsed = parseCommand(input);
  if (!parsed.q) return [];
  const out: OmniboxSuggestion[] = [];
  if (!parsed.forms?.length) {
    for (const form of ["10-K", "10-Q", "8-K", "DEF 14A"]) {
      out.push({
        content: `${input.trim()} form:${form}`,
        description: formatDescription(
          t("omniboxNarrowToForm", [form, parsed.q]),
          escapeMarkup
        ),
      });
    }
  }
  return out;
}

/**
 * Resolve the URL to open for a committed omnibox input.
 * - Empty input opens the EDGAR full-text search landing page.
 * - Operator-only input (e.g. `form:10-K cik:320193`) opens the filtered view
 *   without putting raw operator text into `q`.
 * - Unrecognized-only input (e.g. `after:nope`) falls back to searching the
 *   trimmed input verbatim.
 */
export function resolveOpenUrl(input: string): string {
  const trimmed = (input ?? "").trim();
  if (!trimmed) return FTS_UI;
  const parsed = parseCommand(trimmed);
  const hasFilters = Boolean(
    parsed.forms?.length ||
      parsed.ciks?.length ||
      parsed.startdt ||
      parsed.enddt
  );
  if (!parsed.q && !hasFilters) {
    return buildSearchPageUrl({ q: trimmed });
  }
  return buildSearchPageUrl({
    q: parsed.q,
    forms: parsed.forms,
    ciks: parsed.ciks,
    startdt: parsed.startdt,
    enddt: parsed.enddt,
  });
}

export { COMMON_FORMS };
