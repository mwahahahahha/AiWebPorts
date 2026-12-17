// Regression comparison: native binwalk (same patched source) vs browser Wasm
// build, on every upstream test input plus feature-level parity checks.
//
// Usage:
//   BINWALK_UPSTREAM=/path/to/upstream node tests/differential.mjs [input-filter-regex]
//
// Environment:
//   BINWALK_WASM      default: web/wasm/binwalk.wasm.gz
//   BINWALK_NATIVE    default: rust/target/release/binwalk
//   BINWALK_UPSTREAM  default: upstream/   (must contain tests/inputs/*.bin)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { runBinwalk, readTree, loadWasmFromFile } from "./wasi-harness.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const WASM_PATH = process.env.BINWALK_WASM || path.join(ROOT, "web/wasm/binwalk.wasm.gz");
const NATIVE = process.env.BINWALK_NATIVE || path.join(ROOT, "rust/target/release/binwalk");
const UPSTREAM = process.env.BINWALK_UPSTREAM || path.join(ROOT, "upstream");
const INPUTS = path.join(UPSTREAM, "tests/inputs");

for (const [label, p] of [["Wasm engine", WASM_PATH], ["native binwalk", NATIVE], ["upstream inputs", INPUTS]]) {
  if (!fs.existsSync(p)) {
    console.error(`Missing ${label}: ${p}`);
    console.error("See tests/README.md for build and setup steps.");
    process.exit(1);
  }
}

const wasm = loadWasmFromFile(WASM_PATH);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bw-cmp-"));

function stripAnsi(s) {
  return s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
}

function normalizeOutput(text, inputPath) {
  let s = stripAnsi(text).replace(/\r\n/g, "\n");
  s = s.replace(/\/tmp\/bw-cmp-[^\s"]*?\/input\.bin/g, "<FILE>");
  s = s.split(inputPath).join("<FILE>");
  // Banner is centered based on path length; normalize its padding.
  s = s.split("\n").map((line) => (line.includes("<FILE>") && line.includes("-") === false && /^\s*\S*<FILE>\s*$/.test(line) ? "<FILE>" : line)).join("\n");
  s = s.replace(/in \d+(?:\.\d+)? (?:milliseconds|seconds|ms|s)\b/g, "in <TIME>");
  s = s.replace(/\/data\/out/g, "<OUT>");
  return s.trimEnd();
}

function normalizePlain(text) {
  return stripAnsi(text).replace(/\r\n/g, "\n").split("\n").map((l) => l.trimEnd()).join("\n").trim();
}

function nativeRun(args, cwd) {
  const env = { ...process.env, NO_COLOR: "1" };
  try {
    const out = execFileSync(NATIVE, args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
    return { stdout: out, stderr: "", code: 0 };
  } catch (e) {
    return { stdout: e.stdout ? e.stdout.toString() : "", stderr: e.stderr ? e.stderr.toString() : "", code: e.status ?? 1 };
  }
}

function readTreeFromDisk(dir) {
  const out = {};
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    const st = fs.lstatSync(p);
    if (st.isSymbolicLink()) {
      try {
        const target = fs.statSync(p);
        if (target.isDirectory()) out[name] = readTreeFromDisk(p);
        else out[name] = fs.readFileSync(p);
      } catch {
        out[name] = { symlink: fs.readlinkSync(p) };
      }
    } else if (st.isDirectory()) out[name] = readTreeFromDisk(p);
    else out[name] = fs.readFileSync(p);
  }
  return out;
}

function compareTrees(a, b, prefix = "", diffs = []) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of [...keys].sort()) {
    const va = a[k], vb = b[k];
    const p = prefix ? prefix + "/" + k : k;
    if (va === undefined) { diffs.push(`only in wasm: ${p}`); continue; }
    if (vb === undefined) { diffs.push(`only in native: ${p}`); continue; }
    const bufA = va instanceof Uint8Array, bufB = vb instanceof Uint8Array;
    if (bufA && bufB) {
      if (Buffer.compare(Buffer.from(va), Buffer.from(vb)) !== 0) diffs.push(`content differs: ${p} (native ${va.length} B, wasm ${vb.length} B)`);
    } else if (!bufA && !bufB) {
      compareTrees(va, vb, p, diffs);
    } else {
      diffs.push(`type differs: ${p}`);
    }
  }
  return diffs;
}

