# Testing results

All tests were run on 2026-12-17 with the shipped artifacts:
`web/wasm/binwalk.wasm.gz` (830,635 B, SHA-256 `53dad451c5846fae3e486aa2458f271eb2af5d87a571705921c5d6dc78ff390a`),
`web/vendor/wasi-shim.js` (29,169 B), and the native reference binary built from the same
`rust/` source (Rust 1.100.1, WASI SDK 35.0).

## 1. Automated parity suite (Node, real Wasm engine + vendored WASI shim)

Command:

```bash
BINWALK_UPSTREAM="$PWD/upstream" \
BINWALK_NATIVE="$PWD/rust/target/release/binwalk" \
BINWALK_WASM="$PWD/web/wasm/binwalk.wasm.gz" \
node tests/differential.mjs
```

Raw log: [`docs/differential-test-output.txt`](differential-test-output.txt).

### Part 1 — upstream test inputs (22 inputs)

For each `tests/inputs/*.bin` in upstream binwalk at the pinned commit, the suite compares:

1. **Table scan** stdout + exit code (normalized for file path, timing, ANSI).
2. **JSON log** (`-q -l log.json`) parsed and compared after removing UUIDs, paths and
   extraction-directory names.
3. **Extraction** (`-e -d out`): extracted file trees compared byte-for-byte; extraction messages
   compared.

Result: **22 full pass, 0 partial, 0 fail.**

```
7z.bin                           scan=PASS json=PASS extract=PASS
arcadyan.bin                     scan=PASS json=PASS extract=PASS
...
squashfs_v2.bin                  scan=PASS json=PASS extract=PASS
yaffs2.bin                       scan=PASS json=PASS extract=PASS
zip.bin                          scan=PASS json=PASS extract=PASS
zip_truncated.bin                scan=PASS json=PASS extract=PASS
```

Note: native binwalk on the test machine had none of the 19 external extractor utilities
installed, so external-tool extraction fails identically in both builds and the comparison is
exact for all built-in extractors. `squashfs.bin`/`yaffs2.bin` report PASS under those conditions.

### Part 2 — feature parity checks (11 checks)

| Check | Result | Measured detail |
|---|---|---|
| `-L` signature list vs native | PASS | 111 signature rows, identical text, exit 0 |
| Entropy JSON (`-E -l`) on `squashfs.bin` | PASS | 2048 blocks equal (start/end/entropy); JSON survives UI parser |
| Entropy PNG (`-E -p`) on `squashfs.bin` | PASS | 6,325 B PNG, **byte-identical** to native; 1024×512 RGB |
| `-a` search all on demo image | PASS | Identical output; Matter OTA signature found at 0xD800 |
| `-y gzip,romfs` include filter | PASS | Only gzip + RomFS rows; bzip2 excluded; identical output |
| `-x gzip,bzip2` exclude filter | PASS | Only RomFS row; identical output |
| `-v` verbose scan | PASS | Identical output |
| `-q` quiet scan | PASS | Native and Wasm stdout both empty; JSON logs match |
| `-c -d out` carve only on demo | PASS | 8 files (7 `.raw` carved + 1), identical to native |
| `-e -M` recursive extraction on demo | PASS | 4 output files, tree identical, substantive log entries identical; Wasm scanned 4 files vs native 2 (native multithread race drops trailing log entries) |
| `-e -d my-folder` custom directory | PASS | Tree identical to native, quiet stdout empty |

**Overall: PASS** (22/22 inputs, 11/11 feature checks).

### Additional checks run during development

- Entropy JSON blocks compared on `arcadyan.bin` and `demo-firmware.bin` (2090 blocks) — equal to
  native; see `docs/asset-inventory.md` for the demo layout.
- Decompression-bomb input (`csman_decompression_bomb.bin`): completes with 0 signatures in
  ~95 ms, no excessive memory use.
- Demo firmware generator (`scripts/make-demo-sample.py`) reproduces `demo-firmware.bin`
  byte-for-byte (`cmp` clean).
- Patch check: `rust/patches/binwalk-wasm-3.1.1.patch` applies with `patch -p1` to pristine
  upstream `26713972e3f` and the result matches `rust/` for `src/`, `Cargo.toml`, `Cargo.lock`.

