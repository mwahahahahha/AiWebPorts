# Feature compatibility report

This report compares the original RetDec v5.0 `retdec-decompiler` CLI with the
browser port. "Engine" means the original C++ code compiled to wasm; "UI"
means the new browser wrapper.

## 1. Input and output

| Feature | Original CLI | Browser port | Tested |
| --- | --- | --- | --- |
| ELF input | Yes | Yes (engine) | Yes: x86-64 `-O0` and `-O2` samples |
| PE input | Yes | Yes (engine); Authenticode certificate parsing disabled | No |
| Mach-O input | Yes | Yes (engine) | No |
| COFF input | Yes | Yes (engine) | No |
| Intel HEX input | Yes | Yes (engine) | No |
| Raw binary | Yes (`-m raw`, arch/endian/bits/VMA/entry) | Yes (UI + engine) | Yes: x86-64 and ARM64 |
| Archive member (`--ar-index`, `--ar-name`) | Yes | Yes (UI + engine) | No |
| C source output (`plain`) | Yes | Yes | Yes |
| JSON output (`json`) | Yes | Yes | Yes |
| JSON human-readable (`json-human`) | Yes | Yes (UI + engine) | No |
| LLVM IR `.ll` | Yes | Yes; shown in tab and downloadable | Yes |
| Bitcode `.bc` | Yes | Yes; downloadable | Yes (presence checked) |
| Disassembly `.dsm` | Yes | Yes; shown in tab and downloadable | Yes (timestamp differs from stock) |
| Config JSON | Yes | Yes; shown in tab and downloadable | Yes |
| CFG/CG `.dot` files | Yes (`--backend-emit-cfg`, `--backend-emit-cg`) | Yes (UI checkboxes + engine) | No |
| Unpacked/extracted files | Yes (built-in unpacker) | Yes (engine); listed and downloadable | No |
| PDB debug info (`-p`) | Yes | Engine compiled with PDB parser; UI has no PDB upload | No |
| Custom config (`--config`) | Yes | Engine supports; UI uses fixed browser config | No |
| Static-code signature file (`--static-code-sigfile`) | Yes | Not exposed; static-code DB omitted | No |

## 2. Decompilation options

| Option | Original CLI | Browser port | Tested |
| --- | --- | --- | --- |
| `-s` / `--silent` | Yes | UI "Show RetDec phase log" checkbox (inverse) | Yes |
| `-o` / `--output` | Yes | Fixed to `/work/output`; page renames downloads | Yes |
| `-k` / `--keep-unreachable-funcs` | Yes | UI checkbox | No |
| `--disable-static-code-detection` | Yes | UI checkbox; accepted, but no static-code DB is present | No |
| `--select-functions` | Yes | UI field | Yes (Node test: `main`) |
| `--select-ranges` | Yes | UI field | No |
| `--select-decode-only` | Yes | UI checkbox | No |
| `--backend-var-renamer` | Yes | UI select (`readable`, `address`, `hungarian`, `simple`, `unified`) | No |
| `--backend-call-info-obtainer` | Yes | UI select (`optim`, `pessim`) | No |
| `--backend-disabled-opts` | Yes | UI text field | No |
| `--backend-enabled-opts` | Yes | UI text field | No |
| `--backend-no-opts` | Yes | UI checkbox | No |
| `--backend-emit-cfg` | Yes | UI checkbox | No |
| `--backend-emit-cg` | Yes | UI checkbox | No |
| `--backend-keep-all-brackets` | Yes | Supported in `retdec-core.js`, not exposed in UI | No |
| `--backend-keep-library-funcs` | Yes | UI checkbox | No |
| `--backend-no-time-varying-info` | Yes | UI checkbox | No |
| `--backend-no-var-renaming` | Yes | UI checkbox | No |
| `--backend-no-compound-operators` | Yes | UI checkbox | No |
| `--backend-no-symbolic-names` | Yes | UI checkbox | No |
| `--timeout` | Yes (thread-based inside engine) | UI timeout in seconds; enforced by terminating the Worker | Yes (1 s timeout) |
| `--max-memory`, `--no-memory-limit` | Yes | Not exposed; memory limit functions are no-ops on wasm; Wasm heap capped at 4 GB | No |
| `--cleanup` | Yes | Not exposed (Worker MEMFS is discarded after each run) | No |
| `--print-after-all`, `--print-before-all` | Yes | Not exposed | No |
| `-h` / `--help`, `--version` | Yes | Engine supports; UI does not show them | No |

## 3. Runtime and UI

| Feature | Original | Browser port | Tested |
| --- | --- | --- | --- |
| Interface | CLI only | New static web UI | Yes (Chromium) |
| File selection | CLI path | File picker, drag-and-drop, two built-in samples | Yes (samples, file picker); drag-and-drop not tested |
| Progress | stderr phase log | Live log tab, status pill, elapsed timer, support download progress | Yes |
| Cancel | Ctrl+C / process kill | Cancel button terminates Worker | Yes |
| Timeout | `--timeout` thread | UI timer terminates Worker | Yes |
| Output browsing | Files on disk | Tabs for C/JSON, LLVM IR, disassembly, config JSON, files, log | Yes |
| Copy/download | Shell tools | Copy button and per-file Download buttons | Download tested; Copy not tested |
| Persistent storage | Files on disk | None; results live in page memory until reload | Not applicable |
| Networking | None | None; no uploads, no analytics, no external assets | Yes (observed no external requests) |
| Offline reload | N/A | No service worker; reload needs the static server (HTTP cache may help) | Not tested |
| Browser support | Native binary | Modern browsers with Wasm, Workers, `DecompressionStream('gzip')` | Chromium only |

## 4. Compatibility notes

- **Static-code detection**: the engine and option exist, but the 1.09 GB
  `static-code` YARA database is omitted, so no statically linked library
  signatures are available. `--disable-static-code-detection` is accepted but
  has no signatures to disable.
- **Authenticode**: PE certificate parsing/verification is disabled. The PE
  certificate table is left intact in the input; hashes use the port's
  MD5/SHA-1/SHA-256 implementation.
- **Threads**: the wasm build is single-threaded. RetDec's internal thread
  timeout is replaced by Worker termination.
- **Memory limits**: `--max-memory` and `--no-memory-limit` are not exposed;
  the Wasm heap is limited to 4 GB and the UI limits input to 64 MB.
- **PDB**: the PDB parser is compiled into the engine, but the UI has no PDB
  file upload, so PDB debug information cannot be supplied from the page.
- **Other RetDec tools**: only `retdec-decompiler` is built. `retdec-fileinfo`,
  `retdec-unpacker` (CLI), `pat2yara`, and other tools are not included.
- **LLVM fork**: built with `avast/llvm@a776c2a976...` instead of the v5.0
  pin `2a1f3d8a...`; primary outputs match stock RetDec v5.0 on all tested
  cases.
