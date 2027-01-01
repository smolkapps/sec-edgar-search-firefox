// Assemble loadable, unpacked WebExtensions under:
//   dist/           -> Firefox MV3 (background.scripts + browser_specific_settings)
//   dist-chromium/  -> Chromium MV3 (background.service_worker, no gecko block)
//
// Each directory contains:
//   manifest.json
//   _locales/<locale>/messages.json
//   icons/*.png
//   popup/index.html (+ assets)   <- from vite
//   background/index.js           <- from esbuild
import {
  cp,
  mkdir,
  access,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { constants } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");
const dist = resolve(root, "dist");
const distChromium = resolve(root, "dist-chromium");

// Firefox resolves Norwegian as `nb` (`nb-NO`) and `nn` (`nn-NO`) and supports
// Burmese (`my`) and Urdu (`ur`), whereas Chrome Web Store rejects locale
// folders outside its official supported locale list.
const FIREFOX_ONLY_LOCALES = ["my", "nb", "nn", "ur"];
const CWS_SUPPORTED_LOCALES = new Set([
  "am", "ar", "bg", "bn", "ca", "cs", "da", "de", "el",
  "en", "en_AU", "en_GB", "en_US", "es", "es_419", "et",
  "fa", "fi", "fil", "fr", "gu", "he", "hi", "hr", "hu",
  "id", "it", "ja", "kn", "ko", "lt", "lv", "ml", "mr",
  "ms", "nl", "no", "pl", "pt_BR", "pt_PT", "ro", "ru",
  "sk", "sl", "sr", "sv", "sw", "ta", "te", "th", "tr",
  "uk", "vi", "zh_CN", "zh_TW",
]);

async function exists(p) {
  try {
    await access(p, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function copyPngIcons(srcDir, dstDir) {
  await rm(dstDir, { recursive: true, force: true });
  await mkdir(dstDir, { recursive: true });
  const entries = await readdir(srcDir);
  for (const name of entries) {
    if (name.endsWith(".png")) {
      await cp(resolve(srcDir, name), resolve(dstDir, name));
    }
  }
}

async function verifyBundle(dir, manifest, target) {
  const required = [
    resolve(dir, "manifest.json"),
    resolve(dir, "_locales/en/messages.json"),
    resolve(dir, "background/index.js"),
    resolve(dir, "popup/index.html"),
  ];
  for (const iconPath of Object.values(manifest.icons ?? {})) {
    required.push(resolve(dir, iconPath));
  }
  for (const iconPath of Object.values(manifest.action?.default_icon ?? {})) {
    required.push(resolve(dir, iconPath));
  }

  const missing = [];
  for (const f of new Set(required)) {
    if (!(await exists(f))) missing.push(f);
  }
  if (missing.length) {
    console.error(`FINALIZE FAILED (${target}) — missing build outputs:`);
    for (const m of missing) console.error("  - " + m);
    process.exit(1);
  }

  if (manifest.default_locale !== "en") {
    console.error(
      `FINALIZE FAILED (${target}) — manifest default_locale is "${manifest.default_locale}", expected "en"`
    );
    process.exit(1);
  }

  if (target === "firefox") {
    const bgScript = manifest?.background?.scripts?.[0];
    if (bgScript !== "background/index.js") {
      console.error(
        `FINALIZE FAILED (firefox) — manifest background.scripts[0] is "${bgScript}", expected "background/index.js"`
      );
      process.exit(1);
    }
    const fxLocales = new Set(await readdir(resolve(dir, "_locales")));
    for (const req of ["no", "nb", "nn", "fa", "ur", "my"]) {
      if (!fxLocales.has(req)) {
        console.error(
          `FINALIZE FAILED (firefox) — missing required locale _locales/${req}`
        );
        process.exit(1);
      }
    }
  } else {
    const sw = manifest?.background?.service_worker;
    if (sw !== "background/index.js") {
      console.error(
        `FINALIZE FAILED (chromium) — manifest background.service_worker is "${sw}", expected "background/index.js"`
      );
      process.exit(1);
    }
    if ("browser_specific_settings" in manifest) {
      console.error(
        "FINALIZE FAILED (chromium) — browser_specific_settings must be omitted"
      );
      process.exit(1);
    }
    const crLocales = await readdir(resolve(dir, "_locales"));
    const invalidCws = crLocales.filter((loc) => !CWS_SUPPORTED_LOCALES.has(loc));
    if (invalidCws.length) {
      console.error(
        `FINALIZE FAILED (chromium) — non-CWS-valid locale folder(s): ${invalidCws.join(", ")}`
      );
      process.exit(1);
    }
  }
}

await mkdir(dist, { recursive: true });

// 1. Assemble Firefox MV3 in dist/
const manifestPath = resolve(root, "public/manifest.json");
const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
const firefoxManifest = JSON.parse(await readFile(manifestPath, "utf8"));

if (firefoxManifest.version !== pkg.version) {
  console.error(
    `FINALIZE FAILED — manifest version (${firefoxManifest.version}) != package.json version (${pkg.version})`
  );
  process.exit(1);
}

await cp(manifestPath, resolve(dist, "manifest.json"));

const srcLocales = resolve(root, "_locales");
const distLocales = resolve(dist, "_locales");
if (await exists(srcLocales)) {
  await rm(distLocales, { recursive: true, force: true });
  await cp(srcLocales, distLocales, { recursive: true });
}

if (await exists(resolve(root, "public/icons"))) {
  await copyPngIcons(resolve(root, "public/icons"), resolve(dist, "icons"));
}

await verifyBundle(dist, firefoxManifest, "firefox");

// 2. Assemble Chromium MV3 in dist-chromium/
await rm(distChromium, { recursive: true, force: true });
await mkdir(distChromium, { recursive: true });
await cp(resolve(dist, "_locales"), resolve(distChromium, "_locales"), {
  recursive: true,
});
for (const firefoxOnly of FIREFOX_ONLY_LOCALES) {
  await rm(resolve(distChromium, "_locales", firefoxOnly), {
    recursive: true,
    force: true,
  });
}
await cp(resolve(dist, "icons"), resolve(distChromium, "icons"), {
  recursive: true,
});
await cp(resolve(dist, "popup"), resolve(distChromium, "popup"), {
  recursive: true,
});
await cp(resolve(dist, "background"), resolve(distChromium, "background"), {
  recursive: true,
});

const chromiumManifest = structuredClone(firefoxManifest);
delete chromiumManifest.browser_specific_settings;
chromiumManifest.background = { service_worker: "background/index.js" };

await writeFile(
  resolve(distChromium, "manifest.json"),
  JSON.stringify(chromiumManifest, null, 2) + "\n",
  "utf8"
);

await verifyBundle(distChromium, chromiumManifest, "chromium");

console.log("dist/ (Firefox MV3) and dist-chromium/ (Chromium MV3) assembled and verified.");
