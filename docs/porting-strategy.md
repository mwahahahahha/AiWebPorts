# Porting strategy

## 1. Approaches compared

| Approach | Fit for RetDec | Decision |
| --- | --- | --- |
| A. Direct compilation | RetDec is C++17 with LLVM 8, Capstone, YARA, and CMake. Emscripten can compile all of it to wasm. | **Chosen as the base.** |
| B. Compatibility layer | Needed for POSIX memory limits, binary paths, OpenSSL, Authenticode, and threads. | **Used for the small missing pieces** (patches + `wasm_crypto.cpp`). |
| C. Existing runtime | No browser runtime runs native RetDec binaries. | Not applicable. |
| D. Hybrid port | Original C++ engine in wasm + JavaScript UI/Worker/filesystem wrapper. | **Chosen.** |
| E. Partial rewrite | Rewriting the decompiler would lose the original engine and parity. | Only the CLI wrapper/UI is new. |
| F. Engine/project recovery | RetDec is not a Unity/Unreal game; source is available. | Not applicable. |

## 2. What is original and what is new

### Original upstream code (compiled to wasm)

- `retdec-decompiler` `main()` and the full RetDec v5.0 decompiler pipeline.
- RetDec libraries: `fileformat`, `loader`, `bin2llvmir`, `llvmir2hll`,
  `capstone2llvmir`, `debugformat`, `pdbparser`, `pelib`, `yaracpp`,
  `unpacker`, `ar-extractor`, `macho-extractor`, `demangler`, `stacofin`,
  `rtti-finder`, `serdes`, `config`, `ctypes`, `ctypesparser`, `cpdetect`,
  `common`, `utils`, and the rest of the decompiler dependency graph.
- LLVM 8 fork libraries (20 static libraries), Capstone 5.0-rc2, YARA
  4.2.0-rc1, and RetDec's bundled dependencies (tlsh, stb, tinyxml2, etc.).
- Support data: type databases, YARA rules, ordinal tables, config, licenses.

### Small upstream patches (`engine/patches/apply_patches.py`)

| File | Change | Why |
| --- | --- | --- |
| `src/utils/binary_path.cpp` | Return `/retdec/bin/retdec-decompiler` and `/retdec/bin/` on Emscripten. | Upstream uses `whereami`/`/proc/self/exe`, which does not exist in MEMFS. |
| `src/utils/memory.cpp` | No-op memory limit functions on Emscripten. | `getrlimit`/`setrlimit` and `/proc/meminfo` are unavailable in the browser. |
| `src/utils/CMakeLists.txt` | Exclude `whereami.c` on wasm. | `whereami.c` has no Emscripten branch; binary path is patched directly. |
| `include/retdec/utils/string.h` | `WideCharType = char32_t` on wasm. | libc++ has no `std::char_traits<unsigned int>`. |
| `src/retdec-decompiler/retdec-decompiler.cpp` | Single-threaded timeout branch. | `std::thread` timeout cannot run in this wasm build; the Worker enforces timeout. |
| `src/retdec-decompiler/CMakeLists.txt` | Output name `retdec` on wasm. | Produces `retdec.js` + `retdec.wasm` for the web wrapper. |
| `src/llvmir2hll/evaluator/arithm_expr_evaluator.cpp` | Explicit template instantiations for `castConstPair<ConstBool/ConstInt/ConstFloat>`. | Clang/Emscripten otherwise emits undefined symbols for the template defined in the `.cpp`. |
| `src/fileformat/CMakeLists.txt` | Use `engine/wasm/wasm_crypto.cpp`; skip OpenSSL and authenticode-parser on wasm. | No OpenSSL in the browser build; hashes are implemented locally. |
| `src/fileformat/types/certificate_table/certificate.cpp` | Guard OpenSSL includes. | Compile without OpenSSL. |
| `src/fileformat/file_format/pe/pe_format.cpp` | Guard Authenticode code; `loadCertificates()` returns early on wasm. | No Authenticode parser in the browser build. |
| `deps/{llvm,capstone,yara,authenticode-parser}/CMakeLists.txt` | Interface targets pointing at prebuilt wasm dependencies. | Upstream CMake would download/build native dependencies. |

### LLVM patches (`engine/patches/apply_llvm_patches.py`)

| File | Change | Why |
| --- | --- | --- |
| `utils/llvm-build/llvmbuild/main.py` | Do not require the `Interpreter` component when no native target is built. | The wasm LLVM build uses `LLVM_TARGETS_TO_BUILD=""`. |
| `lib/Support/Unix/Path.inc` | Treat Emscripten's virtual filesystem as local in `is_local_impl`. | Avoids `statvfs`/`statfs` calls that do not work on MEMFS. |

### New code

- `engine/wasm/wasm_crypto.cpp`: self-contained MD5, SHA-1, SHA-256 plus a
  wrapper around upstream CRC32. Used by `fileformat` where OpenSSL was used.
- `web/`: static HTML/CSS/JS UI, Worker runtime, core helpers, favicon, samples.
- `engine/scripts/`: reproducible build scripts and support-pack builder.
- `tests/`: Node regression tests and expected outputs.
- `docs/`: reports and guides.

## 3. Dependency build strategy

`engine/scripts/build-deps-wasm.sh` builds everything into `/tmp/wasm-deps`:

