import { describe, it, expect } from "vitest";
import {
  COMMON_FORMS,
  normalizeForms,
  normalizeCik,
  isRealIsoDate,
  buildSearchApiUrl,
  buildSearchPageUrl,
  parseCommand,
  extractTicker,
  cikToArchivesPath,
  buildDocumentUrl,
  buildFilingIndexUrl,
  FTS_API,
  FTS_UI,
  EDGAR_MIN_DATE,
} from "../src/lib/edgar";

describe("COMMON_FORMS", () => {
  it("uses real SEC form 424B5 instead of non-existent 424B", () => {
    expect(COMMON_FORMS).toContain("424B5");
    expect(COMMON_FORMS as readonly string[]).not.toContain("424B");
  });
});

describe("normalizeForms", () => {
  it("returns undefined for nullish", () => {
    expect(normalizeForms(undefined)).toBeUndefined();
    expect(normalizeForms("")).toBeUndefined();
    expect(normalizeForms([])).toBeUndefined();
  });
  it("uppercases, trims, dedupes", () => {
    expect(normalizeForms("10-k, 8-K , 10-k")).toEqual(["10-K", "8-K"]);
    expect(normalizeForms(["10-q", " def 14a "])).toEqual(["10-Q", "DEF 14A"]);
  });
});

describe("normalizeCik", () => {
  it("pads to 10 digits", () => {
    expect(normalizeCik("320193")).toBe("0000320193");
    expect(normalizeCik("0000320193")).toBe("0000320193");
  });
  it("strips a CIK prefix", () => {
    expect(normalizeCik("CIK 320193")).toBe("0000320193");
    expect(normalizeCik("cik:320193")).toBe("0000320193");
  });
  it("rejects non-numeric or too-long input", () => {
    expect(normalizeCik("AAPL")).toBeNull();
    expect(normalizeCik("12345678901")).toBeNull();
    expect(normalizeCik("")).toBeNull();
  });
});

describe("isRealIsoDate", () => {
  it("accepts valid calendar dates", () => {
    expect(isRealIsoDate("2024-02-29")).toBe(true); // leap year
    expect(isRealIsoDate("2023-12-31")).toBe(true);
  });
  it("rejects malformed or impossible dates", () => {
    expect(isRealIsoDate("2024-13-01")).toBe(false);
    expect(isRealIsoDate("2023-02-29")).toBe(false); // not a leap year
    expect(isRealIsoDate("2024-1-1")).toBe(false);
    expect(isRealIsoDate("not-a-date")).toBe(false);
  });
});

