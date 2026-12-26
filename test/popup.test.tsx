import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

// Mock the network client so the popup test never touches the live SEC site.
vi.mock("../src/lib/client", async () => {
  const actual = await vi.importActual<typeof import("../src/lib/client")>(
    "../src/lib/client"
  );
  return {
    ...actual,
    searchFilings: vi.fn(async () => ({
      total: 2,
      totalRelation: "eq" as const,
      hits: [
        {
          accession: "0000320193-24-000123",
          cik: "0000320193",
          file: "aapl.htm",
          companyName: "Apple Inc.  (AAPL)  (CIK 0000320193)",
          ticker: "AAPL",
          form: "10-K",
          fileDate: "2024-11-01",
          periodEnding: "2024-09-28",
          score: 9.1,
          documentUrl:
            "https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl.htm",
          filingIndexUrl:
            "https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/0000320193-24-000123-index.htm",
        },
        {
          accession: "0000789019-24-000050",
          cik: "0000789019",
          file: "msft.htm",
          companyName: "MICROSOFT CORP  (MSFT)  (CIK 0000789019)",
          ticker: "MSFT",
          form: "10-K",
          fileDate: "2024-07-30",
          periodEnding: "2024-06-30",
          score: 8.7,
          documentUrl:
            "https://www.sec.gov/Archives/edgar/data/789019/000078901924000050/msft.htm",
          filingIndexUrl:
            "https://www.sec.gov/Archives/edgar/data/789019/000078901924000050/0000789019-24-000050-index.htm",
        },
      ],
    })),
  };
});

import App from "../src/popup/App";
import { searchFilings, DEFAULT_UA, UA_PRODUCT } from "../src/lib/client";

const g = globalThis as { browser?: unknown; chrome?: unknown };

