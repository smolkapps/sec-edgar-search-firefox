import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  searchFilings,
  fetchCompanyTickers,
  buildUserAgent,
  DEFAULT_UA,
  UA_PRODUCT,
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
  it("uses SEC fair-access format (contact email, no URL) by default", () => {
    expect(DEFAULT_UA).toMatch(/^SEC-EDGAR-Search\/\d+\.\d+ \S+@\S+\.\S+$/);
    expect(DEFAULT_UA).not.toContain("https://");
    expect(buildUserAgent()).toBe(DEFAULT_UA);
    expect(buildUserAgent("  ")).toBe(DEFAULT_UA);
  });
  it("replaces the default contact email when a valid email is provided", () => {
    expect(buildUserAgent("me@example.com")).toBe(`${UA_PRODUCT} me@example.com`);
  });
  it("ignores an invalid or non-ASCII email so Headers cannot throw", () => {
    expect(buildUserAgent("not-an-email")).toBe(DEFAULT_UA);
    expect(buildUserAgent("bad email@example.com")).toBe(DEFAULT_UA);
    expect(buildUserAgent("üser@example.com")).toBe(DEFAULT_UA);
    expect(buildUserAgent("user@exämple.com")).toBe(DEFAULT_UA);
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

  it("throws a descriptive error on a non-OK 4xx response without retrying", async () => {
    const fetchImpl: FetchLike = vi.fn(async () => ({
      ok: false,
      status: 429,
      json: async () => ({}),
    }));
    await expect(
      searchFilings({ q: "x" }, { fetchImpl, retryDelayMs: 0 })
    ).rejects.toThrow(/HTTP 429/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries once on a transient 5xx response and succeeds", async () => {
    const fetchImpl: FetchLike = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ message: "Internal server error" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ftsFixture,
      });
    const result = await searchFilings(
      { q: '"climate change"', forms: ["10-K"] },
      { fetchImpl, retryDelayMs: 0 }
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.total).toBe(2525);
  });

  it("throws after exhausting the single 5xx retry", async () => {
    const fetchImpl: FetchLike = vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({}),
    }));
    await expect(
      searchFilings({ q: "x" }, { fetchImpl, retryDelayMs: 0 })
    ).rejects.toThrow(/HTTP 503/);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("respects AbortSignal during 5xx backoff", async () => {
    const ac = new AbortController();
    const fetchImpl: FetchLike = vi.fn(async () => {
      ac.abort();
      return { ok: false, status: 500, json: async () => ({}) };
    });
    await expect(
      searchFilings({ q: "x" }, { fetchImpl, retryDelayMs: 500 }, ac.signal)
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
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
