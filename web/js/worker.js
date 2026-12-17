// Web Worker side of the angr web port.
//
// Loads Pyodide 314.0.8 (CPython 3.14 -> WebAssembly) from the jsDelivr CDN,
// fetches the pinned Python wheels from this site, installs them with
// micropip, imports angr_runner (which imports the real angr 9.2.99) and then
// executes analysis commands on request.
//
// Messages to the page:
//   { type: "progress", stage, message }          boot / job progress
//   { type: "ready", id, result }                 response to "init"
//   { type: "result", id, json }                  response to a command (JSON string)
//   { type: "error", id, message }                command failed
//
// The Pyodide runtime is loaded from a CDN so the static site stays small.
// To self-host, copy the Pyodide 314.0.8 distribution next to index.html and
// change PYODIDE_BASE to new URL("../pyodide/", import.meta.url).href.

import { loadPyodide } from "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs";

const PYODIDE_BASE = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
const APP_BASE = new URL("../", import.meta.url);

let pyodide = null;
let runner = null;
let manifestInfo = null;
let bootPromise = null;

function post(message) {
  self.postMessage(message);
}

function progress(stage, message) {
  post({ type: "progress", stage: String(stage), message: String(message) });
}

// Python calls this through `import js; js.angrPostProgress(stage, message)`.
self.angrPostProgress = (stage, message) => progress(stage, message);

async function fetchToFs(url, fsPath) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} while loading ${url}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  pyodide.FS.writeFile(fsPath, bytes);
  return bytes.byteLength;
}

async function boot() {
  if (bootPromise) return bootPromise;
  bootPromise = (async () => {
    progress("runtime", "Loading Pyodide 314.0.8 (CPython 3.14 compiled to WebAssembly)…");
    pyodide = await loadPyodide({ indexURL: PYODIDE_BASE });
    pyodide.FS.mkdirTree("/wheels");
    pyodide.FS.mkdirTree("/work");

    const manifestUrl = new URL("wheels/packages.json", APP_BASE).href;
    const manifestRes = await fetch(manifestUrl);
    if (!manifestRes.ok) throw new Error(`Cannot load wheels/packages.json (HTTP ${manifestRes.status})`);
    const manifest = await manifestRes.json();
    manifestInfo = manifest;

    // Download the pinned wheels into the Pyodide filesystem (4 at a time).
    const queue = manifest.wheels.slice();
    let done = 0;
    let bytes = 0;
    const total = manifest.wheels.length;
    const totalBytes = manifest.totalBytes || 0;
    const downloaders = Array.from({ length: 4 }, async () => {
      while (queue.length) {
        const name = queue.shift();
        const url = new URL("wheels/" + name, APP_BASE).href;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`wheels/${name}: HTTP ${res.status}`);
        const buf = new Uint8Array(await res.arrayBuffer());
        pyodide.FS.writeFile("/wheels/" + name, buf);
        done += 1;
        bytes += buf.byteLength;
        const mb = totalBytes ? ` · ${(totalBytes / 1048576).toFixed(1)} MB` : "";
        progress("wheels", `Downloading pinned Python wheels ${done}/${total}${mb}…`);
      }
    });
    await Promise.all(downloaders);
    pyodide.FS.writeFile("/wheels/packages.json", JSON.stringify(manifest));
    await fetchToFs(new URL("py/angr_runner.py", APP_BASE).href, "/work/angr_runner.py");

    progress("packages", "Loading Pyodide packages: numpy, cffi, protobuf, bitstring…");
    await pyodide.loadPackage(manifest.pyodidePackages);

    progress("python", `Installing ${total} wheels with micropip (angr 9.2.99, claripy, pyvex, capstone, z3-solver…)…`);
    await pyodide.runPythonAsync(`
import json, sys, time, warnings
warnings.filterwarnings("ignore")
sys.path.insert(0, "/work")
import micropip
manifest = json.load(open("/wheels/packages.json"))
await micropip.install(["emfs:/wheels/" + w for w in manifest["wheels"]], deps=False)
import angr_runner
angr_runner.setup()
`);
    runner = pyodide.globals.get("angr_runner");
    progress("ready", "angr is ready");
    return { ok: true, angr: "9.2.99", pyodide: "314.0.8" };
  })();
  return bootPromise;
}

const COMMANDS = {
  async load(args) {
    const rawName = String(args.name || "binary.bin");
    const safe = rawName.replace(/[^A-Za-z0-9._-]/g, "_").slice(-80) || "binary.bin";
    const bytes = new Uint8Array(args.buffer);
    pyodide.FS.writeFile("/work/" + safe, bytes);
    return runner.load_path("/work/" + safe, rawName);
  },
  async cfg() {
    return runner.run_cfg();
  },
  async function(args) {
    return runner.get_function(Number(args.addr));
  },
  async decompile(args) {
    return runner.decompile_func(Number(args.addr));
  },
  async hex(args) {
    return runner.get_hex(Number(args.addr), Number(args.length || 256));
  },
  async symexec(args) {
    return runner.symexec_func(
      args.addr === null || args.addr === undefined ? null : Number(args.addr),
      Number(args.argBytes || 8),
      Boolean(args.nonzero),
      Boolean(args.printable),
      Number(args.maxSteps || 80),
    );
  },
  async python(args) {
    return runner.run_python(String(args.code || ""));
  },
};

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  const { id, cmd, args } = msg;
  try {
    if (cmd === "init") {
      const result = await boot();
      post({ type: "ready", id, result });
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(COMMANDS, cmd)) {
      throw new Error("Unknown command: " + cmd);
    }
    await boot();
    const json = await COMMANDS[cmd](args || {});
    post({ type: "result", id, json: typeof json === "string" ? json : JSON.stringify(json) });
  } catch (err) {
    let message = err && err.message ? err.message : String(err);
    if (err && err.stack && !message.includes("Traceback")) message = message + "\n" + err.stack;
    post({ type: "error", id, message, cmd: cmd === "init" ? "init" : cmd });
    if (cmd === "init") bootPromise = null;
  }
};