describe("buildSearchApiUrl", () => {
  it("throws on empty query", () => {
    expect(() => buildSearchApiUrl({ q: "  " })).toThrow(/empty/);
  });
  it("builds a minimal URL", () => {
    const url = buildSearchApiUrl({ q: "apple" });
    expect(url.startsWith(FTS_API + "?")).toBe(true);
    expect(url).toContain("q=apple");
  });
  it("encodes a quoted phrase and forms", () => {
    const url = buildSearchApiUrl({ q: '"climate change"', forms: ["10-K"] });
    const u = new URL(url);
    expect(u.searchParams.get("q")).toBe('"climate change"');
    expect(u.searchParams.get("forms")).toBe("10-K");
  });
  it("expands SC 13D and SC 13G aliases to include post-2024 SCHEDULE 13D/13G forms", () => {
    const u13d = new URL(buildSearchApiUrl({ q: "shares", forms: ["SC 13D"] }));
    expect(u13d.searchParams.get("forms")).toBe("SC 13D,SCHEDULE 13D");
    const u13g = new URL(buildSearchApiUrl({ q: "shares", forms: ["SC 13G", "SC 13D/A"] }));
    expect(u13g.searchParams.get("forms")).toBe("SC 13G,SCHEDULE 13G,SC 13D/A,SCHEDULE 13D/A");
  });
  it("normalizes reversed date ranges so startdt <= enddt", () => {
    const u = new URL(
      buildSearchApiUrl({ q: "x", startdt: "2024-12-31", enddt: "2024-01-01" })
    );
    expect(u.searchParams.get("dateRange")).toBe("custom");
    expect(u.searchParams.get("startdt")).toBe("2024-01-01");
    expect(u.searchParams.get("enddt")).toBe("2024-12-31");
  });
  it("adds dateRange=custom when dates are present", () => {
    const url = buildSearchApiUrl({
      q: "x",
      startdt: "2024-01-01",
      enddt: "2024-03-31",
    });
    const u = new URL(url);
    expect(u.searchParams.get("startdt")).toBe("2024-01-01");
    expect(u.searchParams.get("enddt")).toBe("2024-03-31");
    expect(u.searchParams.get("dateRange")).toBe("custom");
  });
  it("pairs one-sided startdt or enddt with a default bound so SEC applies dateRange=custom", () => {
    const startOnly = new URL(buildSearchApiUrl({ q: "x", startdt: "2024-01-01" }));
    expect(startOnly.searchParams.get("dateRange")).toBe("custom");
    expect(startOnly.searchParams.get("startdt")).toBe("2024-01-01");
    expect(startOnly.searchParams.get("enddt")).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const endOnly = new URL(buildSearchApiUrl({ q: "x", enddt: "2020-12-31" }));
    expect(endOnly.searchParams.get("dateRange")).toBe("custom");
    expect(endOnly.searchParams.get("startdt")).toBe(EDGAR_MIN_DATE);
    expect(endOnly.searchParams.get("enddt")).toBe("2020-12-31");
  });
  it("ignores malformed or impossible calendar dates", () => {
    const url = buildSearchApiUrl({ q: "x", startdt: "garbage", enddt: "2023-02-29" });
    const u = new URL(url);
    expect(u.searchParams.has("startdt")).toBe(false);
    expect(u.searchParams.has("enddt")).toBe(false);
    expect(u.searchParams.has("dateRange")).toBe(false);
  });
  it("normalizes ciks", () => {
    const url = buildSearchApiUrl({ q: "x", ciks: ["320193", "cik 789019"] });
    expect(new URL(url).searchParams.get("ciks")).toBe(
      "0000320193,0000789019"
    );
  });
  it("adds pagination offset when positive", () => {
    expect(new URL(buildSearchApiUrl({ q: "x", from: 10 })).searchParams.get("from")).toBe("10");
    expect(new URL(buildSearchApiUrl({ q: "x", from: 0 })).searchParams.has("from")).toBe(false);
  });
});