## 2. Browser tests (real Chromium via Playwright)

Tested against the running static app (dev server and the deployed Freebuff Sites preview URL
`https://binwalk-3-1-1-web-port-jh43gm-preview.freebuff.site`). The preview URL was loaded in a
real browser tab, engine loaded through the worker, and the following were exercised with
Playwright actions and screenshots:

- **Startup/engine:** status shows "Engine ready · ~0.8 MB"; signature modal lists 111
  signatures, 72 extractable, 40 built-in, 19 external utilities.
- **Scan & results:** sample `demo-firmware.bin` → 3 signatures (gzip @ 0x800, bzip2 @ 0x1000,
  RomFS @ 0xD400), stats line, Raw output tab, JSON tab.
- **Extraction & previews:** extract + recursive → extracted tree with
  `800/decompressed.bin` (104 B), `1000/decompressed.bin` (21,043 B),
  `D400/rom 67269c23/lsb-release` (104 B); modal previews for text, hex and image files.
- **Entropy:** `squashfs.bin`/demo → interactive canvas chart with hover tooltip, stats, Rust PNG
  preview (1024×512), JSON tab; 2090 blocks for demo.
- **Options:** include/exclude picker (mutually exclusive), `-a` search-all (adds hidden
  matter_ota @ 0xD800/D800), `-c` carve only (7 `.raw` + 1 copy listed), `-q` quiet (empty stdout,
  rows still shown), verbose toggle, custom extraction folder, filter panel collapse/expand.
- **External tool handling:** `squashfs.bin` shows amber `Needs sasquatch` badge; JSON log has
  `success: false`; stderr shows the external spawn failure message.
- **Robustness:** `csman_decompression_bomb.bin` → 0 signatures in ~95 ms; empty-results state;
  cancel mid-run (worker terminated, respawned, next run works).
- **Large upload:** 8,249,163-byte synthetic file with 50 embedded assets → 50 files analyzed,
  51 signatures/files, 52 tree rows, JSON 37.4 KB, 1.85 s wall (1.80 s engine).
- **Downloads** (via Playwright download events, files checked in workspace):
  - `demo.binwalk.zip` — 26,809 B, `testzip` OK, contains `report.txt`, `log.json` (2,363 B) and
    extracted files under `extractions/...` (no duplicate copy).
  - `demo-firmware.binwalk.log.json` — 2,363 B.
  - `demo.entropy.png` — 15,369 B, 1024×512 PNG.
  - `demo.entropy.json` — 188,423 B, blocks equal to native.
  - `demo-entropy.binwalk.zip` — 204,498 B (`report.txt`, `entropy.json`, `entropy.png`).

### Screenshots (1280×800 Chromium, real UI)

| File | Shows |
|---|---|
| [`screenshots/desktop-results.png`](screenshots/desktop-results.png) | Demo firmware scan results table + stats |
| [`screenshots/desktop-extracted.png`](screenshots/desktop-extracted.png) | Extracted file tree after recursive extraction |
| [`screenshots/desktop-preview.png`](screenshots/desktop-preview.png) | Extracted file preview modal (hex/text) |
| [`screenshots/desktop-entropy.png`](screenshots/desktop-entropy.png) | Entropy view: canvas chart + stats + PNG preview |
| [`screenshots/desktop-signatures-modal.png`](screenshots/desktop-signatures-modal.png) | Signature / extractor modal (111 signatures) |
| [`screenshots/desktop-squashfs.png`](screenshots/desktop-squashfs.png) | SquashFS scan with `Needs sasquatch` badge |
| [`screenshots/main-win11-binwalk-app.png`](screenshots/main-win11-binwalk-app.png) | Binwalk running inside the AiWebPorts main-branch Windows 11 recreation (Start → Binwalk) |

## 3. Performance observations (browser, Chromium on the test VM)

