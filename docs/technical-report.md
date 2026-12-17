# Technical report

## 1. Source investigation

### 1.1 Upstream project

- Repository: <https://github.com/avast/retdec>
- Version used: tag `v5.0`, commit
  `53e55b4b26e9b843787f0e06d867441e32b1604e` ("Preparation for release v5.0").
- License: MIT, Copyright (c) 2017 Avast Software (`LICENSE`).
- Application type: command-line decompiler. Upstream has no GUI, no game
  engine, no graphics, audio, input, or networking layer.

### 1.2 Languages and build system

A scan of the v5.0 source tree found:

| Kind | Count / notes |
| --- | --- |
| C++ | 1064 `.cpp`, 1118 `.h`, 12 `.hpp` — engine and libraries |
| C | 7 `.c` — small helpers and bundled dependencies |
| CMake | 45 `CMakeLists.txt` / `.cmake` files — build system |
| Python | 40 `.py` files — build/install/helper scripts |
| YARA | 33 `.yara` rule files — compiler/packer/signsrch signatures |
| Shell | 15 `.sh` files |
| Data | 1393 `.ord` ordinal tables, JSON configs/type databases |
| Docs | Markdown, text, PDF papers in `publications/` |

The build system is CMake with Ninja or Make. Upstream downloads and builds
dependencies through CMake (`cmake/deps.cmake`, `deps/`): an Avast LLVM 8 fork,
Capstone, YARA, OpenSSL, authenticode-parser, pelib, tlsh, stb, tinyxml2,
rapidjson, elfio, whereami, and others.

### 1.3 Engine and pipeline

RetDec is a custom decompiler pipeline, not a third-party engine:

1. `fileformat` / `loader` detect and parse the input (ELF, PE, Mach-O, COFF,
   Intel HEX, raw binary, archives) and extract sections, imports, symbols,
   relocations, debug info, and optional PDB data.
2. `bin2llvmir` uses Capstone to disassemble instructions and translates them
   into LLVM 8 IR, then runs LLVM optimization passes.
3. `llvmir2hll` converts LLVM IR into a high-level intermediate
   representation and applies decompiler optimizations.
4. The backend emits C source or JSON (`plain`, `json`, `json-human`), plus
   optional LLVM IR (`.ll`), bitcode (`.bc`), disassembly (`.dsm`), config JSON,
   CFG/CG Graphviz files, and unpacked/extracted files.
5. `retdec-decompiler` is the CLI entry point (`main` in
   `src/retdec-decompiler/retdec-decompiler.cpp`).

### 1.4 Platform-specific APIs found

| Area | Upstream usage | WebAssembly impact |
| --- | --- | --- |
| Process/threads | `std::thread` / `std::packaged_task` for `--timeout` | Browser Wasm has no pthreads in this build; timeout handled by Worker termination. |
| Memory limits | `getrlimit`/`setrlimit`, `/proc/meminfo`, `sysconf` | Patched to no-ops on Emscripten; Wasm heap limit is used instead. |
| Filesystem | POSIX paths, `statvfs`, `whereami` binary path detection | Emscripten MEMFS; binary path patched to `/retdec/bin/retdec-decompiler`; `statvfs` patched in LLVM. |
| Crypto | OpenSSL MD5/SHA-1/SHA-256 and X.509 parsing | Replaced by `engine/wasm/wasm_crypto.cpp`; certificate parsing disabled. |
| Authenticode | `authenticode-parser` for PE certificates | Disabled in wasm; PE certificate table is left intact but not parsed. |
| Dynamic loading/plugins | LLVM plugin/whole-archive linking | Static wasm link; no runtime plugins. |
| External tools | Separate RetDec CLI tools (fileinfo, unpacker, pat2yara, etc.) | Only `retdec-decompiler` is built; its unpacker library is linked in. |
| Networking | None in the decompiler | Not needed. |
| Graphics/audio/input | None (CLI only) | New browser UI handles file input and display. |
| Storage | Local filesystem | MEMFS inside the Worker; downloads via browser Blob URLs. |

### 1.5 Assets

Upstream has no textures, sprites, models, audio, fonts, or UI images. Its
runtime data assets are:

- `support/generic/types/*.json` — library type information.
- `support/yara_patterns/signsrch/*.yara` — crypto/signature rules.
- `support/yara_patterns/tools/**/*.yara` — compiler/packer/installer rules.
- `support/ordinals/**/*.ord` — WinAPI ordinal tables.
- `decompiler-config.json` — default decompiler configuration.
- Optional `retdec-support` archive with `generic/types` and the 1.09 GB
  `static-code` YARA database.

The upstream source tree contains no image, audio, video, font, or 3D assets.
The PDFs under `publications/` are papers and are not used by the application.

