# angr 9.2.99 — Web Port

Run the real **angr 9.2.99** binary analysis platform in a modern web browser.

This port runs the original angr 9.2.99 Python library (with claripy, cle, pyvex, ailment, archinfo and the AIL decompiler) inside a Web Worker on [Pyodide 314.0.8](https://pyodide.org/) (CPython 3.14 compiled to WebAssembly). Two native components were rebuilt as Emscripten WebAssembly side modules: **pyvex** (VEX IR lifter) and **Capstone 5.0** (disassembler), and **z3-solver 5.3.3** is the official WebAssembly wheel. The original angr logo, splash image, icon set and Source Code Pro fonts from angr-management are reused unchanged.

Because angr is a library (its desktop user interface lives in the separate angr-management Qt application), this port adds a custom dark workbench inspired by angr-management: function list, disassembly, decompiler, hex view, strings, call graph, symbolic execution, job log and an interactive Python console.

![Disassembly view](docs/screenshots/disassembly.png)

![Decompiler view](docs/screenshots/decompiler.png)

![Symbolic execution finding a printable key for verify()](docs/screenshots/symexec.png)

**Live preview (Freebuff Sites preview environment):** https://angr-9-2-99-web-port-kukctc-preview.freebuff.site
(Production URL `https://angr-9-2-99-web-port-kukctc.freebuff.site` is created but not published yet.)

**Source branch:** https://github.com/mwahahahahha/AiWebPorts/tree/angr

## Status

Verified in the browser (details in [`docs/testing-results.md`](docs/testing-results.md)):

- Boots in a Web Worker, imports angr 9.2.99 from 37 pinned local wheels (23.6 MiB) plus Pyodide packages, and loads the bundled `crackme` ELF by default.
- **Disassembly** via Capstone 5.0 (WebAssembly) with x86-64 operand decoding, function/string/branch reference links and block annotations.
- **Decompiler** via angr's AIL decompiler; output for `main` matches native angr 9.2.99 line for line (15 lines, 274 characters).
- **CFGFast** call graph, function list, strings, hex view and reference jumps.
- **Symbolic execution**: angr explores `verify(argv[1])` with an 8-byte symbolic, printable-ASCII buffer and z3 (WebAssembly) finds a key such as `!bCyf"*_` in about 2.3 s. The native `crackme` binary prints `OK` for that key.
- **Python console** with shared `p`, `proj`, `cfg`, `angr` and `claripy` objects.
- **Open binary** (file picker or drag and drop): a real stripped 27 KiB ELF (`/usr/bin/true`) loaded in 2.66 s and produced 215 functions, 221 call edges, 867 basic blocks and 111 strings; invalid files fail with a clear error and keep the previous project.
- **Not available:** Unicorn-based concrete execution/unconstrained symbolic execution (the optional `angr_native.so` is omitted), angr-management's Qt UI and debugger, and a few optional analysis plugins. See [`docs/known-limitations.md`](docs/known-limitations.md).

## Quick start

```bash
node server.mjs
# open http://127.0.0.1:3003/
```

Serve over HTTP (not `file://`). The Python wheels are stored in `web/wheels/` and served locally; the Pyodide runtime itself is loaded from the jsDelivr CDN (`https://cdn.jsdelivr.net/pyodide/v314.0.8/full/`), so the browser needs network access on first load. The first boot takes roughly 5-15 s depending on the connection and CPU; after that the sample `crackme` is loaded and analysed in well under a second.

## Tests

```bash
cd tests
npm install                      # installs pyodide 314.0.8 and playwright (devDependency)
npm test                         # engine regression test (Node + Pyodide, 10 checks, ~12 s)
npx playwright install chromium  # once: downloads the browser binary
npm run test:browser             # browser smoke test (Playwright + Chromium)
```

`tests/runner.test.mjs` runs the same `web/py/angr_runner.py` and wheel set that the browser loads and asserts values cross-checked against native angr 9.2.99. `tests/browser-smoke.mjs` drives the real page (boot, all six views, symbolic execution, console); set `SITE_URL=https://...` to test a deployment instead of starting `server.mjs`. In the cloud workspace used for this port the downloaded Playwright Chromium binary could not start because the sandbox lacks `libglib-2.0.so.0`; the browser checks were executed in the cloud preview Chromium browser instead (see `docs/testing-results.md`).

## Rebuild from upstream

Requirements: Python 3.10+, Emscripten SDK 5.0.x (`emcc` on `PATH`, `EMCC=/path/to/emcc`, or installed at `/tmp/tools/emsdk` / `~/emsdk`), network access.

```bash
scripts/build_all.sh
```

The script runs three steps:

1. `scripts/build_pyvex_wasm.py` - builds pyvex 9.2.99 as an Emscripten side module (`build/wasm/libpyvex.so`, 3.28 MB, 1260 exported symbols, list in `scripts/pyvex_exports.txt`).
2. `scripts/build_capstone_wasm.py` - builds Capstone 5.0.0.post1 as an Emscripten side module (`build/wasm/libcapstone.so`, 5.28 MB, 7 architectures: x86, ARM, AArch64, MIPS, PowerPC, SystemZ, RISC-V; 20 exported `cs_*` functions).
3. `scripts/build_python_wheels.py` - downloads the pinned pure-Python wheels from PyPI (sha256 lock file `scripts/packages.lock.json`), repacks angr/pyvex/capstone, builds `CppHeaderParser`, `mulpyplexer` and a pure-Python `psutil` shim, and writes `web/wheels/*.whl` plus `web/wheels/packages.json`.

Then package and serve:

```bash
python3 scripts/package_site.py   # web/ + docs/ -> site/assets/ (for Freebuff Sites)
node server.mjs
```

See [`docs/build-and-deploy.md`](docs/build-and-deploy.md) for the GitHub Actions artifact sync and deployment steps.

## How it works

1. **Runtime:** `web/js/worker.js` is a module Web Worker. It loads Pyodide 314.0.8, writes the 37 wheels from `web/wheels/` into the Pyodide filesystem, loads Pyodide's own packages (`micropip`, `cffi`, `numpy`, `protobuf`, `bitstring`), installs the wheels with `micropip.install(urls, deps=False)` and imports `angr_runner`.
2. **Python runner:** `web/py/angr_runner.py` owns one angr `Project` and exposes JSON-returning functions used by the UI: `load_path`, `run_cfg`, `get_function`, `decompile_func`, `get_hex`, `symexec_func`, `run_python`. No PyProxy objects cross the worker boundary.
3. **WebAssembly side modules:** angr's `pyvex` and `capstone` Python bindings call `libpyvex.so` and `libcapstone.so` through `ctypes`. Both libraries are rebuilt with Emscripten (`-sSIDE_MODULE=2 -fwasm-exceptions -sSUPPORT_LONGJMP=wasm`) and loaded inside Pyodide by `cffi`/`ctypes`. The capstone Python loader is patched to drop `distutils`/`pkg_resources`; pyvex's `_locate_lib` is patched to look in its wheel directory first.
4. **Wasm-compatible pins:** `pycparser==2.22` (Pyodide's lock ships 3.0, which breaks angr 9.2.99), `bitstring` 4.4.0 + `bitarray` from the Pyodide lock, `protobuf` 7.34.1, `numpy` 2.4.6, `cffi` 2.0.0, `z3-solver==5.3.3.0` (wasm32 wheel). angr's `misc/weakpatch.py` is replaced with a no-op because CPython 3.14 removed `weakref._IterationGuard`. `psutil` is a tiny pure-Python shim (`psutil-5.9.8+wasm.1`) that only provides `virtual_memory().total/available` for angr's memory watcher.
5. **Unicorn:** `unicorn` is not shipped and `angr/lib/angr_native.so` is removed from the angr wheel. angr treats Unicorn as optional and continues without it.
6. **Front end:** `web/index.html`, `web/css/app.css` and `web/js/app.js` implement the workbench. Screenshots are in `docs/screenshots/`.
7. **Hosting:** `site/worker.js` serves the static build on Freebuff Sites with HTTP Range support, cache headers and a `/healthz` endpoint; `sites-manifest.json` is the deploy manifest.

## Repository layout

```text
web/                  deployable static site
  index.html          application shell
  css/app.css         dark angr-management-inspired theme
  js/app.js           UI logic (views, call graph canvas, console, RPC)
  js/worker.js        Web Worker: Pyodide boot + command dispatch
  py/angr_runner.py   Python API executed inside Pyodide
  wheels/             37 pinned wheels + packages.json manifest
  assets/             original angr images, fonts and license texts
  samples/crackme     compiled test binary (source in testdata/crackme.c)
scripts/              build, packaging and artifact-sync scripts
tests/                Node/Pyodide regression test + Playwright browser smoke test
site/                 Freebuff Sites worker, site id; site/assets/ is generated
sites-manifest.json   Freebuff Sites manifest
docs/                 reports, limitations and screenshots
testdata/crackme.c    sample program (djb2-xor checksum crackme)
server.mjs            local static server (PORT=3003 by default)
build/                native build intermediates (git-ignored)
```

## Documentation

- [Technical report](docs/technical-report.md) - source investigation, architecture, dependencies, build details
- [Porting strategy and tool research](docs/porting-strategy.md) - options compared, tools evaluated, decisions
- [Feature compatibility report](docs/feature-compatibility.md) - what works and what does not
- [Testing results](docs/testing-results.md) - browser, deployed-site and regression test evidence
- [Known limitations](docs/known-limitations.md)
- [Asset license and attribution report](docs/asset-license-report.md)
- [Asset inventory](docs/asset-inventory.md)
- [Build and deployment guide](docs/build-and-deploy.md)

## Licensing

- angr 9.2.99, angr-management assets and the angr/angr-management logos: BSD 2-Clause (see `web/assets/licenses/LICENSE-angr.txt` and `LICENSE-angr-management.txt`).
- Source Code Pro fonts: SIL Open Font License 1.1 (`web/assets/licenses/LICENSE-SourceCodePro.txt`), redistributed unmodified.
- pyvex 9.2.99: **GPL-2.0** (the wheel ships the GNU GPL v2 license text; VEX IR is GPL-2.0). The wheel is repacked with the WebAssembly side module; corresponding source is upstream pyvex 9.2.99 plus `scripts/build_pyvex_wasm.py`. Redistributors must comply with GPL-2.0 for pyvex (keep the license text and provide corresponding source).
- Capstone 5.0.0.post1: BSD 3-Clause; z3-solver 5.3.3.0: MIT; nampa 0.1.1: LGPL (per wheel metadata); other wheels retain their upstream licenses and metadata (some wheels have no license file; see the report).
- The sample `crackme` binary is built from `testdata/crackme.c`, written for this port as a test fixture.

See [`docs/asset-license-report.md`](docs/asset-license-report.md) for the full report.