1. **Capstone 5.0-rc2** — CMake with the Emscripten toolchain, static library
   only, x86/ARM/AArch64/MIPS/PPC support enabled (matching RetDec's needs).
2. **YARA 4.2.0-rc1** — direct `emcc` compilation of the libyara sources with
   `DOTNET_MODULE`, `MACHO_MODULE`, and `USE_NO_PROC`; static `libyara.a`.
   The same sources are compiled natively with `gcc` to produce `yarac`, which
   compiles the RetDec `.yara` rules into `.yarac` files. The compiled rules
   are byte-identical to the stock RetDec v5.0 release.
3. **LLVM 8 fork** — native `llvm-tblgen` is built first with the host
   compiler, then LLVM is configured for wasm with `LLVM_TABLEGEN` pointing at
   the native tool, `LLVM_TARGETS_TO_BUILD=""`, RTTI/exceptions enabled, and
   forced standard headers (`-include cstdint -include type_traits ...`) to
   work around libc++ header gaps. Twenty static libraries are built and
   staged with headers and `lib/IR/*.h` internal headers.

## 4. Engine build strategy

`engine/scripts/build-engine-wasm.sh`:

1. Clones RetDec v5.0 (or uses `RETDEC_SRC`) and verifies the commit.
2. Applies `apply_patches.py`.
3. Configures with Emscripten 7.0.5, Ninja, `-DRETDEC_WASM=ON`,
   `-DRETDEC_ENABLE=retdec-decompiler`, `-DRETDEC_COMPILE_YARA=OFF`,
   `-DRETDEC_DEV_TOOLS=OFF`, `-DRETDEC_DOC=OFF`, `-DRETDEC_TESTS=OFF`.
4. Links with:
   - `-O2 -fexceptions -sDISABLE_EXCEPTION_CATCHING=0`
   - `-sMODULARIZE=1 -sEXPORT_NAME=createRetDec -sINVOKE_RUN=0`
   - `-sFORCE_FILESYSTEM=1 -sEXPORTED_RUNTIME_METHODS=FS,callMain`
   - `-sENVIRONMENT=worker,node`
   - `-sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=268435456`
   - `-sMAXIMUM_MEMORY=4294967296 -sSTACK_SIZE=16777216`
   - `-sEXIT_RUNTIME=0 -sASSERTIONS=0`
5. Copies `retdec.js` and `retdec.wasm` to `web/engine/`.
6. Builds `support.tar.gz` and `support-manifest.json`.

## 5. Runtime design

### Worker per decompilation

Each run creates a fresh `Worker('worker.js')`. The Worker loads
`retdec-core.js` and `engine/retdec.js`, instantiates the module, fetches and
unpacks the support archive, writes the input to `/work/input.bin`, and calls
`Module.callMain(args)`.

Using a fresh Worker per run gives:

- clean MEMFS state (no leftover files or globals between runs),
- a simple cancel/timeout mechanism (`worker.terminate()`),
- memory reclamation when the Worker is discarded.

### CLI argument mapping

`web/retdec-core.js` `buildArgs(options)` maps UI options to the original
`retdec-decompiler` flags. Emscripten's `callMain` prepends `argv[0]`, so the
array contains only flags and paths. Output is always written to
`/work/output`, so derived files are `/work/output.ll`, `/work/output.bc`,
`/work/output.dsm`, `/work/output.config.json`, etc. The page renames them
using the input file's base name for display/download.

### Support pack

The upstream support package is about 1.1 GB unpacked, almost entirely the
optional `static-code` YARA database. The port builds a compact
`support.tar.gz` (8.41 MiB gzip, 50.80 MiB raw, 1435 files) containing:

- `decompiler-config.json` (with `staticSignPaths: []`),
- `support/generic/types/` (5 JSON files, 27 MB),
- `support/generic/yara_patterns/signsrch/` (2 compiled rules, 2.3 MB),
- `support/generic/yara_patterns/tools/` (31 compiled rules, 2.9 MB),
- `support/ordinals/` (1393 `.ord` files, 24 MB),
- `support/LICENSE`, `version.txt`, `version-yarac.txt`.

The Worker fetches the archive, decompresses it with the browser's
`DecompressionStream('gzip')`, and unpacks the USTAR archive into MEMFS with a
small JavaScript parser (`unpackTarIntoFs`). The parser accepts regular files
and directories, checks tar header checksums, and rejects unsafe paths.

### Timeout and cancel

RetDec's `--timeout` uses `std::thread`/`std::packaged_task`, which is not
available in this single-threaded wasm build. The UI's timeout field starts a
browser timer; when it fires, the page terminates the Worker and discards its
memory. The Cancel button does the same. Late events from a terminated Worker
are ignored by checking Worker identity and a run id.

### Memory

- Initial Wasm memory: 256 MB; maximum: 4 GB; stack: 16 MB.
- Input limit: 64 MB (UI check).
- Support data unpacked in MEMFS: about 51 MB.
- Outputs are copied out of MEMFS and transferred to the page; the Worker is
  then closed.

## 6. Security and privacy

- No binary data leaves the browser; there is no upload endpoint.
- No analytics, CDN, external fonts, or external scripts.
- The engine runs inside a Web Worker with a bounded Wasm heap.
- The UI escapes text output by using `textContent` when rendering panels.
- The support archive is fixed and served from the same origin; the tar parser
  rejects absolute paths, `..`, backslashes, and unsupported entry types.
- Decompiling untrusted binaries can still trigger engine bugs or long runs;
  use the timeout and cancel controls.

## 7. Static hosting

The `web/` directory is the complete site. It needs no server-side runtime,
no special headers, and no COOP/COEP (the build is single-threaded). The host
must serve `.wasm` as `application/wasm` (standard on GitHub Pages, Cloudflare
Pages, Netlify, and Vercel) and support HTTP range/caching normally. See
[build-and-deploy.md](build-and-deploy.md).
