import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  parseSearchResponse,
  parseCompanyTickers,
  resolveCompany,
  FtsRawResponse,
} from "../src/lib/edgar";

const __dirname = dirname(fileURLToPath(import.meta.url));

// These fixtures were captured live from the real SEC EDGAR endpoints
// (efts.sec.gov full-text search; www.sec.gov/files/company_tickers.json),
// then trimmed. We parse against the SAVED FIXTURE, never the live site.
const fts: FtsRawResponse = JSON.parse(
  readFileSync(resolve(__dirname, "fixtures/fts-climate-10k.json"), "utf8")
);
const tickers: unknown = JSON.parse(
  readFileSync(
    resolve(__dirname, "fixtures/company-tickers-sample.json"),
    "utf8"
  )
);

describe("parseSearchResponse (live fixture)", () => {
  const result = parseSearchResponse(fts);

  it("reads the real total hit count and relation", () => {
    expect(result.total).toBe(2525);
    expect(result.totalRelation).toBe("eq");
  });

  it("parses every hit in the fixture", () => {
    expect(result.hits.length).toBe(3);
  });

  it("splits accession and filename from _id", () => {
    const h = result.hits[0];
    expect(h.accession).toBe("0000717423-24-000008");
    expect(h.file).toBe("mur-20231231.htm");
  });

  it("extracts company name, ticker, form, and date", () => {
    const h = result.hits[0];
    expect(h.companyName).toContain("MURPHY OIL CORP");
    expect(h.ticker).toBe("MUR");
    expect(h.form).toBe("10-K");
    expect(h.fileDate).toBe("2024-02-23");
    expect(h.cik).toBe("0000717423");
  });

  it("builds a valid, well-formed document URL for each hit", () => {
    for (const h of result.hits) {
      expect(h.documentUrl).toMatch(
        /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/.+/
      );
      // URL must be parseable
      expect(() => new URL(h.documentUrl)).not.toThrow();
    }
  });

  it("builds a filing index URL ending in -index.htm", () => {
    expect(result.hits[0].filingIndexUrl).toMatch(/-index\.htm$/);
  });
});

describe("parseSearchResponse (degenerate inputs)", () => {
  it("returns empty result for an empty object", () => {
    expect(parseSearchResponse({})).toEqual({
      total: 0,
      totalRelation: "eq",
      hits: [],
    });
  });
  it("preserves gte totalRelation when SEC caps results at 10,000", () => {
    const r = parseSearchResponse({
      hits: { total: { value: 10000, relation: "gte" }, hits: [] },
    });
    expect(r.total).toBe(10000);
    expect(r.totalRelation).toBe("gte");
  });
  it("inserts _source.xsl into Form 4 / 13F-HR document URLs and ignores invalid xsl", () => {
    const r = parseSearchResponse({
      hits: {
        total: { value: 2, relation: "eq" },
        hits: [
          {
            _id: "0001193125-26-000001:form4.xml",
            _source: {
              ciks: ["0000320193"],
              display_names: ["MOOG INC.  (MOG-A, MOG-B)  (CIK 0000067887)"],
              form: "4",
              file_date: "2026-04-01",
              xsl: "xslF345X06",
            },
          },
          {
            _id: "0001193125-26-000002:bad.xml",
            _source: {
              ciks: ["0000320193"],
              display_names: ["Apple Inc.  (AAPL)  (CIK 0000320193)"],
              form: "4",
              file_date: "2026-04-01",
              xsl: "../evil/path",
            },
          },
        ],
      },
    });
    expect(r.hits[0].documentUrl).toBe(
      "https://www.sec.gov/Archives/edgar/data/320193/000119312526000001/xslF345X06/form4.xml"
    );
    expect(r.hits[0].ticker).toBe("MOG-A, MOG-B");
    expect(r.hits[1].documentUrl).toBe(
      "https://www.sec.gov/Archives/edgar/data/320193/000119312526000002/bad.xml"
    );
  });
  it("tolerates hits with missing _source fields", () => {
    const r = parseSearchResponse({
      hits: { total: { value: 1 }, hits: [{ _id: "ACC:doc.htm", _source: {} }] },
    });
    expect(r.total).toBe(1);
    expect(r.hits[0].accession).toBe("ACC");
    expect(r.hits[0].file).toBe("doc.htm");
    expect(r.hits[0].ticker).toBeNull();
    expect(r.hits[0].documentUrl).toBe(""); // no cik -> no URL
  });
});

describe("parseCompanyTickers + resolveCompany (live fixture)", () => {
  const companies = parseCompanyTickers(tickers);

  it("parses the sample table with padded CIKs", () => {
    expect(companies.length).toBe(6);
    const aapl = companies.find((c) => c.ticker === "AAPL");
    expect(aapl?.cik).toBe("0000320193");
    expect(aapl?.title).toBe("Apple Inc.");
  });

  it("resolves an exact ticker first", () => {
    const r = resolveCompany("AAPL", companies);
    expect(r[0].ticker).toBe("AAPL");
  });

  it("resolves a title substring (case-insensitive)", () => {
    const r = resolveCompany("micro", companies);
    expect(r.some((c) => c.ticker === "MSFT")).toBe(true);
  });

  it("returns nothing for an unknown query", () => {
    expect(resolveCompany("ZZZZNOPE", companies)).toEqual([]);
  });

  it("returns nothing for empty input", () => {
    expect(resolveCompany("", companies)).toEqual([]);
  });

  it("ranks prefix-ticker matches ahead of title substrings", () => {
    // "A" -> AVGO/AMZN/AAPL by ticker prefix should appear before Alphabet-by-title
    const r = resolveCompany("A", companies, 8);
    expect(r.length).toBeGreaterThan(0);
    // first results are ticker-prefix matches starting with A
    expect(r[0].ticker.startsWith("A")).toBe(true);
  });
});

describe("parseCompanyTickers (degenerate)", () => {
  it("returns [] for non-objects", () => {
    expect(parseCompanyTickers(null)).toEqual([]);
    expect(parseCompanyTickers("nope")).toEqual([]);
    expect(parseCompanyTickers(42)).toEqual([]);
  });
  it("skips records missing cik or ticker", () => {
    const r = parseCompanyTickers({
      "0": { cik_str: 1, ticker: "AAA", title: "A" },
      "1": { cik_str: 2, title: "no ticker" },
      "2": { ticker: "NOCIK", title: "no cik" },
    });
    expect(r.length).toBe(1);
    expect(r[0].ticker).toBe("AAA");
  });
});
