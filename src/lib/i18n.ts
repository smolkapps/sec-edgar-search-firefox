/**
 * WebExtension i18n runtime bridge + deterministic English fallback + DOM helpers.
 *
 * Uses `browser.i18n.getMessage` (Firefox / WebExtensions Promise API) or
 * `chrome.i18n.getMessage` (Chromium) whenever available, and falls back to the
 * bundled `_locales/en/messages.json` catalog in non-extension environments
 * (such as Vitest / jsdom unit tests).
 */

import enCatalog from "../../_locales/en/messages.json";

export type MessageKey = keyof typeof enCatalog;

interface PlaceholderSpec {
  content: string;
  example?: string;
}

interface CatalogEntry {
  message: string;
  description?: string;
  placeholders?: Record<string, PlaceholderSpec>;
}

interface WebExtI18n {
  getMessage(messageName: string, substitutions?: string | string[]): string;
  getUILanguage?(): string;
}

const FALLBACK_CATALOG = enCatalog as Record<string, CatalogEntry>;

const RTL_PRIMARY_SUBTAGS = new Set([
  "ar",
  "fa",
  "he",
  "iw",
  "ps",
  "sd",
  "ug",
  "ur",
  "yi",
]);

function resolveI18nApi(): WebExtI18n | undefined {
  const g = globalThis as {
    browser?: { i18n?: WebExtI18n };
    chrome?: { i18n?: WebExtI18n };
  };
  return g.browser?.i18n ?? g.chrome?.i18n;
}

/** Format a WebExtension catalog entry using single-pass placeholder & `$1`..`$9` substitution. */
export function formatCatalogMessage(
  entry: CatalogEntry,
  substitutions?: string | string[]
): string {
  const subs =
    substitutions == null
      ? []
      : Array.isArray(substitutions)
        ? substitutions
        : [substitutions];

  const placeholderLookup = new Map<string, string>();
  if (entry.placeholders) {
    for (const [name, spec] of Object.entries(entry.placeholders)) {
      const resolved = spec.content.replace(/\$\$|\$(\d+)/g, (m, idx?: string) => {
        if (m === "$$") return "$";
        const i = Number(idx) - 1;
        return i >= 0 && i < subs.length ? subs[i] : "";
      });
      placeholderLookup.set(name.toLowerCase(), resolved);
    }
  }

  return entry.message.replace(
    /\$\$|\$([A-Za-z0-9_@]+)\$|\$(\d+)/g,
    (match, named?: string, positional?: string) => {
      if (match === "$$") return "$";
      if (named !== undefined) {
        const key = named.toLowerCase();
        return placeholderLookup.has(key) ? placeholderLookup.get(key)! : match;
      }
      if (positional !== undefined) {
        const i = Number(positional) - 1;
        return i >= 0 && i < subs.length ? subs[i] : "";
      }
      return match;
    }
  );
}

/**
 * Look up a localized message via `browser.i18n.getMessage` /
 * `chrome.i18n.getMessage`, falling back to `_locales/en/messages.json`.
 */
export function t(
  key: MessageKey | (string & {}),
  substitutions?: string | string[]
): string {
  const api = resolveI18nApi();
  if (api && typeof api.getMessage === "function") {
    try {
      const msg =
        substitutions !== undefined
          ? api.getMessage(key, substitutions)
          : api.getMessage(key);
      if (typeof msg === "string" && msg.length > 0) {
        return msg;
      }
    } catch {
      /* fall back to bundled English catalog */
    }
  }

  const fallback = FALLBACK_CATALOG[key];
  if (fallback) {
    return formatCatalogMessage(fallback, substitutions);
  }
  return key;
}

/** Convert WebExtension underscore tags (`zh_CN`, `es_419`) to BCP-47 (`zh-CN`, `es-419`). */
export function toBcp47Locale(locale: string): string {
  const cleaned = (locale || "en").trim().replace(/_/g, "-");
  return cleaned || "en";
}

/** Return the active UI language in BCP-47 form (defaults to `"en"`). */
export function getUILanguage(): string {
  const api = resolveI18nApi();
  if (api && typeof api.getUILanguage === "function") {
    try {
      const lang = api.getUILanguage();
      if (lang && lang.trim()) return toBcp47Locale(lang);
    } catch {
      /* ignore */
    }
  }
  if (typeof navigator !== "undefined" && navigator.language) {
    return toBcp47Locale(navigator.language);
  }
  return "en";
}

/** True when a locale uses right-to-left script direction (`ar`, `he`, `fa`, `ur`, etc.). */
export function isRtlLocale(locale: string): boolean {
  const primary = toBcp47Locale(locale).toLowerCase().split("-")[0];
  return RTL_PRIMARY_SUBTAGS.has(primary);
}

/** Format an integer count for display using the active UI locale. */
export function formatCount(value: number, locale?: string): string {
  const tag = toBcp47Locale(locale ?? getUILanguage());
  try {
    return new Intl.NumberFormat(tag).format(value);
  } catch {
    return String(value);
  }
}

/**
 * Hydrate static or server-rendered DOM nodes carrying `data-i18n*` attributes:
 *   - `data-i18n="key"`             -> `element.textContent`
 *   - `data-i18n-placeholder="key"` -> `placeholder` attribute
 *   - `data-i18n-title="key"`       -> `title` attribute
 *   - `data-i18n-aria-label="key"`  -> `aria-label` attribute
 */
export function applyDataI18n(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (key) el.textContent = t(key);
  });

  root
    .querySelectorAll<HTMLElement>("[data-i18n-placeholder]")
    .forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (key) el.setAttribute("placeholder", t(key));
    });

  root.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    if (key) el.setAttribute("title", t(key));
  });

  root.querySelectorAll<HTMLElement>("[data-i18n-aria-label]").forEach((el) => {
    const key = el.getAttribute("data-i18n-aria-label");
    if (key) el.setAttribute("aria-label", t(key));
  });
}

/**
 * Synchronize `<html lang="..." dir="ltr|rtl">` with the active WebExtension UI
 * locale and apply `data-i18n*` translations across the document.
 */
export function initDocumentLocale(doc: Document = document): void {
  const lang = getUILanguage();
  if (doc.documentElement) {
    doc.documentElement.lang = lang;
    doc.documentElement.dir = isRtlLocale(lang) ? "rtl" : "ltr";
  }
  applyDataI18n(doc);
}
