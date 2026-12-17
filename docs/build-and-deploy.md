# Build and deploy

## 1. Prerequisites

- Linux x86-64 (tested on Ubuntu-like container; GitHub Actions
  `ubuntu-latest`).
- `git`, `curl`, `unzip`, `xz-utils`, `build-essential` (`gcc`, `g++`, `make`).
- Python 3.12.
- CMake 3.30.9 and Ninja (the workflow installs them with `pip`).
- Node.js 22 (CI) or 24 (local Emscripten toolchain).
- Network access to GitHub for source archives and the support archive.
- About 8–10 GB free disk for a full build.

Emscripten 7.0.5 is installed automatically into `/tmp/emsdk` by
`engine/scripts/build-deps-wasm.sh` if it is missing.

## 2. Build scripts

| Script | Purpose |
| --- | --- |
| `engine/scripts/build-deps-wasm.sh` | Builds Capstone 5.0-rc2, YARA 4.2.0-rc1 (wasm + native `yarac`), and 20 LLVM 8 fork libraries + headers into `/tmp/wasm-deps`. |
| `engine/scripts/build-engine-wasm.sh` | Clones RetDec v5.0, applies patches, builds `retdec-decompiler`, copies `retdec.js`/`retdec.wasm` to `web/engine/`, builds `support.tar.gz` and `support-manifest.json`. |
| `engine/scripts/build-all.sh` | Runs both build scripts, then `node tests/engine-tests.js`. |
| `engine/scripts/build_support_pack.py` | Builds the compact support archive from the upstream support archive, RetDec v5.0 source, and native `yarac`. |
| `engine/patches/apply_patches.py` | Idempotent RetDec v5.0 patches. |
| `engine/patches/apply_llvm_patches.py` | Idempotent LLVM 8 fork patches. |

### Environment variables

| Variable | Default | Used by |
| --- | --- | --- |
| `EMSDK_DIR` | `/tmp/emsdk` | both build scripts |
| `WORK_DIR` | `/tmp/retdec-wasm-deps` | `build-deps-wasm.sh` |
| `DEPS_PREFIX` | `/tmp/wasm-deps` | both build scripts |
| `RETDEC_SRC` | `/tmp/retdec-wasm-src` | `build-engine-wasm.sh` |
| `BUILD_DIR` | `/tmp/retdec-wasm-build` | `build-engine-wasm.sh` |
| `OUT_DIR` | `<repo>/web/engine` | `build-engine-wasm.sh` |
| `JOBS` | `nproc` | both build scripts |
| `FORCE_REBUILD` | `0` | `build-deps-wasm.sh` (set `1` to rebuild despite `.complete`) |

### Full local build

```bash
engine/scripts/build-all.sh
```

The dependency build takes the longest (LLVM is compiled twice: native
`llvm-tblgen` and 20 wasm libraries). The engine build then links
`retdec-decompiler` and builds the support pack.

### Rebuilding only the engine

If `/tmp/wasm-deps` is already built:

```bash
engine/scripts/build-engine-wasm.sh
node tests/engine-tests.js
```

### Rebuilding only the support pack

```bash
python3 engine/scripts/build_support_pack.py \
  --retdec-source /tmp/retdec-wasm-src \
  --yarac /tmp/wasm-deps/bin/yarac \
  --out web/engine
```

## 3. Pinned inputs

| Input | URL | SHA-256 |
| --- | --- | --- |
| Capstone 5.0-rc2 | `https://github.com/capstone-engine/capstone/archive/refs/tags/5.0-rc2.zip` | `c47acdabb9ba4922a6d68b96eb7e14a431bfef7d7c57cea1e5881f87776228b2` |
| YARA 4.2.0-rc1 | `https://github.com/VirusTotal/yara/archive/v4.2.0-rc1.zip` | `ae1adad2ae33106f4c296cef32ddba2c93867010ef853028d30cad42548d0474` |
| LLVM 8 fork | `https://github.com/avast/llvm/archive/a776c2a976ef64d9cd84d7ee71d0e4a04aa117a1.zip` | `b5879b30768135e5fce84ccd8be356d2c55c940ab32ceb22d278b228e88c4c60` |
| RetDec support | `https://github.com/avast/retdec-support/releases/download/2019-03-08/retdec-support_2019-03-08.tar.xz` | `629351609bca0f4b8edbd4e53789192305256aeb908e953f5546e121a911d54e` |
| RetDec source | `https://github.com/avast/retdec` tag `v5.0` | commit `53e55b4b26e9b843787f0e06d867441e32b1604e` |

## 4. GitHub Actions workflow

`.github/workflows/build-retdec-wasm.yml` runs on pushes to the `RetDec`
branch and on manual dispatch:

1. Checks out the branch with `contents: write` permission.
2. Installs Python 3.12, Node 22, CMake 3.30.9, Ninja, and system build tools.
3. Restores caches for `/tmp/emsdk` and `/tmp/wasm-deps`.
4. Installs Emscripten 7.0.5 and builds wasm dependencies when the cache is
   missing.
5. Builds the engine and support pack.
6. Runs `node tests/engine-tests.js`.
7. Uploads `web/engine/{retdec.js,retdec.wasm,support.tar.gz,support-manifest.json}`
   as the `retdec-web-engine` artifact.
8. Commits changed engine files back to the branch with
   `[skip ci]` in the commit message.

The workflow ignores pushes that only change engine artifacts, docs, or the
README. Artifact commits use the workflow's `GITHUB_TOKEN`; the repository
must allow Actions to write to the branch (the workflow declares
`permissions: contents: write`).

## 5. Static deployment

The `web/` directory is the complete site. Deploy it to any static host:

- **GitHub Pages**: publish the `web/` directory (for example with an Actions
  `deploy-pages` job or a `gh-pages` branch). The repository currently has no
  Pages configuration; enabling Pages is a repository setting.
- **Cloudflare Pages**: build command none; output directory `web`.
- **Netlify**: publish directory `web`; no build command.
- **Vercel**: output directory `web`; no build command.
- **Any web server**: serve `web/` over HTTP(S).

### Hosting requirements

- Serve `.wasm` with `Content-Type: application/wasm`.
- Serve `.js` with a JavaScript MIME type.
- No COOP/COEP headers are required (single-threaded build).
- No server-side code, environment variables, or database are needed.
- Enable caching for `web/engine/retdec.wasm` (25 MB) and
  `web/engine/support.tar.gz` (8.4 MB) to speed up repeat visits.
- HTTPS is recommended so the browser can cache and so the page origin is
  trusted.

### Local preview

```bash
python3 -m http.server 3000 -d web
# open http://localhost:3000/
```

Do not use `file://`.

## 6. Verification after deployment

1. Open the site and confirm the engine loads without console errors.
2. Click `crackme_O0.elf` and press **Decompile**; the C source tab should
   appear.
3. Switch output format to JSON and decompile `crackme_O2.elf`.
4. Try an invalid text file; the Log tab should show an error and exit code 1.
5. Set timeout to 1 second and decompile; the run should stop with a timeout
   message, and a later normal run should still work.
6. Check the browser network panel: only same-origin requests for `index.html`,
   CSS, JS, `retdec.wasm`, `support.tar.gz`, and samples should appear.