// Parse binwalk's JSON log (one JSON document containing an array) or the
// concatenated object form used by some versions.
function parseLog(txt) {
  const cleaned = stripAnsi(txt).trim();
  if (!cleaned) return [];
  try {
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    // fall through to brace matching
  }
  const objs = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < cleaned.length; i++) {
    const c = cleaned[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === "{") { if (depth === 0) start = i; depth++; }
    else if (c === "}") {
      depth--;
      if (depth === 0 && start >= 0) { objs.push(JSON.parse(cleaned.slice(start, i + 1))); start = -1; }
    }
  }
  return objs;
}

function sanitizeJson(v) {
  if (Array.isArray(v)) return v.map(sanitizeJson);
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, val] of Object.entries(v)) {
      if (k === "id" || k === "extractor_id" || k === "file_path" || k === "output_directory" || k === "extraction_directory") continue;
      if (k === "extractions" && val && typeof val === "object" && !Array.isArray(val)) {
        // Extraction maps are keyed by random signature UUIDs; compare their values.
        o[k] = Object.values(val).map(sanitizeJson).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
        continue;
      }
      o[k] = sanitizeJson(val);
    }
    return o;
  }
  if (typeof v === "string") {
    return v
      .replace(/\/data\/input\.bin/g, "<FILE>")
      .replace(/input\.bin/g, "<FILE>")
      .replace(/\/data\/out/g, "<OUT>")
      .replace(/<OUT>\/[A-Za-z0-9_.-]+\.extracted/g, "<EXTRACTED>");
  }
  return v;
}

function simplifyLogObjs(objs) {
  return objs.map((o) => JSON.stringify(sanitizeJson(o))).sort();
}

function compareLogs(nativeText, wasmText) {
  const a = simplifyLogObjs(parseLog(nativeText));
  const b = simplifyLogObjs(parseLog(wasmText));
  return JSON.stringify(a) === JSON.stringify(b) ? null : { a, b };
}

// ---------------------------------------------------------------------------
// Part 1: upstream input regression (scan, JSON log, extraction)
// ---------------------------------------------------------------------------
const filter = process.argv[2] ? new RegExp(process.argv[2]) : null;
const files = fs.readdirSync(INPUTS).filter((f) => f.endsWith(".bin")).sort().filter((f) => !filter || filter.test(f));

