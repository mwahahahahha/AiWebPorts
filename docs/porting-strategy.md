# Porting strategy

## 1. Options considered

| Option | Description | Verdict |
|---|---|---|
| **A. Direct compilation** | Compile the Rust source to `wasm32-wasip1` with WASI SDK 35 and run it on a JS WASI shim in a Web Worker | **Chosen** — keeps all signatures, structures, extractors and CLI behaviour; only ~74 files need small portability edits |
| B. Compatibility layer / C. existing runtime | Run a Linux userland in the browser (e.g. v86, CheerpX, container-in-browser) to host a native Linux binwalk binary | Rejected: multi-megabyte runtime, slow boot, no benefit over a 0.83 MB Wasm module; external extractor binaries would still be missing |
| D. Hybrid port | Wasm engine + JS UI (chosen); Wasm modules of external tools | Chosen shape: Wasm engine + JS front-end. Porting 19 external CLI utilities to Wasm is out of scope; they are reported as unavailable |
| E. Partial rewrite | Rewrite binwalk in JavaScript | Rejected: would discard the original Rust signature/parser/extractor code (the application's core value) |
| F. Engine recovery | Not applicable — no game engine | — |

## 2. Why `wasm32-wasip1` + `browser_wasi_shim`

- **No Emscripten needed:** binwalk is pure Rust with `std::fs` and no C GUI/graphics stack.
  `wasm32-wasip1` gives a small, self-contained module (~2.5 MB raw, 0.83 MB gzip).
  `liblzma`, `bzip2`, `flate2`/`miniz_oxide` and `delink` all compile as pure Rust or pure-Wasm C.
- **No COOP/COEP or SharedArrayBuffer:** `@bjorn3/browser_wasi_shim` is pure JavaScript and runs
  in any worker. That keeps the app compatible with iframe embedding on the AiWebPorts main site
  (GitHub Pages-style hosting cannot send cross-origin isolation headers) and with static hosts.
- **Real WASI filesystem semantics:** `PreopenDirectory` gives binwalk a writable `/work`
  directory tree entirely in memory, so extraction, recursive extraction, carving and symlink
  emulation work with the original code paths.
- **Deterministic, no uploads:** every byte stays in the browser tab; outputs are returned to the
  page and offered as downloads.

## 3. Handling missing platform features

1. **Threads** — browser Wasm modules cannot spawn OS threads without shared memory and COOP/COEP.
   The `ThreadPool` shim in `src/main.rs` executes jobs synchronously on the calling thread while
   keeping the main loop, channel, and queued-file logic intact. The engine's output is the same
   deterministic result for every queued file; in fact the single-threaded path drains all worker
   messages, whereas native multithreaded binwalk can exit before draining the last recursive
   result (documented in `known-limitations.md`).
2. **External extractors** — WASI preview 1 cannot spawn processes. Signatures that rely on
   external tools are still detected with full descriptions; extraction records
   `success: false` (same as the native CLI when a tool is absent) and the UI labels the row
   `Needs <tool>`. Built-in extractors cover all 40 in-process formats.
3. **Entropy chart** — upstream's `plotly` + Kaleido path needs a headless browser/plotly runtime
   that cannot exist inside WASI. `src/entropy.rs` was rewritten with a pure-Rust PNG encoder and
   a 5×7 bitmap font. The entropy calculation and JSON blocks match native exactly, and the PNG
   is byte-identical to the native build of the same ported renderer. The chart layout is
   functionally equivalent (title, axes, ticks, grid, trace) but visually simplified compared to
   plotly's stock theme.
4. **32-bit pointer size** — `wasm32` has 32-bit `usize`. Parsers that stored/cast sizes as
   `usize` were updated to `u64` in `parse()` and cast explicitly; the Android sparse extractor
   caps preallocation at 16 MiB on 32-bit targets to avoid aborts on hostile inputs.
5. **Filesystem permissions/symlinks** — WASI has no chmod; `make_executable` succeeds without
   changing mode. Where symlink creation fails (e.g. Windows host builds), symlinks are emulated
   by copying the target file/directory.

## 4. Front-end design

The browser UI is a new, dependency-free static app tailored to binwalk's CLI workflow:

- **Single work area + sidebar:** upload/drop or sample gallery, extraction/carve/recursive
  options, include/exclude signature picker (loaded live via `binwalk -L`), entropy mode, and a
  command preview showing the equivalent `binwalk …` invocation.
- **Worker isolation:** scanning and extraction run in a dedicated module worker; cancelling
  terminates the worker and respawns it, so the page never blocks.
- **Results explorer:** signature table (decimal + hex offset, name, description, badges for
  extraction state / external tool requirement), extracted-file tree, and modal previews for
  text, hex and images parsed from the in-memory results.
- **Entropy view:** interactive canvas chart with hover details, stats (blocks, min/mean/max
  entropy) and the Rust-rendered PNG preview.
- **Downloads:** ZIP report (`report.txt`, `log.json`, extracted files), raw `log.json` and
  entropy JSON/PNG are built client-side; no network requests are made after the engine loads.

## 5. Build and delivery pipeline

- `scripts/build-wasm.sh` compiles `rust/` with Rust 1.100.1 + WASI SDK 35 and writes
  `web/wasm/binwalk.wasm.gz`.
- `scripts/build-shim.sh` re-bundles `web/vendor/wasi-shim.js` from pinned npm packages.
- `scripts/package-site.py` assembles `site/assets` (web app + docs + full source tarball).
- The published Freebuff site hosts the app and the source archive. GitHub Actions workflow
  `sync-artifacts.yml` pulls the archive into the `binwalk` branch; `build-binwalk-wasm.yml`
  rebuilds native + Wasm from source, applies the patch to a pristine upstream checkout, runs the
  differential parity suite, and refreshes the engine if the build differs.
