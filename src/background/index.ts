/**
 * Background service worker entry point.
 *
 * Wires the pure omnibox logic to the WebExtension `browser.omnibox` API.
 * Activated by the keyword "edgar" (declared in manifest.json). Uses the
 * `browser.*` promise API (Firefox); falls back to `chrome.*` if present.
 */

import {
  buildDefaultSuggestion,
  buildSuggestions,
  resolveOpenUrl,
} from "./omnibox";

// The WebExtension namespace differs by browser; `browser` in Firefox,
// `chrome` in Chromium. We declare a minimal shape to stay type-safe.
declare const browser: WebExtBrowser | undefined;
declare const chrome: WebExtBrowser | undefined;

interface WebExtBrowser {
  omnibox: {
    setDefaultSuggestion(s: { description: string }): void;
    onInputChanged: {
      addListener(
        cb: (text: string, suggest: (items: Array<{ content: string; description: string }>) => void) => void
      ): void;
    };
    onInputEntered: {
      addListener(
        cb: (text: string, disposition: "currentTab" | "newForegroundTab" | "newBackgroundTab") => void
      ): void;
    };
  };
  tabs: {
    create(props: { url: string }): Promise<unknown>;
    update(props: { url: string }): Promise<unknown>;
  };
}

const api: WebExtBrowser | undefined =
  typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : undefined;

function init(b: WebExtBrowser): void {
  b.omnibox.setDefaultSuggestion({
    description: "Search SEC EDGAR full-text filings — type a phrase, e.g. “revenue recognition” form:10-K",
  });

  b.omnibox.onInputChanged.addListener((text, suggest) => {
    const def = buildDefaultSuggestion(text);
    if (def) b.omnibox.setDefaultSuggestion(def);
    suggest(buildSuggestions(text));
  });

  b.omnibox.onInputEntered.addListener((text, disposition) => {
    const url = resolveOpenUrl(text);
    if (disposition === "currentTab") {
      void b.tabs.update({ url });
    } else {
      void b.tabs.create({ url });
    }
  });
}

if (api) {
  init(api);
}