### 1.6 Existing ports and tools evaluated

- No official RetDec WebAssembly or browser port exists in the upstream
  repository; upstream ships CLI binaries only.
- **Emscripten** — chosen. It compiles the C++/LLVM code to wasm, provides
  MEMFS, and supports the `callMain` entry point needed to run the original
  `main()`.
- **Cheerp** — not chosen; the engine is native C++/LLVM, not Java or a
  browser-oriented C++ runtime target.
- **WASI SDK / wasi-libc** — not chosen; the browser UI needs synchronous
  MEMFS access, Worker integration, and Emscripten's JS runtime.
- **Binaryen / WABT** — not required directly; Emscripten's toolchain handles
  wasm emission and optimization. They remain useful for inspection.
- **CMake / Ninja / Clang/LLVM** — used for the native tablegen tool and the
  wasm build.
- **Existing desktop tools** — stock RetDec v5.0 Linux release is used as the
  test oracle; native `yarac` from YARA 4.2.0-rc1 compiles the original YARA
  rules.

## 2. Proposed and chosen porting strategy

The chosen approach is a **hybrid/direct port**:

- Compile the original RetDec v5.0 C++ engine and libraries to WebAssembly
  with Emscripten 7.0.5.
- Run the original `retdec-decompiler` `main()` through Emscripten's
  `callMain()` in a fresh Web Worker for each decompilation.
- Keep the original support data, converting it into a compact
  `support.tar.gz` that the Worker unpacks into MEMFS.
- Write a new static HTML/CSS/JS wrapper for file selection, options, logs,
  output tabs, downloads, timeout, and cancel. This is necessary because
  upstream has no GUI to preserve.

See [porting-strategy.md](porting-strategy.md) for the comparison of
approaches and implementation details.

## 3. Architecture

```
┌──────────────────────────── Browser main thread ────────────────────────────┐
│  web/index.html + styles.css + app.js                                       │
│  file picker / drag-drop / samples / options / tabs / downloads / timeout   │
└───────────────────────────────┬─────────────────────────────────────────────┘
                                │ postMessage(input, options)
                                ▼
┌──────────────────────────── Web Worker (one per run) ───────────────────────┐
│  web/worker.js + retdec-core.js + engine/retdec.js + engine/retdec.wasm     │
│                                                                             │
│  1. instantiate Emscripten module (createRetDec)                            │
│  2. fetch engine/support.tar.gz, gunzip via DecompressionStream,            │
│     unpack USTAR into MEMFS /retdec/share/retdec                            │
│  3. write input to /work/input.bin                                          │
│  4. callMain(retdec-decompiler CLI args)                                    │
│  5. read generated files from /work, post them back to the page             │
└─────────────────────────────────────────────────────────────────────────────┘
```

## 4. Build inputs and versions

| Component | Version / commit | Source |
| --- | --- | --- |
| RetDec | v5.0, `53e55b4b26e9b843787f0e06d867441e32b1604e` | `https://github.com/avast/retdec` |
| LLVM fork | `a776c2a976ef64d9cd84d7ee71d0e4a04aa117a1` (LLVM 8.0.0 fork, 2024-04-25) | `https://github.com/avast/llvm` |
| Capstone | 5.0-rc2 | `https://github.com/capstone-engine/capstone` |
| YARA | 4.2.0-rc1 | `https://github.com/VirusTotal/yara` |
| Emscripten | 7.0.5 | `https://github.com/emscripten-core/emsdk` |
| RetDec support data | `2019-03-08` | `https://github.com/avast/retdec-support/releases` |
| CMake | 3.30.9 (local/CI build) | PyPI |
| Ninja | current | PyPI/apt |
| Node.js | 22 (CI), 24 (local Emscripten toolchain) | — |

Note on LLVM: RetDec v5.0's `cmake/deps.cmake` pins
`avast/llvm@2a1f3d8a97241c6e91710be8f84cf3cf80c03390`. This port was built with
the newer `avast/llvm@a776c2a976ef64d9cd84d7ee71d0e4a04aa117a1` fork commit
(LLVM 8.0.0 plus later crash fixes). The regression tests compare the wasm
engine against the stock RetDec v5.0 Linux release and show byte-identical
primary outputs on the tested cases. The exact commit is pinned in
`engine/scripts/build-deps-wasm.sh` with its SHA-256.

## 5. Output parity

The Node regression suite compares wasm output with stock RetDec v5.0 output
for ELF x86-64 (`-O0` plain, `-O2` plain, `-O0` JSON), raw x86-64, raw ARM64,
selective decompilation, and invalid input. Primary outputs are byte-identical
to stock on all successful cases. The disassembly `.dsm` file differs only in
its timestamp line. Details are in [testing-results.md](testing-results.md).