| Scenario | Result |
|---|---|
| Engine download + gunzip + compile (first run) | ~0.8 MB gzip; worker ready state shown; subsequent runs reuse compiled module |
| Demo firmware (56 KB) scan | milliseconds (engine reports ~1–2 ms) |
| Demo recursive extract (3 built-ins) | under 0.1 s in worker |
| 8.2 MB synthetic image (50 files) | 1.85 s wall / 1.80 s engine |
| Decompression bomb (122 KB) | ~95 ms, 0 signatures |
| Entropy (56 KB → 2090 blocks) + PNG | well under 1 s |

## 4. GitHub Actions and AiWebPorts main-branch integration (verified)

| Check | Result |
|---|---|
| `sync-artifacts.yml` (branch → site archive sync) | **Success**, run `50085735103` (`workflow_dispatch`): downloaded `source/binwalk-web-port-source.tar.gz` from the published site and committed 305 port files to `binwalk` (`b1c0c45`). An earlier push run `50085343862` failed at the push step because the workflow file set differed on the branch; that was fixed by committing the workflow files first. A sync after the audit (run `50088820802`, commit `7b8274b`) updated the README, docs and main-window screenshot and restored the published engine (`830,635 B`) in the branch; helper workflow `sync-main-binwalk-entry.yml` was then removed (`8be70d9`) and a follow-up sync (run `50090769507`, commit `e48cd06`) carried the audit wording fixes. |
| `build-binwalk-wasm.yml` on a GitHub-hosted runner | **Success**, run `50086330097`: Rust 1.100.1 + `wasm32-wasip1` and WASI SDK 35 installed; `patch -p1 --dry-run` applied cleanly to upstream `26713972e3f`; native binary and Wasm module built from source; `tests/differential.mjs` **PASS** (22/22 inputs, 11/11 feature checks). That run committed its rebuilt engine (`830,641 B` gzip) as `609afeb`; it differs by a few bytes from the local build (`830,635 B`) but passes the same parity suite. The workflow now runs with `contents: read` and uploads `binwalk-wasm-rebuilt` as an artifact instead of overwriting the browser-tested engine. This updated workflow was verified again (run `50090680123`, push on `0285879`): patch dry-run clean, native + Wasm built, parity suite **PASS**, artifact `binwalk-wasm-rebuilt` uploaded (~830 KB), no branch commit. |
| AiWebPorts main-branch entry | Workflow run `50087277332` **success**: main commit `c4f7523` "Add Binwalk web app to GitHub Apps and Win11 desktop" updates `branches.json`, `js/branch-apps.js`, `js/apps/branch.js`, `js/apps/index.js`, `js/apps/terminal.js`, `js/copilot/tools.js`, `js/data.js`, `sw.js` and `assets/icons/app-binwalk.svg`. A later Wireshark port commit on main (`af7afbc`) preserved all Binwalk entries (re-checked on main head). |
| Main-branch launch in a real browser | Served the updated main branch locally over HTTP (service worker active) and opened it in Chromium: Windows 11 Start → search "Binwalk" (icon + App entry) → window **Binwalk (GitHub)** opens iframe `/webapps/binwalk/index.html` → `sw.js` proxies to `raw.githubusercontent.com/mwahahahahha/AiWebPorts/binwalk/web/...` → "Engine ready · ~0.8 MB", 111 signatures → demo run: 3 signatures (gzip 0x800, bzip2 0x1000, RomFS 0xD400), 4 files analyzed, 3 extracted files, engine 27 ms. Screenshot: `screenshots/main-win11-binwalk-app.png`. |

## 5. Not tested / not verified

- **Browsers other than Chromium:** the app uses standard module workers, `WebAssembly` and
  `DecompressionStream`; it was exercised only in Chromium (Playwright). Firefox and Safari were
  not run in this environment.
- **Mobile/touch layouts** were not exercised with real devices (responsive CSS only).
- **External extractors** cannot run in browser Wasm; parity for those formats was not compared
  with the utilities installed on native.
- **Published Windows 11 preview site:** the public `windows-11-web-replica-…-preview.freebuff.site`
  deployment was published by another chat/site owner before this change and serves its own build
  of `sw.js` (no `binwalk` proxy entry until that site is republished from main). The Binwalk
  main-branch files and the published Binwalk preview site are current and were verified as above.
