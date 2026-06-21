import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// Builds the popup (React) into dist/popup. The background script and manifest
// are handled by scripts/build-background.mjs and scripts/finalize.mjs so the
// final dist/ is a loadable, unpacked WebExtension.
export default defineConfig({
  root: resolve(__dirname, "src/popup"),
  plugins: [react()],
  base: "./",
  build: {
    outDir: resolve(__dirname, "dist/popup"),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(__dirname, "src/popup/index.html"),
    },
  },
});