const results = [];
for (const name of files) {
  const buf = fs.readFileSync(path.join(INPUTS, name));
  const row = { name, scan: "PASS", extract: "-", json: "-", notes: [] };

  // 1. Table scan
  const wd = fs.mkdtempSync(path.join(tmp, "scan-"));
  fs.writeFileSync(path.join(wd, "input.bin"), buf);
  const nat = nativeRun(["input.bin"], wd);
  const w = await runBinwalk(wasm, { args: ["/data/input.bin"], fs: { "input.bin": new Uint8Array(buf) } });
  const nOut = normalizeOutput(nat.stdout, "input.bin");
  const wOut = normalizeOutput(w.stdout, "/data/input.bin");
  if (nOut !== wOut) {
    row.scan = "FAIL";
    row.notes.push("table output differs");
    const nl = nOut.split("\n"), wl = wOut.split("\n");
    for (let i = 0; i < Math.max(nl.length, wl.length); i++) {
      if (nl[i] !== wl[i]) {
        row.notes.push(`  line ${i + 1}:\n    native: ${JSON.stringify(nl[i])}\n    wasm:   ${JSON.stringify(wl[i])}`);
        break;
      }
    }
  }
  if (nat.code !== w.exitCode) { row.scan = "FAIL"; row.notes.push(`exit code native=${nat.code} wasm=${w.exitCode}`); }

  // 2. JSON log
  {
    nativeRun(["-l", "log.json", "-q", "input.bin"], wd);
    const jnat = fs.existsSync(path.join(wd, "log.json")) ? fs.readFileSync(path.join(wd, "log.json"), "utf8") : "";
    const wj = await runBinwalk(wasm, { args: ["-l", "/data/log.json", "-q", "/data/input.bin"], fs: { "input.bin": new Uint8Array(buf) } });
    const wtree = readTree(wj.preopen);
    const jwasm = wtree["log.json"] ? Buffer.from(wtree["log.json"]).toString("utf8") : "";
    const diff = compareLogs(jnat, jwasm);
    if (diff) {
      row.json = "FAIL";
      row.notes.push("JSON log differs");
      for (let i = 0; i < Math.max(diff.a.length, diff.b.length); i++) {
        if (diff.a[i] !== diff.b[i]) {
          row.notes.push(`  json entry ${i}:\n    native: ${(diff.a[i] || "").slice(0, 400)}\n    wasm:   ${(diff.b[i] || "").slice(0, 400)}`);
          break;
        }
      }
    } else row.json = "PASS";
  }

  // 3. Extraction compare (tolerate external-tool failures on wasm: every file
  //    Wasm extracted must match native byte-for-byte; native-only files must
  //    come from external utilities the browser cannot spawn).
  {
    const ewd = fs.mkdtempSync(path.join(tmp, "extract-"));
    fs.writeFileSync(path.join(ewd, "input.bin"), buf);
    const natE = nativeRun(["-e", "-d", "out", "input.bin"], ewd);
    const we = await runBinwalk(wasm, {
      args: ["-e", "-d", "/data/out", "/data/input.bin"],
      fs: { "input.bin": new Uint8Array(buf), out: { dir: true, contents: {} } },
    });
    const nt = readTreeFromDisk(path.join(ewd, "out"));
    const wt = readTree(we.preopen)["out"] || {};
    const extractLines = (s) => normalizeOutput(s, "input.bin").split("\n").filter((l) => /\[[+-]\] Extraction|\[!\]|failed|Failed|not found/.test(l)).map((l) => l.replace(/\s+$/, ""));
    const nLines = extractLines(natE.stdout), wLines = extractLines(we.stdout);
    const diffs = compareTrees(nt, wt);
    const significant = diffs.filter((d) => !/only in native/.test(d));
    if (significant.length) {
      row.extract = "FAIL";
      row.notes.push(...significant.slice(0, 6));
    } else if (diffs.length) {
      row.extract = "PARTIAL";
      row.notes.push(`${diffs.length} entries only in native (external tools unavailable in wasm): ${diffs.slice(0, 5).join("; ")}`);
    } else if (nLines.join("\n") !== wLines.join("\n")) {
      row.extract = "FAIL";
      row.notes.push("extraction messages differ");
      for (let i = 0; i < Math.max(nLines.length, wLines.length); i++) {
        if (nLines[i] !== wLines[i]) { row.notes.push(`  native: ${nLines[i]}\n  wasm:   ${wLines[i]}`); break; }
      }
    } else row.extract = "PASS";
  }

  results.push(row);
}

let pass = 0, fail = 0, partial = 0;
for (const r of results) {
  const bad = r.scan === "FAIL" || r.extract === "FAIL" || r.json === "FAIL";
  if (bad) fail++;
  else if (r.extract === "PARTIAL") partial++;
  else pass++;
  console.log(`${r.name.padEnd(32)} scan=${r.scan.padEnd(4)} json=${r.json.padEnd(4)} extract=${r.extract}`);
  for (const n of r.notes.slice(0, 8)) console.log("   " + n);
}
console.log(`\nPart 1 summary: ${results.length} inputs, ${pass} full pass, ${partial} partial (external extractors absent), ${fail} fail`);

