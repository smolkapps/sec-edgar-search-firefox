// Produce distributable WebExtension zips from dist/ (Firefox MV3) and
// dist-chromium/ (Chromium MV3).
// Outputs:
//   web-ext-artifacts/sec-edgar-search-firefox-<version>.zip
//   web-ext-artifacts/sec-edgar-search-chromium-<version>.zip
//
// Self-contained: writes valid ZIP containers using Node's built-in zlib
// (deflateRaw + CRC-32), so it needs no external `zip` binary or npm deps.
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
  readdirSync,
  statSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, resolve, relative, join, sep } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

function dosDateTime(d) {
  const time =
    (d.getHours() << 11) |
    (d.getMinutes() << 5) |
    Math.floor(d.getSeconds() / 2);
  const date =
    ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time: time & 0xffff, date: date & 0xffff };
}

function packageDir(srcDir, zipPath, expectedVersion) {
  const manifestPath = resolve(srcDir, "manifest.json");
  if (!existsSync(manifestPath)) {
    console.error(`${srcDir} not built. Run \`npm run build\` first.`);
    process.exit(1);
  }
  const builtManifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (builtManifest.version !== expectedVersion) {
    console.error(
      `Stale build in ${srcDir}: manifest version ${builtManifest.version} != package.json version ${expectedVersion}. Run \`npm run build\` first.`
    );
    process.exit(1);
  }

  const files = walk(srcDir)
    .map((abs) => ({ abs, name: relative(srcDir, abs).split(sep).join("/") }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const localChunks = [];
  const central = [];
  let offset = 0;
  const { time: dtime, date: ddate } = dosDateTime(new Date());

  for (const f of files) {
    const data = readFileSync(f.abs);
    const comp = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const nameBuf = Buffer.from(f.name, "utf8");

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dtime, 10);
    local.writeUInt16LE(ddate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localChunks.push(local, nameBuf, comp);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0, 8);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(dtime, 12);
    cen.writeUInt16LE(ddate, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt16LE(0, 30);
    cen.writeUInt16LE(0, 32);
    cen.writeUInt16LE(0, 34);
    cen.writeUInt16LE(0, 36);
    cen.writeUInt32LE(0, 38);
    cen.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cen, nameBuf]));

    offset += local.length + nameBuf.length + comp.length;
  }

  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  const zipBuf = Buffer.concat([...localChunks, centralBuf, end]);
  if (existsSync(zipPath)) rmSync(zipPath);
  writeFileSync(zipPath, zipBuf);
  const sha256 = createHash("sha256").update(zipBuf).digest("hex");
  console.log(`packaged ${files.length} files -> ${zipPath} (${zipBuf.length} bytes, sha256=${sha256})`);
  return sha256;
}

const { version } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const outDir = resolve(root, "web-ext-artifacts");
mkdirSync(outDir, { recursive: true });

const firefoxName = `sec-edgar-search-firefox-${version}.zip`;
const chromiumName = `sec-edgar-search-chromium-${version}.zip`;

const firefoxSha = packageDir(
  resolve(root, "dist"),
  resolve(outDir, firefoxName),
  version
);
const chromiumSha = packageDir(
  resolve(root, "dist-chromium"),
  resolve(outDir, chromiumName),
  version
);

const sumsPath = resolve(outDir, "SHA256SUMS.txt");
writeFileSync(
  sumsPath,
  `${firefoxSha}  ${firefoxName}\n${chromiumSha}  ${chromiumName}\n`,
  "utf8"
);
console.log(`wrote checksums -> ${sumsPath}`);
