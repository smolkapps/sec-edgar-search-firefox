/**
 * Browser runtime detection shared by the popup and background worker.
 *
 * Modern Chromium builds expose `globalThis.browser` alongside `chrome`, so
 * checking `typeof browser === "undefined"` alone misclassifies them as
 * Firefox. Inspecting `runtime.getURL("")` (or `location.protocol`) cleanly
 * separates `moz-extension:` (Firefox) from `chrome-extension:` (Chromium).
 */

interface MinimalRuntime {
  getURL?(path: string): string;
}

export function isChromiumRuntime(): boolean {
  const g = globalThis as {
    browser?: { runtime?: MinimalRuntime };
    chrome?: { runtime?: MinimalRuntime };
  };
  const rt = g.browser?.runtime ?? g.chrome?.runtime;
  if (typeof rt?.getURL === "function") {
    try {
      const url = rt.getURL("");
      if (url.startsWith("moz-extension:")) return false;
      if (url.startsWith("chrome-extension:")) return true;
    } catch {
      /* fall through */
    }
  }
  if (typeof location !== "undefined" && typeof location.protocol === "string") {
    if (location.protocol === "moz-extension:") return false;
    if (location.protocol === "chrome-extension:") return true;
  }
  return typeof g.browser === "undefined" && typeof g.chrome !== "undefined";
}
