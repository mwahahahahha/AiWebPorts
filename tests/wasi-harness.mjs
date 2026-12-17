// Node harness: run the browser Wasm build of binwalk through the same pure-JS
// WASI shim the web app uses (web/vendor/wasi-shim.js, bundled from
// @bjorn3/browser_wasi_shim 0.4.2).
import fs from "node:fs";
import zlib from "node:zlib";
import {
  WASI,
  WASIProcExit,
  File,
  OpenFile,
  ConsoleStdout,
  PreopenDirectory,
  Directory,
} from "../web/vendor/wasi-shim.js";

const decoder = new TextDecoder();

// Load the engine from a raw .wasm or gzip-compressed .wasm.gz file.
export function loadWasmFromFile(path) {
  const bytes = fs.readFileSync(path);
  // gzip magic 1f 8b
  if (bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    return new Uint8Array(zlib.gunzipSync(bytes));
  }
  return new Uint8Array(bytes);
}

function buildDir(contents) {
  // contents: { name: Uint8Array | { dir: true, contents: {...} } }
  const entries = [];
  for (const [name, value] of Object.entries(contents)) {
    if (value instanceof Uint8Array) entries.push([name, new File(value)]);
    else if (value && value.dir) entries.push([name, new Directory(buildDir(value.contents))]);
  }
  return entries;
}

export async function runBinwalk(wasm, opts = {}) {
  const args = ["binwalk", ...(opts.args || [])];
  const env = ["NO_COLOR=1", ...(opts.env || [])];
  let out = "";
  let err = "";
  const preopenName = opts.preopenName || "/data";
  const tree = opts.fs || { "input.bin": new Uint8Array(opts.input || new Uint8Array()) };
  const preopen = new PreopenDirectory(preopenName, buildDir(tree));
  const fds = [
    new OpenFile(new File(opts.stdin != null ? opts.stdin : new Uint8Array())),
    new ConsoleStdout((buf) => { out += decoder.decode(buf, { stream: true }); }),
    new ConsoleStdout((buf) => { err += decoder.decode(buf, { stream: true }); }),
    preopen,
  ];
  const wasi = new WASI(args, env, fds, { debug: false });
  const module = await WebAssembly.compile(wasm);
  const instance = await WebAssembly.instantiate(module, {
    wasi_snapshot_preview1: wasi.wasiImport,
  });
  let exitCode = 0;
  try {
    // browser_wasi_shim's start() catches WASIProcExit and returns the exit code.
    exitCode = wasi.start(instance) ?? 0;
  } catch (e) {
    if (e instanceof WASIProcExit) exitCode = e.code;
    else throw e;
  }
  return { stdout: out, stderr: err, exitCode, preopen };
}

// Read the in-memory filesystem back out of a PreopenDirectory.
export function readTree(preopen) {
  const result = {};
  const root = preopen.dir;
  for (const [name, entry] of root.contents.entries()) {
    result[name] = readEntry(entry);
  }
  return result;
}

function readEntry(entry) {
  if (entry.data !== undefined && entry.contents === undefined) {
    return entry.data;
  }
  if (entry.contents !== undefined) {
    const obj = {};
    for (const [name, child] of entry.contents.entries()) obj[name] = readEntry(child);
    return obj;
  }
  return null;
}
