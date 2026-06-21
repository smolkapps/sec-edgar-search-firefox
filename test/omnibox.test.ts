import { describe, it, expect } from "vitest";
import {
  escapeXml,
  describeCommand,
  buildDefaultSuggestion,
  buildSuggestions,
  resolveOpenUrl,
} from "../src/background/omnibox";
import { FTS_UI } from "../src/lib/edgar";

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
  it("returns a suggestion for operator-only input", () => {
    expect(buildDefaultSuggestion("form:10-K")).not.toBeNull();
  });
});

describe("buildSuggestions", () => {
  it("offers form narrowings when no form chosen", () => {
    const s = buildSuggestions("merger");
    expect(s.length).toBe(4);
    expect(s.map((x) => x.content)).toContain("merger form:10-K");
    // descriptions are XML-escaped and mention the query
    expect(s[0].description).toContain("merger");
  });
  it("offers nothing once a form is present", () => {
    expect(buildSuggestions("merger form:10-K")).toEqual([]);
  });
  it("offers nothing for empty query", () => {
    expect(buildSuggestions("")).toEqual([]);
  });
});

describe("resolveOpenUrl", () => {
  it("opens the FTS SPA for a parsed query", () => {
    const url = resolveOpenUrl('"climate change" form:10-K after:2024-01-01');
    expect(url.startsWith(FTS_UI + "#/")).toBe(true);
    const params = new URLSearchParams(url.split("#/")[1]);
    expect(params.get("q")).toBe('"climate change"');
    expect(params.get("forms")).toBe("10-K");
    expect(params.get("startdt")).toBe("2024-01-01");
  });
  it("falls back to the raw text when only operators were given but query empty", () => {
    // operator-only -> q empty -> fall back to whole input as q
    const url = resolveOpenUrl("form:10-K");
    const params = new URLSearchParams(url.split("#/")[1]);
    // q falls back to the trimmed original input
    expect(params.get("q")).toBe("form:10-K");
  });
});
