import { describe, it, expect, afterEach } from "vitest";
import {
  escapeXml,
  describeCommand,
  buildDefaultSuggestion,
  buildSuggestions,
  resolveOpenUrl,
} from "../src/background/omnibox";
import { FTS_UI } from "../src/lib/edgar";
import { isChromiumRuntime } from "../src/lib/runtime";

describe("escapeXml", () => {
  it("escapes the five XML entities", () => {
    expect(escapeXml(`a & b < c > d " e ' f`)).toBe(
      "a &amp; b &lt; c &gt; d &quot; e &apos; f"
    );
  });
});

describe("describeCommand", () => {
  it("summarizes query, forms, ciks and dates", () => {
    const s = describeCommand({
      q: "buyback",
      forms: ["10-K"],
      ciks: ["0000320193"],
      startdt: "2023-01-01",
      enddt: "2024-01-01",
    });
    expect(s).toContain("buyback");
    expect(s).toContain("forms: 10-K");
    expect(s).toContain("CIK: 0000320193");
    expect(s).toContain("after 2023-01-01");
    expect(s).toContain("before 2024-01-01");
  });
  it("says (all filings) when there is no query text", () => {
    expect(describeCommand({ q: "", forms: ["8-K"] })).toContain("all filings");
  });
});

describe("buildDefaultSuggestion", () => {
  it("returns null for empty input", () => {
    expect(buildDefaultSuggestion("")).toBeNull();
    expect(buildDefaultSuggestion("   ")).toBeNull();
  });
  it("describes a real query", () => {
    const d = buildDefaultSuggestion("revenue recognition");
    expect(d).not.toBeNull();
    expect(d!.description).toContain("Search SEC EDGAR");
    expect(d!.description).toContain("revenue recognition");
  });
  it("returns plain text by default (Firefox) and XML-escaped text when escapeMarkup=true (Chromium)", () => {
    const plain = buildDefaultSuggestion('R&D "10-K" <test>');
    expect(plain!.description).toContain('R&D "10-K" <test>');
    expect(plain!.description).not.toContain("&amp;");
    expect(plain!.description).not.toContain("&quot;");

    const escaped = buildDefaultSuggestion('R&D "10-K" <test>', true);
    expect(escaped!.description).toContain("R&amp;D &quot;10-K&quot; &lt;test&gt;");
  });
  it("returns a suggestion for operator-only input including date bounds", () => {
    expect(buildDefaultSuggestion("form:10-K")).not.toBeNull();
    expect(buildDefaultSuggestion("after:2024-01-01")).not.toBeNull();
  });
});

describe("buildSuggestions", () => {
  it("offers form narrowings when no form chosen", () => {
    const s = buildSuggestions("merger");
    expect(s.length).toBe(4);
    expect(s.map((x) => x.content)).toContain("merger form:10-K");
    expect(s[0].description).toContain("merger");

    const plainAmp = buildSuggestions('M&A "deal"');
    expect(plainAmp[0].description).toContain('M&A "deal"');
    expect(plainAmp[0].description).not.toContain("&amp;");

    const escapedAmp = buildSuggestions('M&A "deal"', true);
    expect(escapedAmp[0].description).toContain("M&amp;A &quot;deal&quot;");
  });
  it("offers nothing once a form is present", () => {
    expect(buildSuggestions("merger form:10-K")).toEqual([]);
  });
  it("offers nothing for empty query", () => {
    expect(buildSuggestions("")).toEqual([]);
  });
});

describe("resolveOpenUrl", () => {
  it("opens the EDGAR landing page on empty input instead of throwing", () => {
    expect(resolveOpenUrl("")).toBe(FTS_UI);
    expect(resolveOpenUrl("   ")).toBe(FTS_UI);
  });
  it("opens the FTS SPA for a parsed query with %20 encoding", () => {
    const url = resolveOpenUrl('"climate change" form:10-K after:2024-01-01');
    expect(url.startsWith(FTS_UI + "#/")).toBe(true);
    const hash = url.split("#/")[1];
    expect(hash).not.toContain("+");
    const params = new URLSearchParams(hash);
    expect(params.get("q")).toBe('"climate change"');
    expect(params.get("category")).toBe("custom");
    expect(params.get("forms")).toBe("10-K");
    expect(params.get("dateRange")).toBe("custom");
    expect(params.get("startdt")).toBe("2024-01-01");
    expect(params.get("enddt")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("handles clicking the built-in DEF 14A suggestion cleanly", () => {
    const def14a = buildSuggestions("merger").find((s) =>
      s.content.includes("DEF 14A")
    );
    expect(def14a).toBeTruthy();
    const url = resolveOpenUrl(def14a!.content);
    const hash = url.split("#/")[1];
    expect(hash).toContain("q=merger");
    expect(hash).toContain("category=custom");
    expect(hash).toContain("forms=DEF%2014A");
    expect(hash).not.toContain("+");
  });
  it("opens a filtered EDGAR view for operator-only input without putting raw operators into q", () => {
    const url = resolveOpenUrl("cik:320193 form:10-K");
    const params = new URLSearchParams(url.split("#/")[1]);
    expect(params.get("q")).toBeNull();
    expect(params.get("category")).toBe("custom");
    expect(params.get("forms")).toBe("10-K");
    expect(params.get("ciks")).toBe("0000320193");
  });
  it("expands SC 13D aliases and normalizes reversed dates in resolved SPA URLs", () => {
    const url = resolveOpenUrl(
      "shares form:SC 13D after:2025-12-31 before:2025-01-01"
    );
    const params = new URLSearchParams(url.split("#/")[1]);
    expect(params.get("q")).toBe("shares");
    expect(params.get("forms")).toBe("SC 13D,SCHEDULE 13D");
    expect(params.get("startdt")).toBe("2025-01-01");
    expect(params.get("enddt")).toBe("2025-12-31");
  });
  it("falls back to searching raw text when only invalid operators were typed", () => {
    const url = resolveOpenUrl("after:nope");
    const params = new URLSearchParams(url.split("#/")[1]);
    expect(params.get("q")).toBe("after:nope");
  });
});

describe("isChromiumRuntime", () => {
  const g = globalThis as { browser?: unknown; chrome?: unknown };
  afterEach(() => {
    delete g.browser;
    delete g.chrome;
  });

  it("distinguishes moz-extension and chrome-extension even when both browser and chrome exist", () => {
    const ff = { runtime: { getURL: (p: string) => `moz-extension://uuid/${p}` } };
    g.browser = ff;
    g.chrome = ff;
    expect(isChromiumRuntime()).toBe(false);

    const cr = { runtime: { getURL: (p: string) => `chrome-extension://id/${p}` } };
    g.browser = cr;
    g.chrome = cr;
    expect(isChromiumRuntime()).toBe(true);
  });

  it("falls back cleanly when runtime.getURL is absent", () => {
    expect(isChromiumRuntime()).toBe(false);
    g.chrome = {};
    expect(isChromiumRuntime()).toBe(true);
  });
});
