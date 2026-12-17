# Porting strategy and tool research

## 1. Goal and constraints

The goal is to run the real angr binary analysis engine in a modern browser, not a reimplementation. angr 9.2.99 is Python with three native dependencies that matter at runtime:

1. **z3** - SMT solver used by claripy for symbolic execution.
2. **pyvex** - C library lifting machine code to VEX IR, loaded through ctypes.
3. **Capstone** - C disassembler used by angr/archinfo for instruction detail, loaded through ctypes.

There is also an optional Unicorn helper (`angr/lib/angr_native.so`) used by angr's Unicorn engine, and a lightweight `psutil` import.

Any approach must run CPython 3.14-compatible angr code, load wasm builds of the native libraries (or substitute them), and expose the results in a UI that feels like angr-management.

## 2. Approaches considered

| Approach | Description | Verdict |
| --- | --- | --- |
| **A. Direct compilation** | Compile angr (Python) to WebAssembly | Not viable: angr is Python and depends on CPython C-API packages; no maintained Python-to-wasm compiler supports this stack |
| **B. Compatibility layer** | Port angr's algorithms to JavaScript/TypeScript | Rejected: would be a rewrite, not a port, and would lose angr's decompiler, claripy and analysis passes |
| **C. Existing runtime** | Run Python in the browser via Pyodide/PyScript/Brython/Transcrypt/MicroPython | Chosen in combination with D/E: Pyodide runs CPython 3.14 with native Emscripten side modules and wasm wheels |
| **D. Hybrid port** | Pyodide for Python, Emscripten for pyvex/Capstone, wasm z3 wheel, small JS workbench | **Chosen** |
| **E. Partial rewrite** | Replace only what cannot run (psutil, Unicorn path, weakref shim) with small shims | **Chosen** for psutil and CPython 3.14 tweaks; Unicorn is omitted because angr makes it optional |
| **F. Engine/project recovery** | Recover a Unity/Unreal/etc. project | Not applicable (angr is a Python library, no game engine or asset bundles) |

## 3. Tools investigated

### Python-in-the-browser runtimes

- **Pyodide 314.0.8** (chosen): CPython 3.14 compiled with Emscripten 5.0.3; includes `micropip`, `cffi`, `numpy`, `protobuf`, `bitstring`; supports loading Emscripten side modules (`-sSIDE_MODULE=2`) through ctypes/cffi, which is essential for pyvex and Capstone; supports asyncio, `await micropip.install`, in-memory FS and Web Workers. Matches the Emscripten ABI used to build our side modules.
- **PyScript**: a UI wrapper around Pyodide; adds no capability needed here and makes worker/loading control less direct. Pyodide is used directly instead.
- **Brython / Transcrypt**: JavaScript-based Python implementations without CPython C-API or native extension support; cannot run claripy/z3 or ctypes libraries.
- **MicroPython (wasm)**: too small a runtime; no ctypes, no z3 wheel, no angr compatibility.
- **Cheerp / CheerpJ**: Cheerp (C++ to wasm/JS) is not for Python; CheerpJ is for JVM applications. Not applicable.

### Native compilation

- **Emscripten 5.0.3** (chosen): builds pyvex and Capstone as wasm side modules with `-sSIDE_MODULE=2`, `-fwasm-exceptions`, `-sSUPPORT_LONGJMP=wasm`, `-O2`. These flags match Pyodide's CPython build so exceptions and longjmp work across module boundaries.
- **LLVM/Clang**: used underneath Emscripten; no separate toolchain needed.
- **Binaryen / WABT**: not driven directly; Emscripten uses Binaryen's wasm-opt internally. No manual wasm post-processing was needed. Debugging used plain `wasm-objdump`-style inspection only if needed; export lists are maintained in `scripts/pyvex_exports.txt` and `scripts/capstone_exports.txt` (written into `build/wasm/`).
- **WASI SDK / wasi-libc**: not viable for these libraries because Pyodide uses Emscripten's ABI and dynamic side modules, not WASI.
- **CMake**: not required; both libraries are built with direct `emcc` invocations driven by Python scripts, which keeps the build reproducible without an extra toolchain dependency.
- **SDL3 / raylib / Sokol**: irrelevant (no game rendering or audio).
- **ImageMagick / FFmpeg / Blender / glTF tools**: irrelevant; the only assets are PNG/ICO/SVG images and TTF fonts that are already browser-compatible and are used unchanged.

### angr release choice

- **angr 9.2.99** (chosen): final release line before newer angr versions pull in Rust-based `rustylib` components, which are not practical to compile for wasm32 through Pyodide in this environment. 9.2.99 contains the full AIL decompiler, CFGFast, SimProcedure library, claripy/z3 symbolic execution and supports Python 3.14 via its pure-Python wheels once the small compatibility patches above are applied.
- Newer angr/angr-management versions were not attempted; this is an honest scope limit and is listed in known limitations.

### Deployment and hosting tools

- **Freebuff Sites** (chosen for the live preview): static assets plus a tiny ES-module Worker (`site/worker.js`) for caching, Range support and `/healthz`. Static file limit 25 MiB per file is satisfied (largest wheel is 6.4 MiB; total site payload ~28 MiB).
- **GitHub** (branch `angr` in `AiWebPorts`): source, scripts, reports and tests are text files committed through the GitHub API; binary build outputs (wheels, assets, screenshots) are materialized into the branch by a GitHub Actions workflow (`sync-artifacts.yml`) from the deployed preview site.
- **Other static hosts** (GitHub Pages, Cloudflare Pages, Netlify, Vercel) work with the contents of `web/`; see `build-and-deploy.md`.

## 4. Chosen strategy in practice

1. Keep the original angr 9.2.99 engine untouched wherever possible; load it from patched wheels rather than rewriting analyses.
2. Rebuild only the native libraries that cannot run as-is: pyvex and Capstone → Emscripten side modules embedded in their wheels.
3. Use the official z3-solver WebAssembly wheel for SMT solving.
4. Replace the tiny unportable pieces (psutil, weakpatch, capstone loader) with minimal shims.
5. Drop Unicorn; document the loss of concrete execution/unconstrained symbolic execution.
6. Use a Web Worker so heavy Python work does not block the UI; stream progress messages to a boot screen and log.
7. Expose the engine through a compact JSON API in `web/py/angr_runner.py` and build a workbench UI inspired by angr-management, reusing its original logo/splash/icons/fonts.
8. Verify every feature in a real Chromium browser, cross-check numeric outputs against native angr 9.2.99, and automate both the engine-level and browser-level checks.
