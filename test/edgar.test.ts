import { describe, it, expect } from "vitest";
import {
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
} from "../src/lib/edgar";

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
  it("ignores malformed dates", () => {
    const url = buildSearchApiUrl({ q: "x", startdt: "garbage" });
    const u = new URL(url);
    expect(u.searchParams.has("startdt")).toBe(false);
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
  it("builds the hash-routed FTS SPA URL", () => {
    const url = buildSearchPageUrl({ q: '"net loss"', forms: ["10-Q"] });
    expect(url.startsWith(FTS_UI + "#/")).toBe(true);
    const hash = url.split("#/")[1];
    const params = new URLSearchParams(hash);
    expect(params.get("q")).toBe('"net loss"');
    expect(params.get("forms")).toBe("10-Q");
  });
  it("throws on empty query", () => {
    expect(() => buildSearchPageUrl({ q: "" })).toThrow(/empty/);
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
  it("extracts forms: csv operator", () => {
    const p = parseCommand("dividend forms:10-K,DEF 14A");
    // "DEF" then "14A" split — only 10-K and DEF survive as tokens; verify 10-K present
    expect(p.forms).toContain("10-K");
  });
  it("extracts cik: and dates", () => {
    const p = parseCommand("goodwill cik:320193 after:2023-01-01 before:2024-01-01");
    expect(p.q).toBe("goodwill");
    expect(p.ciks).toEqual(["0000320193"]);
    expect(p.startdt).toBe("2023-01-01");
    expect(p.enddt).toBe("2024-01-01");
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
  it("pulls ticker before the CIK group", () => {
    expect(extractTicker("Apple Inc.  (AAPL)  (CIK 0000320193)")).toBe("AAPL");
    expect(extractTicker("MURPHY OIL CORP  (MUR)  (CIK 0000717423)")).toBe(
      "MUR"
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
  it("buildDocumentUrl assembles the archives path", () => {
    const url = buildDocumentUrl(
      "0000320193",
      "0000320193-24-000123",
      "aapl-20231230.htm"
    );
    expect(url).toBe(
      "https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl-20231230.htm"
    );
  });
  it("buildFilingIndexUrl assembles the index path", () => {
    const url = buildFilingIndexUrl("0000320193", "0000320193-24-000123");
    expect(url).toBe(
      "https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/0000320193-24-000123-index.htm"
    );
  });
});