describe("buildSearchPageUrl", () => {
  it("builds the hash-routed FTS SPA URL using %20 encoding (not +)", () => {
    const url = buildSearchPageUrl({
      q: '"net loss"',
      forms: ["DEF 14A"],
      startdt: "2024-01-01",
    });
    expect(url.startsWith(FTS_UI + "#/")).toBe(true);
    const hash = url.split("#/")[1];
    expect(hash).not.toContain("+");
    expect(hash).toContain("q=%22net%20loss%22");
    expect(hash).toContain("category=custom");
    expect(hash).toContain("forms=DEF%2014A");
    expect(hash).toContain("dateRange=custom");
    expect(hash).toContain("startdt=2024-01-01");
    const params = new URLSearchParams(hash);
    expect(params.get("q")).toBe('"net loss"');
    expect(params.get("forms")).toBe("DEF 14A");
    expect(params.get("enddt")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("supports filter-only searches without q", () => {
    const url = buildSearchPageUrl({
      q: "",
      forms: ["10-K"],
      ciks: ["320193"],
    });
    const hash = url.split("#/")[1];
    const params = new URLSearchParams(hash);
    expect(params.get("q")).toBeNull();
    expect(params.get("category")).toBe("custom");
    expect(params.get("forms")).toBe("10-K");
    expect(params.get("ciks")).toBe("0000320193");
  });
  it("expands SC 13D / SC 13G aliases in the SPA hash URL", () => {
    const url = buildSearchPageUrl({ q: "shares", forms: ["SC 13D"] });
    const params = new URLSearchParams(url.split("#/")[1]);
    expect(params.get("category")).toBe("custom");
    expect(params.get("forms")).toBe("SC 13D,SCHEDULE 13D");
  });
  it("throws when both query and structured filters are empty", () => {
    expect(() => buildSearchPageUrl({ q: "" })).toThrow(/empty/);
    expect(() => buildSearchPageUrl({ q: "   ", startdt: "2023-02-29" })).toThrow(/empty/);
  });
});

describe("parseCommand", () => {
  it("treats a bare phrase as the query", () => {
    expect(parseCommand("revenue recognition")).toEqual({
      q: "revenue recognition",
    });
  });
  it("preserves quoted phrases", () => {
    const p = parseCommand('"climate change" risk');
    expect(p.q).toBe('"climate change" risk');
  });
  it("extracts form: operators", () => {
    const p = parseCommand("buyback form:10-K form:8-K");
    expect(p.q).toBe("buyback");
    expect(p.forms).toEqual(["10-K", "8-K"]);
  });
  it("extracts forms: csv operator including multi-word SEC forms", () => {
    const p = parseCommand("dividend forms:10-K,DEF 14A");
    expect(p.q).toBe("dividend");
    expect(p.forms).toEqual(["10-K", "DEF 14A"]);
  });
  it("extracts unquoted multi-word SEC form codes without leaking suffix into q", () => {
    expect(parseCommand("merger form:DEF 14A")).toEqual({
      q: "merger",
      forms: ["DEF 14A"],
    });
    expect(parseCommand("activist form:SC 13D/A form:SC 13G")).toEqual({
      q: "activist",
      forms: ["SC 13D/A", "SC 13G"],
    });
    expect(parseCommand("activist form:SCHEDULE 13D form:NT 10-K")).toEqual({
      q: "activist",
      forms: ["SCHEDULE 13D", "NT 10-K"],
    });
    expect(parseCommand("forms:DEF 14A,SC 13D")).toEqual({
      q: "",
      forms: ["DEF 14A", "SC 13D"],
    });
    expect(parseCommand("buyback forms:10-K, 8-K")).toEqual({
      q: "buyback",
      forms: ["10-K", "8-K"],
    });
    expect(parseCommand("buyback forms:10-K, DEF 14A")).toEqual({
      q: "buyback",
      forms: ["10-K", "DEF 14A"],
    });
  });
  it("extracts quoted form operator values including multi-form and mixed comma lists", () => {
    expect(parseCommand('merger form:"DEF 14A"')).toEqual({
      q: "merger",
      forms: ["DEF 14A"],
    });
    expect(parseCommand('merger form:"DEF 14A",10-K')).toEqual({
      q: "merger",
      forms: ["DEF 14A", "10-K"],
    });
    expect(parseCommand('merger form:"DEF 14A", 10-K')).toEqual({
      q: "merger",
      forms: ["DEF 14A", "10-K"],
    });
    expect(parseCommand('merger form:"DEF 14A","SC 13D"')).toEqual({
      q: "merger",
      forms: ["DEF 14A", "SC 13D"],
    });
    expect(parseCommand('merger form:"DEF 14A", "SC 13D"')).toEqual({
      q: "merger",
      forms: ["DEF 14A", "SC 13D"],
    });
    expect(parseCommand('merger form:"DEF 14A",SC 13D')).toEqual({
      q: "merger",
      forms: ["DEF 14A", "SC 13D"],
    });
    expect(parseCommand('merger form:10-K,"DEF 14A"')).toEqual({
      q: "merger",
      forms: ["10-K", "DEF 14A"],
    });
    expect(parseCommand('dividend forms:"10-K, DEF 14A"')).toEqual({
      q: "dividend",
      forms: ["10-K", "DEF 14A"],
    });
  });
  it("does not swallow ordinary search words after a trailing comma on form:", () => {
    expect(parseCommand("form:10-K, revenue recognition")).toEqual({
      q: "revenue recognition",
      forms: ["10-K"],
    });
    expect(parseCommand('form:10-K, "revenue recognition"')).toEqual({
      q: '"revenue recognition"',
      forms: ["10-K"],
    });
  });
  it("does not swallow unrelated search words after a prefix token", () => {
    expect(parseCommand("form:DEF merger")).toEqual({
      q: "merger",
      forms: ["DEF"],
    });
  });
  it("extracts cik: (single and comma-separated) and dates", () => {
    const p = parseCommand("goodwill cik:320193 after:2023-01-01 before:2024-01-01");
    expect(p.q).toBe("goodwill");
    expect(p.ciks).toEqual(["0000320193"]);
    expect(p.startdt).toBe("2023-01-01");
    expect(p.enddt).toBe("2024-01-01");

    expect(parseCommand("buyback cik:320193,789019")).toEqual({
      q: "buyback",
      ciks: ["0000320193", "0000789019"],
    });
    expect(parseCommand("buyback cik:320193, 789019")).toEqual({
      q: "buyback",
      ciks: ["0000320193", "0000789019"],
    });
  });
  it("ignores malformed operator dates but keeps the query", () => {
    const p = parseCommand("merger after:nope");
    expect(p.q).toBe("merger");
    expect(p.startdt).toBeUndefined();
  });
  it("does not parse operators inside a quoted phrase", () => {
    const p = parseCommand('"form:10-K is a filing"');
    expect(p.q).toBe('"form:10-K is a filing"');
    expect(p.forms).toBeUndefined();
  });
  it("handles operator-only input (empty q)", () => {
    const p = parseCommand("form:10-K");
    expect(p.q).toBe("");
    expect(p.forms).toEqual(["10-K"]);
  });
});

describe("extractTicker", () => {
  it("pulls single and multi-class tickers before the CIK group", () => {
    expect(extractTicker("Apple Inc.  (AAPL)  (CIK 0000320193)")).toBe("AAPL");
    expect(extractTicker("MURPHY OIL CORP  (MUR)  (CIK 0000717423)")).toBe(
      "MUR"
    );
    expect(extractTicker("MOOG INC.  (MOG-A, MOG-B)  (CIK 0000067887)")).toBe(
      "MOG-A, MOG-B"
    );
  });
  it("returns null when there's no ticker", () => {
    expect(extractTicker("NORTHWEST PIPELINE LLC  (CIK 0000110019)")).toBeNull();
    expect(extractTicker("")).toBeNull();
  });
});

describe("URL builders", () => {
  it("cikToArchivesPath strips leading zeros", () => {
    expect(cikToArchivesPath("0000320193")).toBe("320193");
    expect(cikToArchivesPath("320193")).toBe("320193");
  });
  it("buildDocumentUrl assembles the archives path and optional xsl segment", () => {
    const url = buildDocumentUrl(
      "0000320193",
      "0000320193-24-000123",
      "aapl-20231230.htm"
    );
    expect(url).toBe(
      "https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl-20231230.htm"
    );
    const xslUrl = buildDocumentUrl(
      "0000320193",
      "0000320193-24-000123",
      "form4.xml",
      "xslF345X06"
    );
    expect(xslUrl).toBe(
      "https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/xslF345X06/form4.xml"
    );
  });
  it("buildFilingIndexUrl assembles the index path", () => {
    const url = buildFilingIndexUrl("0000320193", "0000320193-24-000123");
    expect(url).toBe(
      "https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/0000320193-24-000123-index.htm"
    );
  });
});
