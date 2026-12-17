# Binwalk 3.1.1 — WebAssembly browser port

A complete browser port of [ReFirmLabs/binwalk](https://github.com/ReFirmLabs/binwalk) v3
(upstream commit `26713972e3f9f52dc37d4a421c4554b0bd9e82ef`, Cargo version `3.1.1`).
The original Rust engine is compiled directly to `wasm32-wasip1` and runs inside a Web Worker
with an in-memory WASI filesystem, so firmware analysis happens **entirely in the browser** —
no server, no uploads, and no cross-origin isolation headers are needed.

- **Live app:** https://binwalk-3-1-1-web-port-jh43gm-preview.freebuff.site
- **Source branch:** https://github.com/mwahahahahha/AiWebPorts/tree/binwalk
- **Original project:** https://github.com/ReFirmLabs/binwalk (MIT)
- **App entry (AiWebPorts main branch):** listed in GitHub Apps as **Binwalk**; opens the
  port through the service-worker proxy with a fallback to the published preview site.

## Features

- **Signature scan** with all **111 signatures** (251 magic patterns) from upstream,
  including `-a` (search all signatures at all offsets) and `-y` / `-x` include/exclude filters.
- **Table output**, **JSON log** (`-l`), and **raw output** views; quiet (`-q`) and verbose (`-v`) modes.
- **Extraction** with the **40 built-in extractors** (gzip, bzip2, lzma/xz, zlib, romfs, mbr,
  jpeg, png, bmp, gif, riff, tar, cpio, dtb, csman, matter_ota, qcow, arcadyan, android sparse,
  uefi, mbr, etc.), recursive extraction (`-M`), carving (`-c`), and custom output folders (`-d`).
- **Entropy analysis** (`-E`): interactive canvas chart, JSON blocks identical to native,
  and a 1024×512 PNG rendered by the ported Rust renderer.
- **In-browser results explorer**: extracted file tree, text/hex/image previews, ZIP report
  download, log JSON download, entropy PNG/JSON download. Everything is produced in memory.
- **Sample files** from upstream test inputs, including a demo firmware image that exercises
  gzip, bzip2, RomFS and entropy, plus a decompression-bomb regression sample.
- **Honest handling of unavailable external tools**: the 32 signatures that upstream extracts
  with 19 external utilities (7zz, sasquatch, unyaffs, …) are still detected and listed; the UI
  marks them with a `Needs <tool>` badge and the JSON log records the extraction failure, exactly
  as the CLI does when the utility is missing.

## Quick start

Open the live app, or serve the static `web/` folder with any web server:

```bash
python3 -m http.server 8000 -d web
# then open http://localhost:8000/
```

The app needs only static hosting. It uses module Web Workers, `WebAssembly`, and
`DecompressionStream` (available in current Chrome, Edge, Firefox and Safari).

## Repository layout

```
web/                      static UI (no build step)
  index.html app.js worker.js styles.css favicon.svg
  wasm/binwalk.wasm.gz    patched binwalk 3.1.1 compiled to wasm32-wasip1 (gzip, 830,635 B)
  vendor/wasi-shim.js     bundled @bjorn3/browser_wasi_shim 0.4.2 (MIT/Apache-2.0)
  samples/*.bin           11 sample files (upstream test inputs + generated demo firmware)
rust/                     complete patched Rust source of binwalk 3.1.1
  patches/binwalk-wasm-3.1.1.patch   unified diff vs pristine upstream (74 files)
  vendor/delink/          vendored delink crate (MIT)
scripts/                  build-wasm, build-shim, make-demo-sample, fetch-test-inputs, package-site
tests/                    Node differential test suite (Wasm vs native) using the real shim
site/worker.js            Freebuff Sites worker (static assets + /healthz + source archive)
.github/workflows/        sync-artifacts.yml (site → branch) and build-binwalk-wasm.yml (build + tests)
docs/                     report, strategy, assets, licenses, compatibility, testing, limits, build
licenses/                 upstream, WASI shim, delink licenses and crate license report
```

## Build and test

```bash
export WASI_SDK_PATH=/path/to/wasi-sdk-35.0-x86_64-linux
scripts/build-wasm.sh                      # Rust -> wasm32-wasip1 -> web/wasm/binwalk.wasm.gz
(cd rust && cargo build --release --locked) # native reference binary
scripts/fetch-test-inputs.sh upstream       # pinned upstream source + test inputs
BINWALK_UPSTREAM="$PWD/upstream" node tests/differential.mjs
```

See [docs/build-and-deploy.md](docs/build-and-deploy.md) for full prerequisites, site
deployment, the GitHub Actions workflows, and static-hosting notes.

## Verification summary

- **Node parity suite:** 22/22 upstream test inputs pass table scan, JSON log and extraction
  comparisons; 11/11 feature checks pass (`-L`, entropy JSON blocks equal native and PNG
  byte-identical to native for the tested input, `-a`, `-y`, `-x`, `-v`, `-q`, `-c`,
  `-e -M` on the demo image, custom `-d`). See [docs/testing-results.md](docs/testing-results.md).
- **Real browser tests** (Chromium via Playwright on the deployed preview): upload, sample
  scan, recursive extract, previews, entropy chart + PNG, filters, carve, quiet mode, cancel,
  a 8.2 MB upload (1.85 s wall), a decompression-bomb sample (0 signatures, ~95 ms), and
  ZIP/JSON/PNG downloads verified byte-for-byte. Screenshots are in `docs/screenshots/`.
- **GitHub Actions:** the sync workflow populated the branch from the published source
  archive, and the build workflow rebuilt native + Wasm on an Ubuntu runner, applied the patch
  to pristine upstream, and passed the full parity suite. See
  [docs/testing-results.md](docs/testing-results.md).
- **AiWebPorts main branch:** Binwalk is listed in GitHub Apps (`branches.json`, `js/data.js`,
  `sw.js` proxy, mount + search wiring). Verified in Chromium: Windows 11 Start → Binwalk →
  window loads `webapps/binwalk/index.html` from the `binwalk` branch through `sw.js` and runs
  the demo scan/extract (3 signatures, 3 extracted files). Screenshot:
  `docs/screenshots/main-win11-binwalk-app.png`.

## Documentation

| Document | Contents |
|---|---|
| [docs/technical-report.md](docs/technical-report.md) | Source investigation, architecture, dependencies, porting changes |
| [docs/porting-strategy.md](docs/porting-strategy.md) | Options compared; chosen direct-compile + WASI shim strategy |
| [docs/asset-inventory.md](docs/asset-inventory.md) | Every asset, origin, format and conversion status |
| [docs/asset-license-report.md](docs/asset-license-report.md) | Licenses, attribution, redistribution notes |
| [docs/feature-compatibility.md](docs/feature-compatibility.md) | Feature-by-feature comparison with native binwalk |
| [docs/testing-results.md](docs/testing-results.md) | Automated + browser test results and performance |
| [docs/known-limitations.md](docs/known-limitations.md) | Limitations and incompatibilities stated plainly |
| [docs/build-and-deploy.md](docs/build-and-deploy.md) | Rebuild, test, deploy, and workflow instructions |

## Credits and license

Binwalk is © 2024 devttys0 and contributors, MIT licensed. This port keeps the upstream license
(`LICENSE`); see [licenses/](licenses/) for the WASI shim, vendored `delink`, and the full crate
license report. The web UI, favicon and entropy bitmap font were written for this port.
