/**
 * Thin network client around the pure EDGAR query logic.
 *
 * SEC's fair-access policy requires every automated request to send a
 * descriptive User-Agent identifying the requester (ideally with contact info).
 * See https://www.sec.gov/os/webmaster-faq#developers . We send a static UA that
 * names the extension; on Firefox, the popup also lets the user replace the
 * default contact email, which is stored in localStorage.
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

export const UA_PRODUCT = "SEC-EDGAR-Search/1.1";
export const DEFAULT_CONTACT_EMAIL = "hello@smolkapps.com";
export const DEFAULT_UA = `${UA_PRODUCT} ${DEFAULT_CONTACT_EMAIL}`;

const RETRYABLE_HTTP_STATUSES = new Set([500, 502, 503, 504]);
const DEFAULT_RETRY_DELAY_MS = 650;

export interface ClientOptions {
  /** Injected fetch (defaults to global fetch in the browser). */
  fetchImpl?: FetchLike;
  /** Override the User-Agent (e.g. supply a user contact email). */
  userAgent?: string;
  /** Backoff delay before retrying a transient 5xx response (ms). */
  retryDelayMs?: number;
}

function resolveFetch(opts?: ClientOptions): FetchLike {
  if (opts?.fetchImpl) return opts.fetchImpl;
  if (typeof fetch === "function") {
    return fetch as unknown as FetchLike;
  }
  throw new Error("no fetch implementation available");
}

function createAbortError(): Error {
  const err = new Error("The operation was aborted.");
  err.name = "AbortError";
  return err;
}

function waitAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(createAbortError());
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

const ASCII_EMAIL_RE = /^[\x21-\x7E]+@[\x21-\x7E]+\.[\x21-\x7E]+$/;

/** True when contactEmail is a valid printable-ASCII email safe for HTTP headers. */
export function isValidContactEmail(contactEmail?: string): boolean {
  const email = (contactEmail ?? "").trim();
  return Boolean(email && ASCII_EMAIL_RE.test(email));
}

/** Compose an SEC fair-access User-Agent ("Product/Version contact@domain"). */
export function buildUserAgent(contactEmail?: string): string {
  const email = (contactEmail ?? "").trim();
  if (isValidContactEmail(email)) {
    return `${UA_PRODUCT} ${email}`;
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
  const headers = {
    "User-Agent": clientOpts?.userAgent ?? DEFAULT_UA,
    Accept: "application/json",
  };
  const retryDelayMs = clientOpts?.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;

  let res = await fetchImpl(url, { headers, signal });
  if (!res.ok && RETRYABLE_HTTP_STATUSES.has(res.status)) {
    await waitAbortable(retryDelayMs, signal);
    res = await fetchImpl(url, { headers, signal });
  }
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
