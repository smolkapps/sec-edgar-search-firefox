import { useEffect, useMemo, useRef, useState } from "react";
import {
  COMMON_FORMS,
  SearchHit,
  buildSearchPageUrl,
} from "../lib/edgar";
import { searchFilings, buildUserAgent } from "../lib/client";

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
      setError(err instanceof Error ? err.message : String(err));
      setStatus("error");
    }
  }

  return (
    <div className="app">
      <header>
        <h1>SEC EDGAR Search</h1>
        <a
          className="ftslink"
          href="https://www.sec.gov/edgar/search/"
          target="_blank"
          rel="noreferrer"
        >
          full site
        </a>
      </header>

      <form onSubmit={runSearch}>
        <input
          className="query"
          type="search"
          placeholder='e.g. "climate change" or revenue recognition'
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
        />

        <div className="forms" role="group" aria-label="Form types">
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
            After
            <input
              type="date"
              value={startdt}
              onChange={(e) => setStartdt(e.target.value)}
            />
          </label>
          <label>
            Before
            <input
              type="date"
              value={enddt}
              onChange={(e) => setEnddt(e.target.value)}
            />
          </label>
        </div>

        <div className="actions">
          <button type="submit" className="primary" disabled={!canSearch}>
            {status === "loading" ? "Searching…" : "Search"}
          </button>
          {fullPageUrl && (
            <a
              className="open-full"
              href={fullPageUrl}
              target="_blank"
              rel="noreferrer"
            >
              Open on EDGAR ↗
            </a>
          )}
        </div>
      </form>

      <details className="ua">
        <summary>Contact email (recommended by SEC)</summary>
        <input
          type="email"
          placeholder="you@example.com"
          value={contact}
          onChange={(e) => setContact(e.target.value)}
        />
        <p className="hint">
          SEC asks automated tools to identify themselves. Your email is sent in
          the User-Agent header and stored only in this browser.
        </p>
      </details>

      <section className="results" aria-live="polite">
        {status === "error" && <p className="err">⚠ {error}</p>}
        {status === "done" && (
          <p className="count">
            {total.toLocaleString()} filing{total === 1 ? "" : "s"} matched
            {total > hits.length && ` (showing first ${hits.length})`}
          </p>
        )}
        <ul>
          {hits.map((h) => (
            <li key={h.accession + h.file}>
              <a href={h.documentUrl} target="_blank" rel="noreferrer">
                <span className="form">{h.form}</span>
                <span className="name">{cleanCompanyName(h.companyName)}</span>
              </a>
              <div className="meta">
                <span>{h.fileDate}</span>
                {h.ticker && <span className="ticker">{h.ticker}</span>}
                <a
                  className="idx"
                  href={h.filingIndexUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  filing index
                </a>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <footer>
        <span>
          Data: U.S. SEC EDGAR (public). Not affiliated with the SEC.
        </span>
      </footer>
    </div>
  );
}
