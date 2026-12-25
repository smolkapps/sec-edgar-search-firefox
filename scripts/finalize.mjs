// Assemble the final loadable, unpacked WebExtension under dist/:
//   dist/manifest.json
//   dist/_locales/<locale>/messages.json
//   dist/icons/*.png
//   dist/popup/index.html (+ assets)   <- from vite
//   dist/background/index.js            <- from esbuild
//
// Vite outputs the popup to dist/popup already; we copy the manifest,
// WebExtension _locales catalog tree, and icons in and sanity-check the layout.
import { cp, mkdir, access, readFile, rm } from "node:fs/promises";
import { constants } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");
const dist = resolve(root, "dist");

async function exists(p) {
  try {
    await access(p, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

await mkdir(dist, { recursive: true });

// Copy manifest.
await cp(resolve(root, "public/manifest.json"), resolve(dist, "manifest.json"));

// Copy _locales (clean destination first so stale locale folders cannot linger).
const srcLocales = resolve(root, "_locales");
const distLocales = resolve(dist, "_locales");
if (await exists(srcLocales)) {
  await rm(distLocales, { recursive: true, force: true });
  await cp(srcLocales, distLocales, { recursive: true });
}

// Copy icons (entire public/icons dir).
if (await exists(resolve(root, "public/icons"))) {
  await cp(resolve(root, "public/icons"), resolve(dist, "icons"), {
    recursive: true,
  });
}

// Sanity checks: required files must exist and manifest must reference them.
const manifest = JSON.parse(
  await readFile(resolve(dist, "manifest.json"), "utf8")
);

const required = [
  resolve(dist, "manifest.json"),
  resolve(dist, "_locales/en/messages.json"),
  resolve(dist, "background/index.js"),
  resolve(dist, "popup/index.html"),
];

const missing = [];
for (const f of required) {
  if (!(await exists(f))) missing.push(f);
}
if (missing.length) {
  console.error("FINALIZE FAILED — missing build outputs:");
  for (const m of missing) console.error("  - " + m);
  process.exit(1);
}

if (manifest.default_locale !== "en") {
  console.error(
    `FINALIZE FAILED — manifest default_locale is "${manifest.default_locale}", expected "en"`
  );
  process.exit(1);
}

// Verify manifest background path matches the emitted file.
const bgScript = manifest?.background?.scripts?.[0];
if (bgScript !== "background/index.js") {
  console.error(
    `FINALIZE FAILED — manifest background.scripts[0] is "${bgScript}", expected "background/index.js"`
  );
  process.exit(1);
}

console.log("dist/ assembled and verified:");
console.log(
  "  manifest.json, _locales/, background/index.js, popup/index.html, icons/"
);
