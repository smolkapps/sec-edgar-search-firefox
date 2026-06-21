// Produce a distributable web-extension zip from dist/.
// Output: web-ext-artifacts/sec-edgar-search-firefox-<version>.zip
//
// Self-contained: writes a valid ZIP container by hand using Node's built-in
// zlib (deflateRaw + CRC-32), so it needs no `zip` binary and no npm deps.
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
  readdirSync,
  statSync,
} from "node:fs";
import { deflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, resolve, relative, join, sep } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");
const dist = resolve(root, "dist");

if (!existsSync(resolve(dist, "manifest.json"))) {
  console.error("dist/ not built. Run `npm run build` first.");
  process.exit(1);
}

// --- CRC-32 ---------------------------------------------------------------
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
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// --- gather files ---------------------------------------------------------
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}
const files = walk(dist)
  .map((abs) => ({ abs, name: relative(dist, abs).split(sep).join("/") }))
  .sort((a, b) => a.name.localeCompare(b.name));

// --- build ZIP ------------------------------------------------------------
const localChunks = [];
const central = [];
let offset = 0;

function dosDateTime(d) {
  const time =
    (d.getHours() << 11) | (d.getMinutes() << 5) | (Math.floor(d.getSeconds() / 2));
  const date =
    ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time: time & 0xffff, date: date & 0xffff };
}
const now = new Date();
const { time: dtime, date: ddate } = dosDateTime(now);

for (const f of files) {
  const data = readFileSync(f.abs);
  const comp = deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const nameBuf = Buffer.from(f.name, "utf8");

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); // local file header sig
  local.writeUInt16LE(20, 4); // version needed
  local.writeUInt16LE(0, 6); // flags
  local.writeUInt16LE(8, 8); // method: deflate
  local.writeUInt16LE(dtime, 10);
  local.writeUInt16LE(ddate, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(comp.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28); // extra len
  localChunks.push(local, nameBuf, comp);

  const cen = Buffer.alloc(46);
  cen.writeUInt32LE(0x02014b50, 0); // central dir sig
  cen.writeUInt16LE(20, 4); // version made by
  cen.writeUInt16LE(20, 6); // version needed
  cen.writeUInt16LE(0, 8); // flags
  cen.writeUInt16LE(8, 10); // method
  cen.writeUInt16LE(dtime, 12);
  cen.writeUInt16LE(ddate, 14);
  cen.writeUInt32LE(crc, 16);
  cen.writeUInt32LE(comp.length, 20);
  cen.writeUInt32LE(data.length, 24);
  cen.writeUInt16LE(nameBuf.length, 28);
  cen.writeUInt16LE(0, 30); // extra
  cen.writeUInt16LE(0, 32); // comment
  cen.writeUInt16LE(0, 34); // disk number
  cen.writeUInt16LE(0, 36); // internal attrs
  cen.writeUInt32LE(0, 38); // external attrs
  cen.writeUInt32LE(offset, 42); // local header offset
  central.push(Buffer.concat([cen, nameBuf]));

  offset += local.length + nameBuf.length + comp.length;
}

const centralBuf = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); // EOCD sig
end.writeUInt16LE(0, 4); // disk
end.writeUInt16LE(0, 6); // cd start disk
end.writeUInt16LE(files.length, 8); // entries this disk
end.writeUInt16LE(files.length, 10); // total entries
end.writeUInt32LE(centralBuf.length, 12); // cd size
end.writeUInt32LE(offset, 16); // cd offset
end.writeUInt16LE(0, 20); // comment len

const zipBuf = Buffer.concat([...localChunks, centralBuf, end]);

const { version } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const outDir = resolve(root, "web-ext-artifacts");
mkdirSync(outDir, { recursive: true });
const zipPath = resolve(outDir, `sec-edgar-search-firefox-${version}.zip`);
if (existsSync(zipPath)) rmSync(zipPath);
writeFileSync(zipPath, zipBuf);

console.log(`packaged ${files.length} files -> ${zipPath} (${zipBuf.length} bytes)`);
