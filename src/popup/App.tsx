import { useEffect, useMemo, useRef, useState } from "react";
import {
  COMMON_FORMS,
  SearchHit,
  buildSearchPageUrl,
} from "../lib/edgar";
import { searchFilings, buildUserAgent, isValidContactEmail } from "../lib/client";
import { formatCount, initDocumentLocale, t } from "../lib/i18n";
import { isChromiumRuntime } from "../lib/runtime";

const CONTACT_KEY = "edgar_contact_email";
const CONTACT_PROMPTED_KEY = "edgar_contact_prompted";

type Status = "idle" | "loading" | "done" | "error";

interface WebExtPermissions {
  contains?(perms: { data_collection?: string[] }): Promise<boolean>;
  request?(perms: { data_collection?: string[] }): Promise<boolean>;
}

function getPermissionsApi(): WebExtPermissions | undefined {
  const g = globalThis as { browser?: { permissions?: WebExtPermissions } };
  return g.browser?.permissions;
}

function loadContact(): string {
  try {
    return localStorage.getItem(CONTACT_KEY) ?? "";
  } catch {
    return "";
  }
}

function wasContactPrompted(): boolean {
  try {
    return localStorage.getItem(CONTACT_PROMPTED_KEY) === "1";
  } catch {
    return false;
  }
}

function setContactPrompted(prompted: boolean): void {
  try {
    if (prompted) localStorage.setItem(CONTACT_PROMPTED_KEY, "1");
    else localStorage.removeItem(CONTACT_PROMPTED_KEY);
  } catch {
    /* ignore storage errors (private mode) */
  }
}

/**
 * EDGAR display names look like "Apple Inc.  (AAPL)  (CIK 0000320193)" or
 * "MOOG INC.  (MOG-A, MOG-B)  (CIK 0000067887)". Strip trailing "(TICKER)"
 * and "(CIK ...)" parentheticals — tickers render separately in the meta row.
 */
function cleanCompanyName(name: string): string {
  return name
    .replace(/\s*\(CIK[^)]*\)\s*$/i, "")
    .replace(/\s*\([A-Z][A-Z0-9.\-]{0,9}(?:,\s*[A-Z][A-Z0-9.\-]{0,9})*\)\s*$/, "")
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
  const [totalRelation, setTotalRelation] = useState<"eq" | "gte">("eq");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const hasPiiConsentRef = useRef(false);
  // Chromium currently drops custom User-Agent headers in fetch() (issue
  // 571722), so hide the contact-email setting on Chromium runtimes.
  const showContactSetting = !isChromiumRuntime();

  useEffect(() => {
    initDocumentLocale();
    if (!showContactSetting) return;
    const perms = getPermissionsApi();
    if (perms?.contains) {
      try {
        void Promise.resolve(
          perms.contains({ data_collection: ["personallyIdentifyingInfo"] })
        )
          .then((has) => {
            hasPiiConsentRef.current = Boolean(has);
          })
          .catch(() => {
            hasPiiConsentRef.current = false;
          });
      } catch {
        hasPiiConsentRef.current = false;
      }
    }
  }, [showContactSetting]);

  useEffect(() => {
    try {
      localStorage.setItem(CONTACT_KEY, contact);
    } catch {
      /* ignore storage errors (private mode) */
    }
    if (!contact.trim()) {
      setContactPrompted(false);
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

    // Never await Firefox's permission prompt before searching: in Firefox,
    // browser.permissions.request() from a toolbar popup can open behind the
    // popup or close the popup on click (Mozilla bugs 1798454 / 1956034).
    // If consent is already granted, use the custom email now; otherwise run
    // immediately with DEFAULT_UA and request consent once synchronously in the
    // submit handler so subsequent searches use the custom email if granted.
    let effectiveContact: string | undefined;
    const trimmedContact = contact.trim();
    if (showContactSetting && isValidContactEmail(trimmedContact)) {
      const perms = getPermissionsApi();
      if (perms?.request) {
        if (hasPiiConsentRef.current) {
          effectiveContact = trimmedContact;
        } else if (!wasContactPrompted()) {
          setContactPrompted(true);
          try {
            void Promise.resolve(
              perms.request({ data_collection: ["personallyIdentifyingInfo"] })
            )
              .then((granted) => {
                if (granted) hasPiiConsentRef.current = true;
              })
              .catch(() => {
                /* keep DEFAULT_UA */
              });
          } catch {
            /* keep DEFAULT_UA */
          }
        }
      } else {
        effectiveContact = trimmedContact;
      }
    }

    setStatus("loading");
    setError("");
    setHits([]);
    setTotal(0);
    setTotalRelation("eq");
    try {
      const result = await searchFilings(
        {
          q,
          forms: selectedForms,
          startdt: startdt || undefined,
          enddt: enddt || undefined,
        },
        { userAgent: buildUserAgent(effectiveContact) },
        ac.signal
      );
      setTotal(result.total);
      setTotalRelation(result.totalRelation === "gte" ? "gte" : "eq");
      setHits(result.hits);
      setStatus("done");
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      const raw = err instanceof Error ? err.message : String(err);
      setHits([]);
      setTotal(0);
      setTotalRelation("eq");
      setError(localizeErrorMessage(raw));
      setStatus("error");
    }
  }

  const formattedTotal =
    totalRelation === "gte" ? `${formatCount(total)}+` : formatCount(total);
  const matchedSummary =
    total === 1 && totalRelation === "eq"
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
              max={enddt || undefined}
              onChange={(e) => setStartdt(e.target.value)}
            />
          </label>
          <label>
            <span data-i18n="dateBeforeLabel">{t("dateBeforeLabel")}</span>
            <input
              type="date"
              value={enddt}
              min={startdt || undefined}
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

      {showContactSetting && (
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
      )}

      <section className="results" aria-live="polite">
        {status === "error" && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        {status === "done" && (
          <p className="count">
            {matchedSummary}
            {showingFirstSummary}
          </p>
        )}
        <ul>
          {hits.map((h, idx) => (
            <li key={`${h.accession}:${h.file}:${idx}`}>
              {h.documentUrl ? (
                <a href={h.documentUrl} target="_blank" rel="noreferrer">
                  <span className="form" dir="ltr">
                    {h.form}
                  </span>
                  <span className="name">{cleanCompanyName(h.companyName)}</span>
                </a>
              ) : (
                <div className="hit-row">
                  <span className="form" dir="ltr">
                    {h.form}
                  </span>
                  <span className="name">{cleanCompanyName(h.companyName)}</span>
                </div>
              )}
              <div className="meta">
                <span dir="ltr">{h.fileDate}</span>
                {h.ticker && (
                  <span className="ticker" dir="ltr">
                    {h.ticker}
                  </span>
                )}
                {h.filingIndexUrl && (
                  <a
                    className="idx"
                    href={h.filingIndexUrl}
                    target="_blank"
                    rel="noreferrer"
                    data-i18n="filingIndexLink"
                  >
                    {t("filingIndexLink")}
                  </a>
                )}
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