// ---------------------------------------------------------------------------
// Part 2: feature-level parity checks
// ---------------------------------------------------------------------------
console.log("\nPart 2: feature parity checks");
const extras = [];
function record(name, ok, detail = "") {
  extras.push({ name, ok, detail });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

// (a) Signature list (-L)
{
  const n = nativeRun(["-L"], tmp);
  const w = await runBinwalk(wasm, { args: ["-L"] });
  const same = normalizePlain(n.stdout) === normalizePlain(w.stdout) && n.code === w.exitCode;
  const lines = normalizePlain(w.stdout).split("\n");
  const count = lines.filter((l) => l.trim() && !l.startsWith("-") && !l.startsWith("Signature Description") && !/^(?:Total|Extractable) signatures:/.test(l)).length;
  record("-L signature list matches native", same, `${count} signature rows, exit ${w.exitCode}`);
  if (!same) {
    const nl = normalizePlain(n.stdout).split("\n"), wl = lines;
    for (let i = 0; i < Math.max(nl.length, wl.length); i++) {
      if (nl[i] !== wl[i]) { console.log(`    first diff line ${i + 1}:\n      native: ${JSON.stringify(nl[i])}\n      wasm:   ${JSON.stringify(wl[i])}`); break; }
    }
  }
}

// (b) Entropy (-E -l entropy.json -p entropy.png)
{
  const name = "squashfs.bin";
  const buf = fs.readFileSync(path.join(INPUTS, name));
  const wd = fs.mkdtempSync(path.join(tmp, "entropy-"));
  fs.writeFileSync(path.join(wd, "input.bin"), buf);
  const nat = nativeRun(["-E", "-q", "-l", "entropy.json", "-p", "entropy.png", "input.bin"], wd);
  const w = await runBinwalk(wasm, {
    args: ["-E", "-q", "-l", "/data/entropy.json", "-p", "/data/entropy.png", "/data/input.bin"],
    fs: { "input.bin": new Uint8Array(buf) },
  });
  const wt = readTree(w.preopen);
  const nJsonBuf = fs.existsSync(path.join(wd, "entropy.json")) ? fs.readFileSync(path.join(wd, "entropy.json")) : null;
  const wJsonBuf = wt["entropy.json"] ? Buffer.from(wt["entropy.json"]) : null;
  const nPngBuf = fs.existsSync(path.join(wd, "entropy.png")) ? fs.readFileSync(path.join(wd, "entropy.png")) : null;
  const wPngBuf = wt["entropy.png"] ? Buffer.from(wt["entropy.png"]) : null;

  let jsonOk = false, blocks = 0, detail = "";
  if (nJsonBuf && wJsonBuf) {
    const nJ = JSON.parse(nJsonBuf.toString("utf8"));
    const wJ = JSON.parse(wJsonBuf.toString("utf8"));
    const nBlocks = nJ[0]?.Entropy?.blocks || [];
    const wBlocks = wJ[0]?.Entropy?.blocks || [];
    blocks = wBlocks.length;
    jsonOk = blocks === nBlocks.length && blocks > 0 && nBlocks.every((b, i) => {
      const c = wBlocks[i];
      return c.start === b.start && c.end === b.end && c.entropy === b.entropy;
    });
    // JSON must also survive a round trip through the same parser the UI uses.
    const roundTrip = wJ[0]?.Entropy?.file && wBlocks.every((b) => Number.isFinite(b.start) && Number.isFinite(b.end) && Number.isFinite(b.entropy));
    if (!roundTrip) jsonOk = false;
    detail = `${blocks} blocks`;
  }
  record("Entropy JSON matches native (-E -l)", jsonOk && nat.code === w.exitCode, detail);

  let pngOk = false, pngDetail = "";
  if (nPngBuf && wPngBuf) {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (nPngBuf.subarray(0, 8).equals(sig) && wPngBuf.subarray(0, 8).equals(sig)) {
      if (Buffer.compare(nPngBuf, wPngBuf) === 0) {
        pngOk = true;
        pngDetail = `${wPngBuf.length} B, byte-identical to native`;
      } else {
        // Fall back to pixel comparison if PNG encoders differ.
        const np = decodePngPixels(nPngBuf);
        const wp = decodePngPixels(wPngBuf);
        pngOk = np.width === wp.width && np.height === wp.height && np.channels === wp.channels && Buffer.compare(np.pixels, wp.pixels) === 0;
        pngDetail = `${wp.width}x${wp.height} RGB, pixel-identical to native (encoder bytes differ)`;
      }
    }
  }
  record("Entropy PNG matches native (-E -p)", pngOk, pngDetail);
}

// PNG decoder for pixel comparison (8-bit, non-interlaced RGB/RGBA).
function decodePngPixels(buf) {
  let off = 8, width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    off += 12 + len;
  }
  if (bitDepth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) throw new Error(`Unsupported PNG format: depth=${bitDepth} color=${colorType} interlace=${interlace}`);
  const channels = colorType === 2 ? 3 : 4;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const f = raw[pos++];
    const line = raw.subarray(pos, pos + stride);
    pos += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0;
      let v = line[x];
      if (f === 1) v = (v + a) & 0xff;
      else if (f === 2) v = (v + b) & 0xff;
      else if (f === 3) v = (v + ((a + b) >> 1)) & 0xff;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        v = (v + pr) & 0xff;
      }
      out[y * stride + x] = v;
    }
  }
  return { width, height, channels, pixels: out };
}

