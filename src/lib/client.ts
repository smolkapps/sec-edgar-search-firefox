/**
 * Thin network client around the pure EDGAR query logic.
 *
 * SEC's fair-access policy requires every automated request to send a
 * descriptive User-Agent identifying the requester (ideally with contact info).
 * See https://www.sec.gov/os/webmaster-faq#developers . We send a static UA that
 * names the extension; the popup also lets the user append their own contact
 * email, which is stored in extension storage.
 *
 * This module is intentionally separated from edgar.ts so the URL/parse logic
 * stays pure and unit-testable without mocking the network. Tests for this
 * module inject a `fetch` implementation.
 */

import {
  FTS_API,
  COMPANY_TICKERS,
  QueryOptions,
  SearchResult,
  CompanyRecord,
  buildSearchApiUrl,
  parseSearchResponse,
  parseCompanyTickers,
  FtsRawResponse,
} from "./edgar";

export type FetchLike = (
  input: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal }
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export const DEFAULT_UA =
  "sec-edgar-search-firefox/1.0 (https://github.com/smolkapps/sec-edgar-search-firefox)";

export interface ClientOptions {
  /** Injected fetch (defaults to global fetch in the browser). */
  fetchImpl?: FetchLike;
  /** Override the User-Agent (e.g. append a contact email). */
  userAgent?: string;
}

function resolveFetch(opts?: ClientOptions): FetchLike {
  if (opts?.fetchImpl) return opts.fetchImpl;
  if (typeof fetch === "function") {
    return fetch as unknown as FetchLike;
  }
  throw new Error("no fetch implementation available");
}

/** Compose the SEC User-Agent, optionally appending a contact email. */
export function buildUserAgent(contactEmail?: string): string {
  const email = (contactEmail ?? "").trim();
  if (email && /\S+@\S+\.\S+/.test(email)) {
    return `${DEFAULT_UA} ${email}`;
  }
  return DEFAULT_UA;
}

/** Run a full-text search and return a clean, typed result. */
export async function searchFilings(
  opts: QueryOptions,
  clientOpts?: ClientOptions,
  signal?: AbortSignal
): Promise<SearchResult> {
  const url = buildSearchApiUrl(opts);
  const fetchImpl = resolveFetch(clientOpts);
  const res = await fetchImpl(url, {
    headers: { "User-Agent": clientOpts?.userAgent ?? DEFAULT_UA, Accept: "application/json" },
    signal,
  });
  if (!res.ok) {
    throw new Error(`EDGAR full-text search failed: HTTP ${res.status}`);
  }
  const raw = (await res.json()) as FtsRawResponse;
  return parseSearchResponse(raw);
}

/** Download and parse the company ticker -> CIK table. */
export async function fetchCompanyTickers(
  clientOpts?: ClientOptions,
  signal?: AbortSignal
): Promise<CompanyRecord[]> {
  const fetchImpl = resolveFetch(clientOpts);
  const res = await fetchImpl(COMPANY_TICKERS, {
    headers: { "User-Agent": clientOpts?.userAgent ?? DEFAULT_UA, Accept: "application/json" },
    signal,
  });
  if (!res.ok) {
    throw new Error(`company tickers fetch failed: HTTP ${res.status}`);
  }
  const raw = await res.json();
  return parseCompanyTickers(raw);
}

export { FTS_API };
