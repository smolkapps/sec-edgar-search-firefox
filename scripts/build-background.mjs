// Bundle the background script into a single classic IIFE that Firefox loads via
// manifest "background.scripts". ES modules in background.scripts aren't reliably
// supported across Gecko versions, so we emit a self-contained IIFE.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

await build({
  entryPoints: [resolve(root, "src/background/index.ts")],
  outfile: resolve(root, "dist/background/index.js"),
  bundle: true,
  format: "iife",
  target: ["firefox140", "chrome115"],
  platform: "browser",
  legalComments: "none",
  logLevel: "info",
});

console.log("background bundled -> dist/background/index.js");
