# Technical report — angr 9.2.99 web port

## 1. Source investigation

**Upstream project:** [angr/angr](https://github.com/angr/angr), released on PyPI as `angr==9.2.99` (the release used here). angr is a Python binary analysis framework: it loads executables, lifts machine code to VEX IR, builds control-flow graphs, performs data-flow and symbolic execution, and includes an AIL-based decompiler. It is a **library**, not a desktop application. The desktop GUI most people associate with angr is the separate [angr-management](https://github.com/angr/angr-management) project, written with PySide6/Qt. angr-management was used here as the visual reference and as the source of the original logo/icon/font assets, but its Qt UI is not ported.

### Languages and native components

| Component | Language | Notes |
| --- | --- | --- |
| angr, claripy, cle, ailment, archinfo | Python | Pure Python packages from the angr 9.2.99 release |
| pyvex | C + Python bindings | `pyvex/lib/libpyvex.so` is built from VEX (C); the Python package loads it with `ctypes` |
| Capstone | C + Python bindings | `capstone/lib/libcapstone.so` loaded with `ctypes` |
| z3 | C++ | Consumed through `z3-solver`, which publishes a WebAssembly (pyemscripten wasm32) wheel |
| Unicorn (optional) | C | `angr/lib/angr_native.so` is an optional helper for the Unicorn engine |
| angr-management UI | Python + Qt | Not ported; only its image/icon/font assets are reused |

### Build systems and dependencies

- angr and its sibling packages are built with `setuptools` and published as wheels on PyPI. The 9.2.99 wheels are pure Python except for the optional `angr_native.so` helper inside the angr wheel.
- pyvex ships an sdist that compiles `libpyvex.so` with a Makefile/compiler and bundles it in the wheel.
- capstone-python ships platform wheels containing `libcapstone.so`.
- The web port does **not** build angr from source. It uses the official 9.2.99 release artifacts and repacks only the parts that must change for WebAssembly (native libraries and a handful of Python compatibility fixes).

### Platform-specific APIs found

| API / dependency | Used by | WebAssembly status | Handling in this port |
| --- | --- | --- | --- |
| `ctypes` / `cffi` loading `.so` shared objects | pyvex, capstone, angr | Works in Pyodide for Emscripten *side modules* | `libpyvex.so` and `libcapstone.so` rebuilt with Emscripten as side modules; loaded through Pyodide's dynamic linker |
| Native x86-64 `angr_native.so` (Unicorn) | angr Unicorn engine | Not built for wasm32 | Omitted; Unicorn is optional in angr and angr's import handles its absence |
| `psutil` | angr `misc/memory_watcher.py` | Not available as wasm wheel | Replaced by a tiny pure-Python shim (`virtual_memory().total/available` from `os.sysconf`/Pyodide memory info) |
| `weakref._IterationGuard` | angr `misc/weakpatch.py` | Removed in CPython 3.14 | `weakpatch.py` replaced with a no-op in the repacked angr wheel |
| `distutils` / `pkg_resources` | capstone Python loader | Removed in modern Python | Capstone loader patched to use `importlib`/plain paths |
| `mmap`, `os`, `hashlib`, `struct`, `ctypes` | cle, angr | Provided by Pyodide or emulated on MEMFS | Files are written into the in-memory filesystem (`/work/`) before loading |
| Threading / multiprocessing / subprocess | angr internals | Not available in the Pyodide main worker | Not required for CFGFast, decompiler or symbolic execution on sample-sized binaries |
| `distutils`-era `setup.py` | build-time only | Not needed at runtime | Wheels prebuilt |

### Graphics, audio, input, networking, storage

- angr itself has no graphics, audio, networking or persistent storage. Its inputs are binary files and Python code; its outputs are Python objects.
- The port therefore uses standard browser APIs: a module Web Worker (`web/js/worker.js`), `fetch` for wheels/runner and the Pyodide CDN, `<input type="file">` plus drag-and-drop for binaries, a 2D canvas for the call graph, and DOM/CSS for all panels. There is no server-side storage or network protocol; everything runs client-side.
- User preferences/history are kept in memory only (no localStorage persistence was added).

### Asset formats encountered

- angr's own wheel contains no raster images, audio, video or 3D data.
- angr-management's resources include PNG icons/splash images, ICO and SVG icons, and bundled Source Code Pro TTF fonts. The PNG/ICO/SVG files are already web-compatible and were copied unchanged; the TTF fonts are loaded directly with `@font-face` (no conversion needed).
- Decompiled pseudocode, disassembly, strings, JSON and the sample ELF are plain text/binary formats handled by angr or the browser directly.

### Existing web ports and similar projects

- No official browser port of angr or angr-management exists. angr-management is Qt-based and has no web build; Pyodide cannot load PySide6.
- angr's core analyses are already headless, so a Python runtime in the browser plus wasm builds of the native libraries is sufficient to run the real engine.
- Other browser ports in the same repository family (Ghidra on CheerpJ, Rizin on CheerpJ, etc.) use JVM/JS runtimes; none of them helps run CPython + C extensions, so they were reviewed for deployment structure only.

## 2. Architecture of the port

```text
Main thread (web/js/app.js)
  ├─ boot screen, panels, tabs, call graph canvas, console, log
  └─ RPC via Worker postMessage  ──►  Web Worker (web/js/worker.js)
                                         ├─ Pyodide 314.0.8 (CPython 3.14, Emscripten 5.0.3)
                                         ├─ web/wheels/*.whl (37 wheels, 23.6 MiB)
                                         ├─ web/py/angr_runner.py (JSON API)
                                         └─ angr 9.2.99 + claripy + cle + pyvex + capstone + z3
                                               ├─ libpyvex.so   (wasm side module, 3.28 MB)
                                               └─ libcapstone.so (wasm side module, 5.28 MB)
```

The worker answers six commands and streams progress messages:

| Command | Runner function | Result |
| --- | --- | --- |
| `init` | install wheels, `angr_runner.setup()` | versions (angr 9.2.99, claripy, capstone 5.0, …) |
| `load` | `load_path(path, display_name)` | file metadata, arch, entry, sections, imports, symbols, strings |
| `cfg` | `run_cfg()` | function list, call graph (nodes/edges), stats |
| `function` | `get_function(addr)` | basic blocks and instructions with Capstone details and decoded references |
| `decompile` | `decompile_func(addr)` | AIL decompiler output as C |
| `hex` | `get_hex(addr, length)` | bytes + ASCII for the hex view |
| `symexec` | `symexec_func(addr, arg_bytes, nonzero, printable, max_steps)` | solution bytes, return value, steps, timing |
| `python` | `run_python(code)` | captured stdout/stderr shared namespace |

### Front-end features

- **Function sidebar** with address, name, size and `lib` tag for PLT/simprocedure/library functions, filter box.
- **Binary bar**: filename, architecture, endianness, PIE flag, entry point, base, size, function count, call edges, string count, CFG time, SHA-256.
- **Disassembly**: Capstone-rendered blocks and instructions with address, bytes (truncated to 8 bytes with full value in the tooltip), mnemonic colouring, operands, comments and clickable references to functions, strings and local blocks.
- **Decompiler**: angr's `Decompiler` (AIL) output with lightweight C syntax highlighting and a footer listing decompile time and line count.
- **Hex**: aligned 16-byte rows with ASCII column, address input, previous/next page buttons, selected byte highlighting; jumping to a string selects that byte.
- **Strings**: clean strings list from string-bearing sections; filter; click a row to open it in the hex view.
- **Call graph**: canvas rendering with layered layout (SCC-safe longest-path layering, barycentric ordering, wide layers wrapped into rows), pan/zoom, fit/centre buttons, single click to select, double click to open disassembly, highlighted incoming/outgoing edges for the selected function.
- **Symbolic execution**: form with function selector, symbolic argument length, printable-ASCII and non-zero per-byte constraints, generated equivalent angr script, live log, and solution card (hex, ASCII, return value, steps, timing).
- **Python console**: shared `p`, `proj`, `cfg`, `angr`, `claripy`; presets; multiline input; stdout/stderr capture; command history.
- **Log dock**: timestamped entries for runtime, cle, CFG, decompile, symexec and job completion, with collapsible dock.
- **Responsive layout** for narrow viewports (tested at 500×631 in the preview panel and at 1440×900 desktop size).

## 3. Build pipeline

### 3.1 pyvex (`scripts/build_pyvex_wasm.py`)

- Downloads the `pyvex==9.2.99` sdist (cached in `build/cache`), builds VEX C sources with Emscripten `-O2 -fPIC -fwasm-exceptions`.
- Links with `-sSIDE_MODULE=2` and an explicit export list (`scripts/pyvex_exports.txt`, 1260 symbols) so only the C API used by pyvex's Python bindings is exported.
- Applies two small wasm32 patches to the pyvex Python package (path lookup of `libpyvex.so` and 32-bit-pointer-safe handling), documented in the script.
- Output: `build/wasm/libpyvex.so` (3,278,137 bytes), later packed into `web/wheels/pyvex-9.2.99-py3-none-any.whl`.

### 3.2 Capstone (`scripts/build_capstone_wasm.py`)

- Downloads the Capstone 5.0.0.post1 source tree and compiles only the architectures angr/archinfo need: X86, ARM, AArch64, MIPS, PowerPC, SystemZ and RISC-V (40 C sources).
- Defines are `CAPSTONE_HAS_<ARCH>` (not `_SUPPORT`); SystemZ sources live in `arch/SystemZ` with `CAPSTONE_HAS_SYSZ`; a source-path bug for SystemZ was fixed in the script.
- Links as a side module with 20 exported `cs_*` functions (`build/wasm/capstone_exports.txt`).
- The Python `capstone` wheel is repacked with the wasm `libcapstone.so`; `capstone/__init__.py` is patched to load it without `distutils`/`pkg_resources`.
- Output: `build/wasm/libcapstone.so` (5,279,608 bytes) inside `web/wheels/capstone-5.0.0.post1-py3-none-any.whl`.

### 3.3 Python wheels (`scripts/build_python_wheels.py`)

- 37 wheels total, 24,715,653 bytes (23.6 MiB) as recorded in `web/wheels/packages.json`:
  - angr family 9.2.99: angr, claripy, cle, pyvex, ailment, archinfo;
  - capstone 5.0.0.post1 (repacked), z3-solver 5.3.3.0 wasm wheel;
  - dependencies: networkx 3.4.2, sympy 1.13.3, mpmath 1.3.0, pycparser 2.22, CppHeaderParser 2.7.4, mulpyplexer 0.09, pefile, pyelftools, dpkt, pydot, pyformlang, nampa, sortedcontainers, bitarray/bitstring handling, pygments, rich, markdown-it-py, mdurl, gitpython, gitdb, smmap, future, decorator, cachetools, plumbum, itanium_demangler, unique_log_filter, rpyc, psutil shim.
- Pyodide's own distribution supplies `micropip`, `cffi` 2.0.0, `numpy` 2.4.6, `protobuf` 7.34.1 and `bitstring` 4.4.0 dependencies (`bitarray`); these are loaded with `pyodide.loadPackage()` and are not duplicated in `web/wheels/`.
- Repacked wheels use version suffixes +wasm or plain `py3-none-any` as needed so micropip installs them without resolution.
- `scripts/packages.lock.json` records the SHA-256 of every downloaded source/wheel for reproducible rebuilds.
- License note: the angr family is BSD-2-Clause except **pyvex 9.2.99, which is GPL-2.0** (its wheel contains the GNU GPL v2 text); **nampa 0.1.1 is LGPL** per its wheel metadata. See `docs/asset-license-report.md` for the per-wheel report and redistribution obligations.

Key compatibility fixes:

| Fix | Reason |
| --- | --- |
| `pycparser==2.22` override | Pyodide's lock resolves pycparser 3.0, which angr 9.2.99 cannot parse |
| `bitstring` 4.4.0 + `bitarray` | angr 9.2.99 requires `bitstring < 5` |
| `weakpatch.py` no-op | CPython 3.14 removed `weakref._IterationGuard` |
| `psutil-5.9.8+wasm.1` shim | angr imports psutil at import time; only `memory_watcher.py` calls `virtual_memory()` |
| removed `angr_native.so`, no `unicorn` wheel | Unicorn has no wasm build; angr handles `ImportError` |
| pyvex `_locate_lib` patch | look for `libpyvex.so` inside the wheel directory first |
| capstone loader patch | remove `distutils`/`pkg_resources` imports and load the side module |

## 4. Performance observations

Measured in the cloud Chromium preview browser and in Node + Pyodide (same wasm wheel set):

| Operation | Result |
| --- | --- |
| Import angr in Node + Pyodide after wheel install | ~8 s (cold, including fetching Pyodide packages) |
| Browser boot (CDN + 23.6 MiB wheels + import) | roughly 5-15 s cold depending on cache/network; boot screen shows progress |
| Load `crackme` with cle | 0.028-0.073 s |
| CFGFast (normalize=True) on `crackme` | 0.12-0.16 s (24 functions, 17 edges, 49 blocks, 13 strings) |
| Decompile `main` | ~0.5 s (15 lines, 274 chars) |
| Symbolic execution of `verify` (8 bytes, printable) | ~2.3-2.4 s (13 steps, 1 found state, z3 wasm) |
| Load + CFGFast on stripped `/usr/bin/true` (27 KiB) | 2.66 s total (215 functions, 221 call edges, 867 blocks, 111 strings) |
| Python console one-liner | well under 0.1 s once booted |

## 5. Files added versus upstream

- `web/py/angr_runner.py`, `web/js/worker.js`, `web/js/app.js`, `web/css/app.css`, `web/index.html` - new workbench and runner.
- `scripts/*` - wasm builds, wheel repacking, packaging, artifact sync, psutil shim.
- `site/*`, `sites-manifest.json`, `server.mjs` - deployment and local serving.
- `tests/*` - regression tests.
- `docs/*` - reports and screenshots.
- Repacked wheels in `web/wheels/` (original upstream wheels with the patches listed above).

No angr Python analysis code was rewritten; the engine doing the work is the unmodified angr 9.2.99 release logic running on CPython 3.14 in WebAssembly.