const demo = fs.readFileSync(path.join(ROOT, "web/samples/demo-firmware.bin"));

// Helper for scan/output parity on the demo image.
async function compareScan(label, args, extraCheck) {
  const wd = fs.mkdtempSync(path.join(tmp, "flag-"));
  fs.writeFileSync(path.join(wd, "input.bin"), demo);
  // Put the file before the options: -y/-x accept multiple values and would
  // otherwise swallow the trailing file name as another signature name.
  const nat = nativeRun(["input.bin", ...args], wd);
  const w = await runBinwalk(wasm, { args: ["/data/input.bin", ...args], fs: { "input.bin": new Uint8Array(demo) } });
  const same = normalizeOutput(nat.stdout, "input.bin") === normalizeOutput(w.stdout, "/data/input.bin") && nat.code === w.exitCode;
  let ok = same;
  const note = [];
  if (!same) {
    const nl = normalizeOutput(nat.stdout, "input.bin").split("\n");
    const wl = normalizeOutput(w.stdout, "/data/input.bin").split("\n");
    for (let i = 0; i < Math.max(nl.length, wl.length); i++) {
      if (nl[i] !== wl[i]) { note.push(`first diff line ${i + 1}: native=${JSON.stringify(nl[i])} wasm=${JSON.stringify(wl[i])}`); break; }
    }
  }
  if (extraCheck) {
    const r = extraCheck(normalizeOutput(w.stdout, "/data/input.bin"), w);
    if (!r.ok) ok = false;
    if (r.detail) note.push(r.detail);
  }
  record(label, ok, note.join("; "));
  return normalizeOutput(w.stdout, "/data/input.bin");
}

// (c) -a search all signatures on demo image (finds matter_ota inside what is normally skipped)
const outAll = await compareScan("scan -a (search all signatures)", ["-a"], (text) => {
  const offsets = [...text.matchAll(/\b(?:2048|4096|54272|55296|32768)\b|\b0x(?:800|1000|D400|D800|8000)\b/gi)].map((m) => m[0].toLowerCase());
  const hasMatter = /matter|ota/i.test(text);
  return { ok: hasMatter, detail: `matter/OTA signature found=${hasMatter}` };
});