describe("popup App", () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    delete g.browser;
    delete g.chrome;
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });

  it("renders the search form", () => {
    render(<App />);
    expect(
      screen.getByPlaceholderText(/climate change|revenue recognition/i)
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Search$/ })).toBeTruthy();
    // form-type chips
    expect(screen.getByRole("button", { name: "10-K" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "424B5" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "424B" })).toBeNull();
  });

  it("disables Search until there's a query", () => {
    render(<App />);
    const btn = screen.getByRole("button", { name: /^Search$/ }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.change(
      screen.getByPlaceholderText(/climate change|revenue recognition/i),
      { target: { value: "buyback" } }
    );
    expect(btn.disabled).toBe(false);
  });

  it("toggles a form chip's aria-pressed state", () => {
    render(<App />);
    const chip = screen.getByRole("button", { name: "8-K" });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
  });

  it("runs a search and renders results", async () => {
    render(<App />);
    fireEvent.change(
      screen.getByPlaceholderText(/climate change|revenue recognition/i),
      { target: { value: "climate change" } }
    );
    fireEvent.click(screen.getByRole("button", { name: /^Search$/ }));

    await waitFor(() => {
      expect(screen.getByText(/2 filings matched/i)).toBeTruthy();
    });
    expect(searchFilings).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Apple Inc.")).toBeTruthy();
    expect(screen.getByText("MICROSOFT CORP")).toBeTruthy();

    // result link points at the real archives document URL
    const link = screen.getByText("Apple Inc.").closest("a") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toContain("/Archives/edgar/data/320193/");
  });

  it("shows an error alert without decorative emoji when the search rejects", async () => {
    (searchFilings as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("EDGAR full-text search failed: HTTP 429")
    );
    render(<App />);
    fireEvent.change(
      screen.getByPlaceholderText(/climate change|revenue recognition/i),
      { target: { value: "x" } }
    );
    fireEvent.click(screen.getByRole("button", { name: /^Search$/ }));
    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toMatch(/HTTP 429/);
      expect(alert.textContent).not.toContain("⚠");
    });
  });

  it("does not render empty anchor links when documentUrl or filingIndexUrl is missing", async () => {
    (searchFilings as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      total: 1,
      totalRelation: "eq",
      hits: [
        {
          accession: "0000000000-24-000001",
          cik: "",
          file: "",
          companyName: "SPARSE FILING CORP",
          ticker: null,
          form: "8-K",
          fileDate: "2024-05-01",
          periodEnding: null,
          score: 1.0,
          documentUrl: "",
          filingIndexUrl: "",
        },
      ],
    });
    render(<App />);
    fireEvent.change(
      screen.getByPlaceholderText(/climate change|revenue recognition/i),
      { target: { value: "sparse" } }
    );
    fireEvent.click(screen.getByRole("button", { name: /^Search$/ }));
    await waitFor(() => {
      expect(screen.getByText("SPARSE FILING CORP")).toBeTruthy();
    });
    expect(screen.getByText("SPARSE FILING CORP").closest("a")).toBeNull();
    expect(screen.queryByText(/filing index/i)).toBeNull();
  });

  it("clears previous results when a subsequent search fails", async () => {
    render(<App />);
    const input = screen.getByPlaceholderText(/climate change|revenue recognition/i);
    const btn = screen.getByRole("button", { name: /^Search$/ });

    fireEvent.change(input, { target: { value: "climate change" } });
    fireEvent.click(btn);
    await waitFor(() => {
      expect(screen.getByText("Apple Inc.")).toBeTruthy();
    });

    (searchFilings as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("EDGAR full-text search failed: HTTP 500")
    );
    fireEvent.change(input, { target: { value: "merger" } });
    fireEvent.click(btn);
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(/HTTP 500/);
    });
    expect(screen.queryByText("Apple Inc.")).toBeNull();
    expect(screen.queryByText(/filings matched/i)).toBeNull();
  });

  it("sets mutual min/max bounds on the date inputs", () => {
    const { container } = render(<App />);
    const dateInputs = container.querySelectorAll<HTMLInputElement>('input[type="date"]');
    expect(dateInputs.length).toBe(2);
    fireEvent.change(dateInputs[0], { target: { value: "2024-01-01" } });
    fireEvent.change(dateInputs[1], { target: { value: "2024-12-31" } });
    expect(dateInputs[0].getAttribute("max")).toBe("2024-12-31");
    expect(dateInputs[1].getAttribute("min")).toBe("2024-01-01");
  });

  it("displays 10,000+ when SEC returns totalRelation gte and strips multi-ticker names", async () => {
    (searchFilings as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      total: 10000,
      totalRelation: "gte",
      hits: [
        {
          accession: "0000067887-25-000001",
          cik: "0000067887",
          file: "moog.htm",
          companyName: "MOOG INC.  (MOG-A, MOG-B)  (CIK 0000067887)",
          ticker: "MOG-A, MOG-B",
          form: "DEF 14A",
          fileDate: "2025-12-19",
          periodEnding: "2026-02-04",
          score: 8.5,
          documentUrl:
            "https://www.sec.gov/Archives/edgar/data/67887/000006788725000001/moog.htm",
          filingIndexUrl:
            "https://www.sec.gov/Archives/edgar/data/67887/000006788725000001/0000067887-25-000001-index.htm",
        },
      ],
    });
    render(<App />);
    fireEvent.change(
      screen.getByPlaceholderText(/climate change|revenue recognition/i),
      { target: { value: "executive compensation" } }
    );
    fireEvent.click(screen.getByRole("button", { name: /^Search$/ }));
    await waitFor(() => {
      expect(
        screen.getByText(/10,000\+ filings matched \(showing first 1\)/i)
      ).toBeTruthy();
    });
    expect(screen.getByText("MOOG INC.")).toBeTruthy();
    expect(screen.getByText("MOG-A, MOG-B")).toBeTruthy();
  });

  it("hides the contact-email setting on Chromium (including builds that also expose globalThis.browser)", () => {
    g.chrome = { i18n: { getMessage: () => "", getUILanguage: () => "en" } };
    const { container } = render(<App />);
    expect(container.querySelector("details.ua")).toBeNull();

    cleanup();
    const throwingContains = vi.fn(() => {
      throw new TypeError("Unexpected property: 'data_collection'");
    });
    const chromiumShim = {
      runtime: { getURL: (p: string) => `chrome-extension://abcdefghijklmnop/${p}` },
      permissions: { contains: throwingContains },
    };
    g.browser = chromiumShim;
    g.chrome = chromiumShim;
    const second = render(<App />);
    expect(second.container.querySelector("details.ua")).toBeNull();
    expect(throwingContains).not.toHaveBeenCalled();
  });

  it("does not stall search if Firefox permissions.request never resolves", async () => {
    const contains = vi.fn(async () => false);
    const request = vi.fn(() => new Promise<boolean>(() => {}));
    g.browser = { permissions: { contains, request } };

    render(<App />);
    fireEvent.change(screen.getByPlaceholderText("you@example.com"), {
      target: { value: "analyst@example.com" },
    });
    fireEvent.change(
      screen.getByPlaceholderText(/climate change|revenue recognition/i),
      { target: { value: "buyback" } }
    );
    fireEvent.click(screen.getByRole("button", { name: /^Search$/ }));

    await waitFor(() => {
      expect(screen.getByText("Apple Inc.")).toBeTruthy();
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith({
      data_collection: ["personallyIdentifyingInfo"],
    });
    expect((searchFilings as ReturnType<typeof vi.fn>).mock.calls[0][1]).toEqual({
      userAgent: DEFAULT_UA,
    });
  });

  it("does not re-prompt after Firefox consent is declined, and applies custom email on next search after grant", async () => {
    const contains = vi.fn(async () => false);
    const request = vi.fn(async () => false);
    g.browser = { permissions: { contains, request } };

    render(<App />);
    const emailInput = screen.getByPlaceholderText("you@example.com");
    const queryInput = screen.getByPlaceholderText(
      /climate change|revenue recognition/i
    );
    const submitBtn = screen.getByRole("button", { name: /^Search$/ });

    fireEvent.change(emailInput, { target: { value: "analyst@example.com" } });
    fireEvent.change(queryInput, { target: { value: "buyback" } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(searchFilings).toHaveBeenCalledTimes(1);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect((searchFilings as ReturnType<typeof vi.fn>).mock.calls[0][1]).toEqual({
      userAgent: DEFAULT_UA,
    });

    // Second search after decline must not re-prompt and continues with DEFAULT_UA.
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(searchFilings).toHaveBeenCalledTimes(2);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect((searchFilings as ReturnType<typeof vi.fn>).mock.calls[1][1]).toEqual({
      userAgent: DEFAULT_UA,
    });

    // Clearing and re-entering email resets the prompted flag; once granted,
    // the search after grant sends the custom email UA.
    request.mockResolvedValueOnce(true);
    fireEvent.change(emailInput, { target: { value: "" } });
    fireEvent.change(emailInput, { target: { value: "analyst@example.com" } });
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(searchFilings).toHaveBeenCalledTimes(3);
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect((searchFilings as ReturnType<typeof vi.fn>).mock.calls[2][1]).toEqual({
      userAgent: DEFAULT_UA,
    });

    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(searchFilings).toHaveBeenCalledTimes(4);
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect((searchFilings as ReturnType<typeof vi.fn>).mock.calls[3][1]).toEqual({
      userAgent: `${UA_PRODUCT} analyst@example.com`,
    });
  });

  it("uses the custom email immediately when Firefox consent was already granted on mount", async () => {
    const contains = vi.fn(async () => true);
    const request = vi.fn(async () => true);
    g.browser = { permissions: { contains, request } };
    localStorage.setItem("edgar_contact_email", "analyst@example.com");

    render(<App />);
    await waitFor(() => {
      expect(contains).toHaveBeenCalledWith({
        data_collection: ["personallyIdentifyingInfo"],
      });
    });

    fireEvent.change(
      screen.getByPlaceholderText(/climate change|revenue recognition/i),
      { target: { value: "buyback" } }
    );
    fireEvent.click(screen.getByRole("button", { name: /^Search$/ }));

    await waitFor(() => {
      expect(searchFilings).toHaveBeenCalledTimes(1);
    });
    expect(request).not.toHaveBeenCalled();
    expect((searchFilings as ReturnType<typeof vi.fn>).mock.calls[0][1]).toEqual({
      userAgent: `${UA_PRODUCT} analyst@example.com`,
    });
  });
});
