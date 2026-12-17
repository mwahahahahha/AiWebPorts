// Binwalk web worker.
// Loads the Wasm build of binwalk (Rust -> wasm32-wasip1) and runs it on an
// in-memory WASI filesystem provided by the pure-JS browser_wasi_shim.
// Nothing leaves the browser: the worker only fetches the engine itself.

import {
  WASI,
  WASIProcExit,
  File,
  OpenFile,
  ConsoleStdout,
  PreopenDirectory,
  Directory,
} from "./vendor/wasi-shim.js";

const WORKDIR = "/work";
const decoder = new TextDecoder("utf-8");

let modulePromise = null;

async function loadModule() {
  if (!modulePromise) {
    modulePromise = (async () => {
      const compressed = await fetch(new URL("./wasm/binwalk.wasm.gz", import.meta.url)).then((res) => {
        if (!res.ok) throw new Error(`Could not load the binwalk engine (HTTP ${res.status}).`);
        return res.arrayBuffer();
      });
      const head = new Uint8Array(compressed, 0, Math.min(4, compressed.byteLength));
      const isGzip = head[0] === 0x1f && head[1] === 0x8b;
      let raw;
      if (!isGzip) {
        // Some hosts or proxies deliver the module already decompressed.
        raw = compressed;
      } else if (typeof DecompressionStream === "function") {
        const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
        raw = await new Response(stream).arrayBuffer();
      } else {
        // Older browsers without DecompressionStream: use the raw module when it is shipped.
        const res = await fetch(new URL("./wasm/binwalk.wasm", import.meta.url));
        if (!res.ok) {
          throw new Error(
            "This browser cannot decompress the engine (DecompressionStream is not available). Use a current browser."
          );
        }
        raw = await res.arrayBuffer();
      }
      return WebAssembly.compile(raw);
    })();
    modulePromise.catch(() => {
      modulePromise = null;
    });
  }
  return modulePromise;
}

// Convert a flat { "dir/file": Uint8Array } map into nested { contents: {} } nodes.
function buildTree(files, dirs) {
  const root = {};
  for (const dir of dirs) {
    let node = root;
    for (const part of dir.split("/").filter(Boolean)) {
      if (!node[part] || !node[part].contents) node[part] = { contents: {} };
      node = node[part].contents;
    }
  }
  for (const [path, value] of Object.entries(files)) {
    const bytes = value;
    const parts = path.split("/").filter(Boolean);
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!node[parts[i]] || !node[parts[i]].contents) node[parts[i]] = { contents: {} };
      node = node[parts[i]].contents;
    }
    // Accept raw ArrayBuffers (transferred from the page) as well as Uint8Arrays.
    node[parts[parts.length - 1]] = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  }
  return root;
}

function toEntries(tree) {
  const entries = [];
  for (const [name, value] of Object.entries(tree)) {
    if (value instanceof Uint8Array) entries.push([name, new File(value)]);
    else if (value && value.contents) entries.push([name, new Directory(toEntries(value.contents))]);
  }
  return entries;
}

function collectFiles(dir, prefix, out) {
  for (const [name, entry] of dir.contents.entries()) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (entry.contents !== undefined) collectFiles(entry, path, out);
    else if (entry.data !== undefined) out.push({ path, bytes: new Uint8Array(entry.data) });
  }
}

async function runOnce({ args, files, dirs, env }) {
  const started = performance.now();
  const module = await loadModule();
  const tree = buildTree(files || {}, dirs || []);
  const preopen = new PreopenDirectory(WORKDIR, toEntries(tree));

  let stdout = "";
  let stderr = "";
  const fds = [
    new OpenFile(new File(new Uint8Array())),
    new ConsoleStdout((buf) => {
      stdout += decoder.decode(buf, { stream: true });
    }),
    new ConsoleStdout((buf) => {
      stderr += decoder.decode(buf, { stream: true });
    }),
    preopen,
  ];

  const wasi = new WASI(["binwalk", ...(args || [])], env || ["NO_COLOR=1"], fds, { debug: false });
  let exitCode = 0;
  let fatal = null;
  try {
    const instance = await WebAssembly.instantiate(module, {
      wasi_snapshot_preview1: wasi.wasiImport,
    });
    exitCode = wasi.start(instance) ?? 0;
  } catch (error) {
    if (error instanceof WASIProcExit) {
      exitCode = error.code;
    } else {
      fatal = error && error.message ? error.message : String(error);
      exitCode = -1;
    }
  }
  stdout += decoder.decode();
  stderr += decoder.decode();

  const collected = [];
  collectFiles(preopen.dir, "", collected);
  // The guest input file lives at /work/input.bin; everything else is output.
  const outFiles = collected
    .filter((file) => file.path !== "input.bin")
    .map((file) => ({ path: file.path, size: file.bytes.length, bytes: file.bytes }));

  return {
    exitCode,
    stdout,
    stderr,
    fatal,
    files: outFiles,
    durationMs: Math.round(performance.now() - started),
  };
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  const id = msg.id;
  try {
    if (msg.cmd === "list") {
      const res = await runOnce({ args: ["-L"], env: ["NO_COLOR=1"] });
      self.postMessage({ id, ok: true, list: res.stdout, exitCode: res.exitCode, stderr: res.stderr });
    } else if (msg.cmd === "run") {
      const res = await runOnce(msg);
      const transfer = res.files.map((file) => file.bytes.buffer);
      self.postMessage({ id, ok: true, ...res }, transfer);
    } else {
      throw new Error(`Unknown command: ${msg.cmd}`);
    }
  } catch (error) {
    self.postMessage({ id, ok: false, error: error && error.message ? error.message : String(error) });
  }
};