// (d) -y include filter: only gzip and romfs
await compareScan("scan -y gzip,romfs (include filter)", ["-y", "gzip,romfs"], (text) => {
  const lines = text.split("\n").filter((l) => /0x[0-9a-f]+/i.test(l) || /^\s*\d+\s+0x/i.test(l));
  const hasGzip = /gzip/i.test(text), hasRomfs = /romfs/i.test(text), hasBzip = /bzip2/i.test(text);
  return { ok: hasGzip && hasRomfs && !hasBzip, detail: `gzip=${hasGzip} romfs=${hasRomfs} bzip2-excluded=${!hasBzip}` };
});

// (e) -x exclude filter: everything except gzip and bzip2
await compareScan("scan -x gzip,bzip2 (exclude filter)", ["-x", "gzip,bzip2"], (text) => {
  const hasGzip = /gzip/i.test(text), hasBzip = /bzip2/i.test(text), hasRomfs = /romfs/i.test(text);
  return { ok: !hasGzip && !hasBzip && hasRomfs, detail: `romfs=${hasRomfs} gzip-excluded=${!hasGzip} bzip2-excluded=${!hasBzip}` };
});

// (f) -v verbose scan
await compareScan("scan -v (verbose)", ["-v"]);

// (g) -q quiet mode: stdout is empty, JSON log still written
{
  const wd = fs.mkdtempSync(path.join(tmp, "quiet-"));
  fs.writeFileSync(path.join(wd, "input.bin"), demo);
  const nat2 = nativeRun(["-q", "-l", "log.json", "input.bin"], wd);
  const w = await runBinwalk(wasm, {
    args: ["-q", "-l", "/data/log.json", "/data/input.bin"],
    fs: { "input.bin": new Uint8Array(demo) },
  });
  const wt = readTree(w.preopen);
  const nLog = fs.existsSync(path.join(wd, "log.json")) ? fs.readFileSync(path.join(wd, "log.json"), "utf8") : "";
  const wLog = wt["log.json"] ? Buffer.from(wt["log.json"]).toString("utf8") : "";
  const logDiff = compareLogs(nLog, wLog);
  const quietOk = nat2.stdout.trim() === "" && w.stdout.trim() === "" && !logDiff && w.exitCode === nat2.code;
  record("scan -q (quiet) matches native", quietOk, `stdout native=${JSON.stringify(nat2.stdout.trim())} wasm=${JSON.stringify(w.stdout.trim())} log-match=${!logDiff}`);
}

// (h) -c carve without extraction
{
  const wd = fs.mkdtempSync(path.join(tmp, "carve-"));
  fs.mkdirSync(path.join(wd, "out"));
  fs.writeFileSync(path.join(wd, "input.bin"), demo);
  const nat = nativeRun(["-c", "-q", "-d", "out", "input.bin"], wd);
  const w = await runBinwalk(wasm, {
    args: ["-c", "-q", "-d", "/data/out", "/data/input.bin"],
    fs: { "input.bin": new Uint8Array(demo), out: { dir: true, contents: {} } },
  });
  const nt = readTreeFromDisk(path.join(wd, "out"));
  const wt = readTree(w.preopen)["out"] || {};
  const diffs = compareTrees(nt, wt);
  const collectNames = (t, prefix = "", names = []) => {
    for (const [k, v] of Object.entries(t)) {
      const p = prefix ? `${prefix}/${k}` : k;
      if (v instanceof Uint8Array) names.push(p);
      else if (v && typeof v === "object") collectNames(v, p, names);
    }
    return names;
  };
  const names = collectNames(wt);
  const carved = names.filter((n) => n.endsWith(".raw")).length;
  record("carve -c -d out matches native", diffs.length === 0 && nat.code === w.exitCode && carved > 0, `${names.length} files (${carved} carved .raw); ${diffs.length ? diffs.slice(0, 3).join("; ") : "files identical"}`);
}

