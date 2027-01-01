import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { render, screen, cleanup } from "@testing-library/react";
import {
  applyDataI18n,
  formatCatalogMessage,
  formatCount,
  getUILanguage,
  initDocumentLocale,
  isRtlLocale,
  t,
  toBcp47Locale,
} from "../src/lib/i18n";
import {
  buildDefaultSuggestion,
  buildIdleSuggestion,
  buildSuggestions,
} from "../src/background/omnibox";
import App from "../src/popup/App";

const g = globalThis as {
  browser?: unknown;
  chrome?: unknown;
};

afterEach(() => {
  cleanup();
  delete g.browser;
  delete g.chrome;
  document.documentElement.lang = "en";
  document.documentElement.dir = "ltr";
});

describe("WebExtension i18n runtime bridge", () => {
  it("falls back to _locales/en/messages.json when browser/chrome i18n is absent", () => {
    expect(t("appName")).toBe("SEC EDGAR Search");
    expect(t("resultsMatchedOne", ["1"])).toBe("1 filing matched");
    expect(t("omniboxNarrowToForm", ["10-K", "buyback"])).toBe(
      "Narrow to 10-K — buyback"
    );
  });

  it("preserves literal dollar signs inside substitution payloads", () => {
    const out = formatCatalogMessage(
      {
        message: "Narrow to $FORM$ — $QUERY$",
        placeholders: {
          form: { content: "$1" },
          query: { content: "$2" },
        },
      },
      ["10-K", "$100M cash$&carry"]
    );
    expect(out).toBe("Narrow to 10-K — $100M cash$&carry");
  });

  it("prefers browser.i18n.getMessage when present (Firefox)", () => {
    const getMessage = vi.fn((key: string, subs?: string | string[]) => {
      if (key === "searchButton") return "検索";
      if (key === "omniboxNarrowToForm" && Array.isArray(subs)) {
        return `${subs[0]} に絞り込む — ${subs[1]}`;
      }
      return "";
    });
    g.browser = {
      i18n: {
        getMessage,
        getUILanguage: () => "ja",
      },
    };

    expect(t("searchButton")).toBe("検索");
    expect(getUILanguage()).toBe("ja");
    const suggestions = buildSuggestions("revenue");
    expect(suggestions[0]).toEqual({
      content: "revenue form:10-K",
      description: "10-K に絞り込む — revenue",
    });
  });

  it("falls back to chrome.i18n.getMessage when browser is undefined (Chromium)", () => {
    g.chrome = {
      i18n: {
        getMessage: (key: string) =>
          key === "appName" ? "SEC EDGAR-Suche" : "",
        getUILanguage: () => "de_DE",
      },
    };

    expect(t("appName")).toBe("SEC EDGAR-Suche");
    expect(getUILanguage()).toBe("de-DE");
  });

  it("detects RTL locales and normalizes underscore tags for Intl.NumberFormat", () => {
    expect(isRtlLocale("ar")).toBe(true);
    expect(isRtlLocale("he")).toBe(true);
    expect(isRtlLocale("iw")).toBe(true);
    expect(isRtlLocale("ur_PK")).toBe(true);
    expect(isRtlLocale("my")).toBe(false);
    expect(isRtlLocale("zh_TW")).toBe(false);
    expect(toBcp47Locale("es_419")).toBe("es-419");
    expect(formatCount(2525, "en_US")).toBe("2,525");
  });

  it("hydrates data-i18n* attributes and sets RTL direction on documentElement", () => {
    g.browser = {
      i18n: {
        getMessage: (key: string) => {
          const map: Record<string, string> = {
            appName: "بحث SEC EDGAR",
            queryPlaceholder: "مثال: \"climate change\" أو revenue recognition",
            queryAriaLabel: "البحث في إيداعات SEC EDGAR",
            actionTitle: "بحث SEC EDGAR",
          };
          return map[key] ?? "";
        },
        getUILanguage: () => "ar",
      },
    };

    const host = document.createElement("div");
    host.innerHTML = `
      <h1 data-i18n="appName">fallback</h1>
      <input
        data-i18n-placeholder="queryPlaceholder"
        data-i18n-aria-label="queryAriaLabel"
        data-i18n-title="actionTitle"
      />
    `;
    document.body.appendChild(host);

    initDocumentLocale(document);
    applyDataI18n(host);

    expect(document.documentElement.lang).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
    expect(host.querySelector("h1")?.textContent).toBe("بحث SEC EDGAR");
    const input = host.querySelector("input")!;
    expect(input.getAttribute("placeholder")).toContain("revenue recognition");
    expect(input.getAttribute("aria-label")).toBe("البحث في إيداعات SEC EDGAR");
    expect(input.getAttribute("title")).toBe("بحث SEC EDGAR");

    host.remove();
  });

  it("renders localized popup UI while keeping SEC form codes intact", () => {
    g.browser = {
      i18n: {
        getMessage: (key: string) => {
          const map: Record<string, string> = {
            appName: "SEC EDGAR ရှာဖွေရေး",
            searchButton: "ရှာဖွေပါ",
            fullSiteLink: "ဝဘ်ဆိုက်အပြည့်အစုံ",
          };
          return map[key] ?? "";
        },
        getUILanguage: () => "my",
      },
    };

    render(<App />);
    expect(screen.getByText("SEC EDGAR ရှာဖွေရေး")).toBeTruthy();
    expect(screen.getByRole("button", { name: "ရှာဖွေပါ" })).toBeTruthy();
    // Technical SEC filing form codes must remain untranslated
    for (const formCode of ["10-K", "10-Q", "8-K", "DEF 14A", "13F-HR", "4"]) {
      expect(screen.getByRole("button", { name: formCode })).toBeTruthy();
    }
    expect(document.documentElement.lang).toBe("my");
    expect(document.documentElement.dir).toBe("ltr");
  });

  it("keeps plain text by default (Firefox) and escapes XML entities on Chromium", () => {
    g.browser = {
      i18n: {
        getMessage: (key: string, subs?: string | string[]) => {
          if (key === "omniboxIdleHint") return 'Search R&D <10-K> "filings"';
          if (key === "omniboxDefaultSuggestion" && Array.isArray(subs)) {
            return `SEC & EDGAR — ${subs[0]}`;
          }
          return "";
        },
      },
    };
    expect(buildIdleSuggestion().description).toBe(
      'Search R&D <10-K> "filings"'
    );
    expect(buildIdleSuggestion(true).description).toBe(
      "Search R&amp;D &lt;10-K&gt; &quot;filings&quot;"
    );
    expect(buildDefaultSuggestion("M&A")?.description).toContain(
      "SEC & EDGAR"
    );
    expect(buildDefaultSuggestion("M&A")?.description).not.toContain("&amp;");
    expect(buildDefaultSuggestion("M&A", true)?.description).toContain(
      "SEC &amp; EDGAR"
    );
    expect(buildDefaultSuggestion("M&A", true)?.description).toContain("M&amp;A");
  });

  it("renders popup and omnibox cleanly across structural canary catalogs (en, de, ja, zh_TW, ar, he, fa, ur, my, nb, nn)", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const canaries = [
      { locale: "en", expectedDir: "ltr" },
      { locale: "de", expectedDir: "ltr" },
      { locale: "ja", expectedDir: "ltr" },
      { locale: "zh_TW", expectedDir: "ltr" },
      { locale: "ar", expectedDir: "rtl" },
      { locale: "he", expectedDir: "rtl" },
      { locale: "fa", expectedDir: "rtl" },
      { locale: "ur", expectedDir: "rtl" },
      { locale: "my", expectedDir: "ltr" },
      { locale: "nb", expectedDir: "ltr" },
      { locale: "nn", expectedDir: "ltr" },
    ];

    for (const { locale, expectedDir } of canaries) {
      cleanup();
      const catalogPath = resolve(here, "..", "_locales", locale, "messages.json");
      const catalog = JSON.parse(readFileSync(catalogPath, "utf8")) as Record<
        string,
        { message: string; placeholders?: Record<string, { content: string }> }
      >;

      g.browser = {
        i18n: {
          getMessage: (key: string, subs?: string | string[]) => {
            const entry = catalog[key];
            return entry ? formatCatalogMessage(entry, subs) : "";
          },
          getUILanguage: () => locale,
        },
      };

      render(<App />);
      expect(document.documentElement.dir).toBe(expectedDir);
      expect(screen.getByText(catalog.appName.message)).toBeTruthy();
      expect(
        screen.getByRole("button", { name: catalog.searchButton.message })
      ).toBeTruthy();
      expect(screen.getByRole("button", { name: "10-K" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "13F-HR" })).toBeTruthy();

      const suggestions = buildSuggestions("revenue recognition");
      expect(suggestions).toHaveLength(4);
      expect(suggestions[0].content).toBe("revenue recognition form:10-K");
      expect(suggestions[0].description).toContain("10-K");
      expect(buildIdleSuggestion().description).toContain("form:10-K");
    }
  });
});
