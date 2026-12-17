# Technical report — binwalk 3.1.1 browser port

## 1. Source investigation

| Item | Finding |
|---|---|
| Upstream | https://github.com/ReFirmLabs/binwalk |
| Pinned commit | `26713972e3f9f52dc37d4a421c4554b0bd9e82ef` (Cargo version `3.1.1`) |
| License | MIT (`Copyright (c) 2024 devttys0`) |
| Language | Rust, edition 2024 — 229 `.rs` files, 23,407 lines under `src/` |
| Build system | Cargo (`Cargo.toml` + `Cargo.lock`), release profile with LTO |
| Binary type | Command-line firmware analysis tool (no GUI, no engine/rendering framework) |
| Resolved crates | 138 in the full graph; **87** linked in the `wasm32-wasip1` normal dependency graph |
| Original assets | No textures, models, audio, fonts or levels. Assets are CLI text output, a signature database defined in Rust code, PNG charts generated at runtime (upstream via `plotly`), and upstream test inputs |

### 1.1 What the application does

Binwalk scans a binary file for embedded file signatures (`src/signatures/`, 111 signatures /
251 magic patterns), extracts recognised formats with built-in Rust extractors
(`src/extractors/`, 40 built-in) or external command-line utilities (32 signatures across
19 utilities such as `7zz`, `sasquatch`, `unyaffs`, `tar`), can recurse into extracted files
(`-M`), carve data (`-c`), write a JSON log (`-l`), and graph byte entropy (`-E`).

### 1.2 Platform-specific APIs found

| API area | Upstream usage | Port impact |
|---|---|---|
| Filesystem | `std::fs`, symlinks, permissions (`make_executable`), directory walks (`walkdir`) | WASI preopened directory gives full file semantics in memory; symlinks/permissions emulated where WASI lacks them |
| Threads | `threadpool` + `std::sync::mpsc`; worker count from `available_parallelism()` | No threads in browser Wasm; threaded loop replaced by an in-process `ThreadPool` shim under `cfg(target_family = "wasm")` |
| Subprocesses | `std::process::Command` for external extractors | Not available in WASI preview 1; spawn fails with `Unsupported` and is reported per-extraction (`success: false`, extractor `""`) |
| Entropy rendering | `plotly` / Kaleido for HTML/PNG charts | Rewritten self-contained renderer in `src/entropy.rs` (no plotly, no browser) |
| Terminal / UI | `colored`, `termsize`, ANSI table printing | Works unchanged; `NO_COLOR=1` is set, output captured by the worker and rendered by the web UI |
| Time / randomness | `chrono`, `uuid`, `entropy` crate for byte entropy | Unchanged; WASI clock/RNG work in browser shim |
| Networking / input / audio / graphics | None in the original CLI | Not applicable; the browser UI is a new front-end over the same CLI engine |

### 1.3 Dependency notes

`Cargo.lock` pins all crates. `plotly` was removed, and `delink` (upstream Git dependency) is
vendored at `rust/vendor/delink` with `sha256` `default-features = false` so it does not pull a
Tokio runtime into the Wasm build. All other crates compile for `wasm32-wasip1` without
modification. License breakdown: 87 Wasm-linked crates are MIT/Apache-2.0/BSD/Zlib/BSL/Unlicense/
bzip2-1.0.6 plus one MPL-2.0 (`colored`, unmodified) — full table in `licenses/CRATE-LICENSES.md`.

## 2. Port architecture

