import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  searchFilings,
  fetchCompanyTickers,
  buildUserAgent,
  DEFAULT_UA,
  FetchLike,
} from "../src/lib/client";
import { FTS_API, COMPANY_TICKERS } from "../src/lib/edgar";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ftsFixture = JSON.parse(
  readFileSync(resolve(__dirname, "fixtures/fts-climate-10k.json"), "utf8")
);
const tickersFixture = JSON.parse(
  readFileSync(
    resolve(__dirname, "fixtures/company-tickers-sample.json"),
    "utf8"
  )
);

function okFetch(payload: unknown): FetchLike {
  return vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => payload,
  }));
}

describe("buildUserAgent", () => {
  it("returns the default UA with no email", () => {
    expect(buildUserAgent()).toBe(DEFAULT_UA);
    expect(buildUserAgent("  ")).toBe(DEFAULT_UA);
  });
  it("appends a valid email", () => {
    expect(buildUserAgent("me@example.com")).toBe(`${DEFAULT_UA} me@example.com`);
  });
  it("ignores an invalid email", () => {
    expect(buildUserAgent("not-an-email")).toBe(DEFAULT_UA);
  });
});

describe("searchFilings", () => {
  it("calls the FTS API with the SEC User-Agent and parses the response", async () => {
    const fetchImpl = okFetch(ftsFixture);
    const result = await searchFilings(
      { q: '"climate change"', forms: ["10-K"] },
      { fetchImpl, userAgent: buildUserAgent("dev@example.com") }
    );

    // verify it hit the right endpoint
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url).startsWith(FTS_API)).toBe(true);
    expect(String(url)).toContain("forms=10-K");
    expect(init.headers["User-Agent"]).toContain("dev@example.com");

    // verify parsing
    expect(result.total).toBe(2525);
    expect(result.hits[0].ticker).toBe("MUR");
  });

  it("throws a descriptive error on a non-OK response", async () => {
    const fetchImpl: FetchLike = vi.fn(async () => ({
      ok: false,
      status: 429,
      json: async () => ({}),
    }));
    await expect(
      searchFilings({ q: "x" }, { fetchImpl })
    ).rejects.toThrow(/HTTP 429/);
  });

  it("propagates an empty-query build error", async () => {
    const fetchImpl = okFetch(ftsFixture);
    await expect(searchFilings({ q: "" }, { fetchImpl })).rejects.toThrow(
      /empty/
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("defaults to the static UA when none is supplied", async () => {
    const fetchImpl = okFetch(ftsFixture);
    await searchFilings({ q: "apple" }, { fetchImpl });
    const [, init] = (fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(init.headers["User-Agent"]).toBe(DEFAULT_UA);
  });
});

describe("fetchCompanyTickers", () => {
  it("downloads and parses the ticker table", async () => {
    const fetchImpl = okFetch(tickersFixture);
    const companies = await fetchCompanyTickers({ fetchImpl });
    const [url] = (fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe(COMPANY_TICKERS);
    expect(companies.find((c) => c.ticker === "AAPL")?.cik).toBe("0000320193");
  });

  it("throws on HTTP error", async () => {
    const fetchImpl: FetchLike = vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({}),
    }));
    await expect(fetchCompanyTickers({ fetchImpl })).rejects.toThrow(/HTTP 503/);
  });
});