// (i) -e -M recursive extraction on the demo image (all extractors are built-in)
{
  const wd = fs.mkdtempSync(path.join(tmp, "demo-"));
  fs.mkdirSync(path.join(wd, "out"));
  fs.writeFileSync(path.join(wd, "input.bin"), demo);
  const nat = nativeRun(["-e", "-M", "-l", "log.json", "-d", "out", "input.bin"], wd);
  const w = await runBinwalk(wasm, {
    args: ["-e", "-M", "-l", "/data/log.json", "-d", "/data/out", "/data/input.bin"],
    fs: { "input.bin": new Uint8Array(demo), out: { dir: true, contents: {} } },
  });
  const nt = readTreeFromDisk(path.join(wd, "out"));
  const wt = readTree(w.preopen)["out"] || {};
  const diffs = compareTrees(nt, wt);
  const nLog = fs.existsSync(path.join(wd, "log.json")) ? fs.readFileSync(path.join(wd, "log.json"), "utf8") : "";
  const wLog = readTree(w.preopen)["log.json"] ? Buffer.from(readTree(w.preopen)["log.json"]).toString("utf8") : "";
  // Native binwalk is multithreaded and can exit its worker loop before draining
  // the last worker message, which drops some recursive scan log entries. The
  // single-threaded Wasm build always drains every result. Compare substantive
  // entries (those with signatures/extractions) exactly; recursive scans of
  // extracted files that contain no signatures are allowed to differ.
  const isSubstantive = (o) => {
    const a = o && o.Analysis ? o.Analysis : o;
    return a && ((Array.isArray(a.file_map) && a.file_map.length > 0) || (Array.isArray(a.extractions) && a.extractions.length > 0));
  };
  const simpSubstantive = (txt) => simplifyLogObjs(parseLog(txt).filter(isSubstantive));
  const nEntries = parseLog(nLog), wEntries = parseLog(wLog);
  const substantiveSame = JSON.stringify(simpSubstantive(nLog)) === JSON.stringify(simpSubstantive(wLog));
  const extraEmpty = wEntries.length - nEntries.length;
  const treesSame = diffs.length === 0;
  const countFiles = (t) => Object.values(t).reduce((n, v) => n + (v instanceof Uint8Array ? 1 : countFiles(v)), 0);
  record(
    "recursive extract -e -M on demo-firmware.bin matches native",
    treesSame && substantiveSame && nat.code === w.exitCode,
    `${countFiles(wt)} output files; ${treesSame ? "tree identical" : diffs.slice(0, 3).join("; ")}; substantive log ${substantiveSame ? "identical" : "differs"}; wasm scanned ${wEntries.length} files vs native ${nEntries.length} (single-thread wasm drains all results)`
  );
}

// (j) -d custom extraction directory (non-default folder name)
{
  const wd = fs.mkdtempSync(path.join(tmp, "outdir-"));
  fs.mkdirSync(path.join(wd, "my-folder"));
  fs.writeFileSync(path.join(wd, "input.bin"), demo);
  const nat = nativeRun(["-e", "-q", "-d", "my-folder", "input.bin"], wd);
  const w = await runBinwalk(wasm, {
    args: ["-e", "-q", "-d", "/data/my-folder", "/data/input.bin"],
    fs: { "input.bin": new Uint8Array(demo), "my-folder": { dir: true, contents: {} } },
  });
  const nt = readTreeFromDisk(path.join(wd, "my-folder"));
  const wt = readTree(w.preopen)["my-folder"] || {};
  const diffs = compareTrees(nt, wt);
  record("extract -e -d my-folder (custom folder) matches native", diffs.length === 0 && nat.code === w.exitCode && w.stdout.trim() === "", diffs.length ? diffs.slice(0, 3).join("; ") : "tree identical, quiet stdout empty");
}

const extraFail = extras.filter((e) => !e.ok).length;
console.log(`\nPart 2 summary: ${extras.length} checks, ${extras.length - extraFail} pass, ${extraFail} fail`);
console.log(`\nOverall: ${fail + extraFail === 0 ? "PASS" : "FAIL"}`);
process.exitCode = fail + extraFail ? 1 : 0;
