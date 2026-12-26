/**
 * Background service worker entry point.
 *
 * Wires the pure omnibox logic to the WebExtension `browser.omnibox` API.
 * Activated by the keyword "edgar" (declared in manifest.json). Uses the
 * `browser.*` promise API (Firefox); falls back to `chrome.*` if present.
 */

import {
  buildDefaultSuggestion,
  buildIdleSuggestion,
  buildSuggestions,
  resolveOpenUrl,
} from "./omnibox";
import { isChromiumRuntime } from "../lib/runtime";

// The WebExtension namespace differs by browser; `browser` in Firefox,
// `chrome` in Chromium. We declare a minimal shape to stay type-safe.
declare const browser: WebExtBrowser | undefined;
declare const chrome: WebExtBrowser | undefined;

interface WebExtBrowser {
  omnibox: {
    setDefaultSuggestion(s: { description: string }): void;
    onInputChanged: {
      addListener(
        cb: (
          text: string,
          suggest: (items: Array<{ content: string; description: string }>) => void
        ) => void
      ): void;
    };
    onInputEntered: {
      addListener(
        cb: (
          text: string,
          disposition: "currentTab" | "newForegroundTab" | "newBackgroundTab"
        ) => void
      ): void;
    };
  };
  tabs: {
    create(props: { url: string; active?: boolean }): Promise<unknown>;
    update(props: { url: string }): Promise<unknown>;
  };
}

const isChromium = isChromiumRuntime();

const api: WebExtBrowser | undefined =
  typeof browser !== "undefined"
    ? browser
    : typeof chrome !== "undefined"
      ? chrome
      : undefined;

function init(b: WebExtBrowser, escapeMarkup: boolean): void {
  b.omnibox.setDefaultSuggestion(buildIdleSuggestion(escapeMarkup));

  b.omnibox.onInputChanged.addListener((text, suggest) => {
    const def = buildDefaultSuggestion(text, escapeMarkup);
    b.omnibox.setDefaultSuggestion(def ?? buildIdleSuggestion(escapeMarkup));
    suggest(buildSuggestions(text, escapeMarkup));
  });

  b.omnibox.onInputEntered.addListener((text, disposition) => {
    const url = resolveOpenUrl(text);
    if (disposition === "currentTab") {
      void b.tabs.update({ url });
    } else if (disposition === "newBackgroundTab") {
      void b.tabs.create({ url, active: false });
    } else {
      void b.tabs.create({ url });
    }
  });
}

if (api) {
  init(api, isChromium);
}
