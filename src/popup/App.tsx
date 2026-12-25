import { useEffect, useMemo, useRef, useState } from "react";
import {
  COMMON_FORMS,
  SearchHit,
  buildSearchPageUrl,
} from "../lib/edgar";
import { searchFilings, buildUserAgent } from "../lib/client";
import { formatCount, initDocumentLocale, t } from "../lib/i18n";

const CONTACT_KEY = "edgar_contact_email";

type Status = "idle" | "loading" | "done" | "error";

function loadContact(): string {
  try {
    return localStorage.getItem(CONTACT_KEY) ?? "";
  } catch {
    return "";
  }
}

/**
 * EDGAR display names look like "Apple Inc.  (AAPL)  (CIK 0000320193)".
 * Strip the trailing "(TICKER)" and "(CIK ...)" parentheticals — the ticker is
 * shown separately in the result meta row.
 */
function cleanCompanyName(name: string): string {
  return name
    .replace(/\s*\(CIK[^)]*\)\s*$/i, "")
    .replace(/\s*\([A-Z][A-Z0-9.\-]{0,9}\)\s*$/, "")
    .trim();
}

function localizeErrorMessage(raw: string): string {
  const httpMatch = raw.match(/^EDGAR full-text search failed: HTTP (\d+)$/);
  if (httpMatch) {
    return t("searchFailedHttp", [httpMatch[1]]);
  }
  return raw;
}

export default function App() {
  const [q, setQ] = useState("");
  const [selectedForms, setSelectedForms] = useState<string[]>([]);
  const [startdt, setStartdt] = useState("");
  const [enddt, setEnddt] = useState("");
  const [contact, setContact] = useState(loadContact());
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [total, setTotal] = useState(0);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    initDocumentLocale();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CONTACT_KEY, contact);
    } catch {
      /* ignore storage errors (private mode) */
    }
  }, [contact]);

  const toggleForm = (f: string) =>
    setSelectedForms((prev) =>
      prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]
    );

  const canSearch = q.trim().length > 0 && status !== "loading";

  const fullPageUrl = useMemo(() => {
    if (!q.trim()) return "";
    try {
      return buildSearchPageUrl({
        q,
        forms: selectedForms,
        startdt: startdt || undefined,
        enddt: enddt || undefined,
      });
    } catch {
      return "";
    }
  }, [q, selectedForms, startdt, enddt]);

  async function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    if (!q.trim()) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setStatus("loading");
    setError("");
    try {
      const result = await searchFilings(
        {
          q,
          forms: selectedForms,
          startdt: startdt || undefined,
          enddt: enddt || undefined,
        },
        { userAgent: buildUserAgent(contact) },
        ac.signal
      );
      setTotal(result.total);
      setHits(result.hits);
      setStatus("done");
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      const raw = err instanceof Error ? err.message : String(err);
      setError(localizeErrorMessage(raw));
      setStatus("error");
    }
  }

  const formattedTotal = formatCount(total);
  const matchedSummary =
    total === 1
      ? t("resultsMatchedOne", [formattedTotal])
      : t("resultsMatchedOther", [formattedTotal]);
  const showingFirstSummary =
    total > hits.length
      ? ` ${t("resultsShowingFirst", [formatCount(hits.length)])}`
      : "";

  return (
    <div className="app">
      <header>
        <h1 data-i18n="appName">{t("appName")}</h1>
        <a
          className="ftslink"
          href="https://www.sec.gov/edgar/search/"
          target="_blank"
          rel="noreferrer"
          data-i18n="fullSiteLink"
        >
          {t("fullSiteLink")}
        </a>
      </header>

      <form onSubmit={runSearch}>
        <input
          className="query"
          type="search"
          placeholder={t("queryPlaceholder")}
          aria-label={t("queryAriaLabel")}
          data-i18n-placeholder="queryPlaceholder"
          data-i18n-aria-label="queryAriaLabel"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
        />

        <div
          className="forms"
          role="group"
          aria-label={t("formTypesGroupLabel")}
          data-i18n-aria-label="formTypesGroupLabel"
        >
          {COMMON_FORMS.map((f) => (
            <button
              type="button"
              key={f}
              className={selectedForms.includes(f) ? "chip on" : "chip"}
              aria-pressed={selectedForms.includes(f)}
              onClick={() => toggleForm(f)}
            >
              {f}
            </button>
          ))}
        </div>

        <div className="dates">
          <label>
            <span data-i18n="dateAfterLabel">{t("dateAfterLabel")}</span>
            <input
              type="date"
              value={startdt}
              onChange={(e) => setStartdt(e.target.value)}
            />
          </label>
          <label>
            <span data-i18n="dateBeforeLabel">{t("dateBeforeLabel")}</span>
            <input
              type="date"
              value={enddt}
              onChange={(e) => setEnddt(e.target.value)}
            />
          </label>
        </div>

        <div className="actions">
          <button type="submit" className="primary" disabled={!canSearch}>
            {status === "loading" ? t("searchingButton") : t("searchButton")}
          </button>
          {fullPageUrl && (
            <a
              className="open-full"
              href={fullPageUrl}
              target="_blank"
              rel="noreferrer"
              data-i18n="openOnEdgar"
            >
              {t("openOnEdgar")}
            </a>
          )}
        </div>
      </form>

      <details className="ua">
        <summary data-i18n="contactEmailSummary">
          {t("contactEmailSummary")}
        </summary>
        <input
          type="email"
          dir="ltr"
          placeholder={t("contactEmailPlaceholder")}
          data-i18n-placeholder="contactEmailPlaceholder"
          value={contact}
          onChange={(e) => setContact(e.target.value)}
        />
        <p className="hint" data-i18n="contactEmailHint">
          {t("contactEmailHint")}
        </p>
      </details>

      <section className="results" aria-live="polite">
        {status === "error" && <p className="err">⚠ {error}</p>}
        {status === "done" && (
          <p className="count">
            {matchedSummary}
            {showingFirstSummary}
          </p>
        )}
        <ul>
          {hits.map((h) => (
            <li key={h.accession + h.file}>
              <a href={h.documentUrl} target="_blank" rel="noreferrer">
                <span className="form" dir="ltr">
                  {h.form}
                </span>
                <span className="name">{cleanCompanyName(h.companyName)}</span>
              </a>
              <div className="meta">
                <span dir="ltr">{h.fileDate}</span>
                {h.ticker && (
                  <span className="ticker" dir="ltr">
                    {h.ticker}
                  </span>
                )}
                <a
                  className="idx"
                  href={h.filingIndexUrl}
                  target="_blank"
                  rel="noreferrer"
                  data-i18n="filingIndexLink"
                >
                  {t("filingIndexLink")}
                </a>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <footer>
        <span data-i18n="footerDisclaimer">{t("footerDisclaimer")}</span>
      </footer>
    </div>
  );
}