```
┌──────────────────────── Browser page (index.html, styles.css, app.js) ─────────────────────┐
│  file picker / samples │ options (extract, carve, -M, -a, -y/-x, quiet, verbose, mode)      │
│  results: signature table │ extracted tree + previews │ entropy canvas/PNG │ downloads      │
└───────────────────────────────────────┬──────────────────────────────────────────────────────┘
                                        │ postMessage (args, input bytes, output dirs)
┌───────────────────────────────────────▼──────────────────────────────────────────────────────┐
│  Web Worker (worker.js)                                                                     │
│   • loads web/wasm/binwalk.wasm.gz, gunzips via DecompressionStream, WebAssembly.compile    │
│   • builds an in-memory PreopenDirectory tree for /work (input.bin + output dirs)           │
│   • runs WASI.start() with argv ["binwalk", …], captures stdout/stderr/exit code            │
│   • returns output files (extracted tree, carved files, log.json, entropy.json/png)         │
└───────────────────────────────────────┬──────────────────────────────────────────────────────┘
                                        │ wasi_snapshot_preview1
┌───────────────────────────────────────▼──────────────────────────────────────────────────────┐
│  Patched binwalk 3.1.1 (Rust → wasm32-wasip1, single WASI module, 2,521,832 B raw / 830,635 B gz)│
│  original 111 signatures, 251 patterns, 40 built-in extractors, CLI parser, JSON logger      │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Engine:** compiled directly from upstream Rust with only portability changes (no rewrite of
  signatures, structures, extractors or CLI parsing).
- **Runtime:** `@bjorn3/browser_wasi_shim` 0.4.2, a pure-JS WASI preview 1 implementation, bundled
  by esbuild 0.28.2 into one 29,169-byte ESM file. It runs in a Web Worker without COOP/COEP,
  SharedArrayBuffer or `crossOriginIsolated`.
- **Front-end:** a new static HTML/CSS/JS application (no framework, no external CDN) that mirrors
  the CLI's workflow: pick a file/sample → choose options → inspect table/JSON/raw/extracted
  files/entropy → download report artifacts.

## 3. Changes to upstream source

74 files are patched; `rust/patches/binwalk-wasm-3.1.1.patch` applies cleanly with `patch -p1`
to a pristine upstream checkout and reproduces `rust/` byte-for-byte.

| Area | Files | Change |
|---|---|---|
| Wasm threading | `src/main.rs` | `#[cfg(target_family = "wasm")] ThreadPool` runs each job synchronously; the existing queue/channel loop still drives recursive analysis. Because results are drained deterministically, recursive scans complete for every extracted file |
| 32-bit portability | `src/structures/common.rs` + 66 structure/signature files | `parse()` returns `HashMap<String, u64>`; explicit casts make `usize`-sensitive arithmetic correct on 32-bit `wasm32-wasip1` |
| Filesystem portability | `src/binwalk.rs`, `src/extractors/common.rs` | `make_executable` returns `true` on Wasm (no chmod); symlinks fall back to copying the target when symlink creation is unavailable; Android sparse allocation capped at 16 MiB on 32-bit targets |
| Entropy renderer | `src/entropy.rs` | Replaced plotly/Kaleido with a self-contained renderer: same Shannon entropy blocks, same JSON shape `[{"Entropy":{"file":…,"blocks":[{"start","end","entropy"}]}}]`, and a 1024×512 RGB PNG drawn with a built-in 5×7 bitmap font (axes, ticks, labels, vertical title). Uses `miniz_oxide` + `crc32-v2` |
| Dependencies | `Cargo.toml`, `Cargo.lock` | Remove `plotly`; vendor `delink` at `rust/vendor/delink` and disable its `sha256` default features |
| Signatures list | `src/signatures/mod.rs` | Small compile fixes for Wasm target |

`src/binwalk.rs` also includes the extraction-symlink setup tweaks so the in-memory WASI
filesystem can carve/extract into pre-created output directories.

## 4. Assets and data

There are no graphical, audio or 3D assets in binwalk. Port-created assets are the favicon,
the web UI's inline icons, the entropy bitmap font, the generated demo firmware sample and the
WASI shim bundle. The 10 other samples are unmodified upstream test inputs (MIT). Details and
hashes are in `docs/asset-inventory.md`.

## 5. Outputs preserved

- Signature table text (banner, decimal/hex offset, description, stats line) — normalized only
  for file path, timing and ANSI colour.
- JSON log (`-l`) — same `[{"Analysis":{"file_map":[…],"extractions":{…}}}]` schema, same UUIDs
  per signature, same fields including `extraction_declined`, `do_not_recurse`, `output_directory`.
- Extracted files and carved `.raw` files — byte-identical to native for every built-in extractor.
- Entropy JSON blocks — identical; entropy PNG — **byte-identical** to the native build of the
  same patched renderer (verified in the parity suite).
