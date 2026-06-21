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
import { searchFilings } from "../src/lib/client";

describe("popup App", () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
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

  it("shows an error message when the search rejects", async () => {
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
      expect(screen.getByText(/HTTP 429/)).toBeTruthy();
    });
  });
});
