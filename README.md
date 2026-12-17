# RetDec Web

RetDec v5.0 is a retargetable machine-code decompiler written in C++ on top of
LLVM. This project compiles the original `retdec-decompiler` engine and its
libraries to WebAssembly, so binaries can be decompiled locally in a modern
browser without a server.

The engine is the real upstream RetDec v5.0 code (commit
`53e55b4b26e9b843787f0e06d867441e32b1604e`), built with Emscripten 7.0.5. The
browser page is a new static wrapper because upstream RetDec ships only
command-line tools and has no GUI assets.

![RetDec Web result view](docs/screenshots/web-result.jpg)

## Run locally

The site is fully static. Serve the `web/` directory over HTTP:

```bash
python3 -m http.server 3000 -d web
# open http://localhost:3000/
```

Do not open `web/index.html` with `file://`: Web Workers and `fetch()` need an
HTTP(S) origin.

## Features

- Original RetDec v5.0 decompiler pipeline: file format detection, loader,
  Capstone disassembly, LLVM IR generation and optimization, and C/JSON output.
- Input modes: executable/binary (ELF, PE, Mach-O, COFF, Intel HEX, archives)
  and raw binary with architecture, endianness, bit size, section VMA and entry
  point.
- Output formats: C source (`plain`), `json`, and `json-human`.
- Selective decompilation (`--select-functions`, `--select-ranges`,
  `--select-decode-only`), archive member selection (`--ar-index`,
  `--ar-name`), `-k`, and backend options (variable renamer, call-info
  obtainer, optimizer options, CFG/CG emission, and more).
- Tabs for C/JSON output, LLVM IR, disassembly, config JSON, generated files
  and the live RetDec log. Every generated file can be downloaded.
- Browser-enforced timeout and cancel: each run uses a fresh Web Worker, and
  stopping a run terminates the worker and discards its Wasm memory.
- Files stay in the browser. There is no upload, analytics, or external asset.

## Repository layout

| Path | Purpose |
| --- | --- |
| `web/` | Static website: `index.html`, CSS, JS, Worker, samples, and built engine files in `web/engine/`. |
| `engine/patches/` | Idempotent patches for RetDec v5.0 and the LLVM 8 fork. |
| `engine/wasm/` | `wasm_crypto.cpp`, the self-contained MD5/SHA-1/SHA-256 replacement for OpenSSL in `fileformat`. |
| `engine/scripts/` | Build scripts for wasm dependencies, the engine, and the support pack. |
| `engine/support/` | Browser copy of `decompiler-config.json` with `staticSignPaths` emptied. |
| `tests/` | Node regression tests, fixtures, and stock-RetDec expected outputs. |
| `testdata/` | `crackme.c` and the two ELF samples used by the UI and tests. |
| `docs/` | Technical report, porting strategy, asset inventory, license report, compatibility, testing results, limitations, build/deploy guide. |
| `licenses/` | Additional license text (Emscripten). |

## Build

Requirements: Linux, git, curl, unzip, gcc/g++, make, Python 3, CMake 3.30.9,
Ninja, Node.js, and network access for source archives. Emscripten 7.0.5 is
installed automatically into `/tmp/emsdk` if missing.

```bash
engine/scripts/build-all.sh
```

This runs:

1. `engine/scripts/build-deps-wasm.sh` — builds Capstone 5.0-rc2, YARA
   4.2.0-rc1 (wasm library plus native `yarac`), and 20 LLVM 8 fork libraries
   for wasm, with a native `llvm-tblgen`.
2. `engine/scripts/build-engine-wasm.sh` — clones RetDec v5.0, applies
   `engine/patches/apply_patches.py`, builds `retdec-decompiler`, copies
   `retdec.js` and `retdec.wasm` to `web/engine/`, and builds
   `support.tar.gz` with `build_support_pack.py`.
3. `node tests/engine-tests.js` — runs the regression suite.

The GitHub Actions workflow `.github/workflows/build-retdec-wasm.yml` builds
the same artifacts on pushes to the `RetDec` branch, runs the tests, uploads
the artifacts, and commits changed engine files back to the branch with
`[skip ci]`.

See [docs/build-and-deploy.md](docs/build-and-deploy.md) for details.

## Tests

```bash
node tests/engine-tests.js
```

The suite runs the real browser engine files in Node.js and compares outputs
with expected files produced by the stock RetDec v5.0 Linux release. If
`/tmp/retdec-stock/bin/retdec-decompiler` (or `RETDEC_STOCK_BIN`) exists, it
also runs the stock binary live and compares the primary output byte-for-byte.

Current result: **7 passed, 0 failed**; all primary outputs match stock RetDec
v5.0 byte-for-byte on the tested cases. See
[docs/testing-results.md](docs/testing-results.md).

## Documentation

- [Technical report](docs/technical-report.md) — source investigation and
  architecture.
- [Porting strategy](docs/porting-strategy.md) — approach, patches, runtime
  design.
- [Asset inventory](docs/asset-inventory.md) — original data and conversion
  pipeline.
- [Asset license and attribution report](docs/asset-license-report.md).
- [Feature compatibility](docs/feature-compatibility.md) — original CLI
  features vs. browser port.
- [Testing results](docs/testing-results.md).
- [Known limitations](docs/known-limitations.md).
- [Build and deploy](docs/build-and-deploy.md).

## Known limitations (summary)

- The 1.09 GB optional `static-code` YARA database is omitted, so static-code
  (statically linked library) detection has no signatures.
- OpenSSL and Authenticode certificate parsing are not built; hashes use the
  port's own MD5/SHA-1/SHA-256 implementation.
- The engine is single-threaded. Timeout and cancel are enforced by terminating
  the Web Worker, not by RetDec's internal thread timeout.
- Input files are limited to 64 MB by the UI; Wasm memory is capped at 4 GB.
- The UI exposes a subset of RetDec CLI flags. PDB upload, custom config
  upload, `--static-code-sigfile`, `--max-memory`, `--print-after-all` and
  other tools are not exposed.
- Only Chromium was tested in a real browser. Firefox, Safari, and mobile
  browsers were not tested.

## License and attribution

RetDec is MIT-licensed, Copyright (c) 2017 Avast Software. The original engine,
support data, and third-party components keep their upstream licenses. See
[LICENSE](LICENSE), [LICENSE-PELIB](LICENSE-PELIB),
[LICENSE-THIRD-PARTY](LICENSE-THIRD-PARTY),
[licenses/EMSCRIPTEN-LICENSE](licenses/EMSCRIPTEN-LICENSE), and
[docs/asset-license-report.md](docs/asset-license-report.md).
