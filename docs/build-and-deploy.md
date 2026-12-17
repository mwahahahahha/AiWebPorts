# Build and deployment guide

## 1. Prerequisites

| Tool | Version used | Purpose |
|---|---|---|
| Rust + Cargo | 1.100.1 (`rustc 1.100.1 (20ddd0171 2026-11-25)`) | native reference build and `wasm32-wasip1` target |
| Rust target | `rustup target add wasm32-wasip1` | WASI compilation |
| WASI SDK | 35.0 (`wasi-sdk-35.0-x86_64-linux`) | wasm32-wasip1 `clang`/`ar` for C-free/Wasm dependencies |
| Node.js | 24 (any >= 20) | run the Node parity harness (`tests/` uses `node:zlib`; the browser UI needs `DecompressionStream`) |
| Python 3 | 3.12 | sample generation and site packaging |
| tar, gzip, curl | standard | packaging and fetching upstream inputs |
| esbuild (optional) | 0.28.2 via npx in `scripts/build-shim.sh` | only when re-bundling `web/vendor/wasi-shim.js` |

The repo does not require `npm install` to run the app: the WASI shim is vendored.

## 2. Build from source

```bash
export PATH="$HOME/.cargo/bin:$PATH"
export WASI_SDK_PATH=/path/to/wasi-sdk-35.0-x86_64-linux

# 1. Wasm engine (writes web/wasm/binwalk.wasm.gz)
scripts/build-wasm.sh

# 2. Native reference binary (for parity tests)
(cd rust && cargo build --release --locked)

# 3. (Optional) rebuild the vendored WASI shim from pinned npm packages
scripts/build-shim.sh

# 4. (Optional) regenerate the demo firmware sample
python3 scripts/make-demo-sample.py
```

`scripts/build-wasm.sh` runs:

```bash
cd rust
CC_wasm32_wasip1=clang AR_wasm32_wasip1=ar cargo build --release --target wasm32-wasip1 --locked
gzip -9 -n -c target/wasm32-wasip1/release/binwalk.wasm > ../web/wasm/binwalk.wasm.gz
```

### Reconstructing the patched source from pristine upstream

```bash
scripts/fetch-test-inputs.sh upstream      # upstream/ at pinned commit + tests/inputs
cd upstream
patch -p1 < ../rust/patches/binwalk-wasm-3.1.1.patch
# src/, Cargo.toml, Cargo.lock now match ../rust/ (plus vendor/delink copied separately if needed)
```

The `rust/` directory in this branch is already complete (patched source + `vendor/delink`), so
the patch is only needed to audit provenance or rebuild from a fresh upstream clone. The patch
applies cleanly with `patch -p1` (verified in the parity run and CI workflow).

## 3. Run the parity tests

```bash
scripts/fetch-test-inputs.sh upstream
BINWALK_UPSTREAM="$PWD/upstream" \
BINWALK_NATIVE="$PWD/rust/target/release/binwalk" \
BINWALK_WASM="$PWD/web/wasm/binwalk.wasm.gz" \
node tests/differential.mjs
```

Expected tail:

```
Part 1 summary: 22 inputs, 22 full pass, 0 partial (external extractors absent), 0 fail
Part 2 summary: 11 checks, 11 pass, 0 fail
Overall: PASS
```

`node tests/differential.mjs <regex>` filters Part 1 inputs. See `tests/README.md` for details.

## 4. Run locally

```bash
python3 -m http.server 8000 -d web
# open http://localhost:8000/
```

The app is plain static files; no build step is needed to serve it. Any static server works
(`python3 -m http.server`, `npx serve web`, `caddy file-server`, etc.).

## 5. Deploy to Freebuff Sites (used for the live preview)

The site is a prebuilt Worker + static assets:

- `site/worker.js` — serves `env.ASSETS`, adds `/healthz`, MIME/cache headers, and download
  headers for `/source/binwalk-web-port-source.tar.gz`.
- `sites-manifest.json`:

```json
{
  "entrypoint": "site/worker.js",
  "compatibilityDate": "2026-12-17",
  "modules": [{ "name": "site/worker.js", "type": "esm", "path": "site/worker.js" }],
  "assetsDirectory": "site/assets",
  "spa": false
}
```

- `site/assets/` is **generated** (gitignored) by:

```bash
python3 scripts/package-site.py
```

It contains a copy of `web/` (`index.html`, JS/CSS, `wasm/binwalk.wasm.gz`,
`vendor/wasi-shim.js`, `samples/*.bin`), `docs/`, `licenses/`, and
`source/binwalk-web-port-source.tar.gz` (the full branch content archive).

Deploy steps (Freebuff Sites): create a site, deploy the manifest to the `preview`
environment, then publish preview. The live preview is:

- https://binwalk-3-1-1-web-port-jh43gm-preview.freebuff.site
  - `/healthz` → `{"ok":true,"app":"binwalk-web-port",...}`
  - `/source/binwalk-web-port-source.tar.gz` → full source archive used by CI

### Any other static host

Copy the contents of `web/` to GitHub Pages, Cloudflare Pages, Netlify, Vercel, or any static
file server. Requirements:

- Serve `.wasm.gz` as gzip bytes (or any MIME; the worker checks the gzip magic and decompresses
  with `DecompressionStream`). Do **not** let the host auto-decompress `.wasm.gz` unless it
  updates headers consistently — the worker handles both raw and gzip bytes.
- Keep relative paths (`./app.js`, `./wasm/binwalk.wasm.gz`) if hosting under a subpath.
- No custom headers, COOP/COEP, or server code are required.
- Optionally set long cache for `/wasm/`, `/vendor/`, `/samples/` and no-cache for HTML/JS/CSS.

## 6. GitHub branch and Actions workflows

Branch: `binwalk` in `mwahahahahha/AiWebPorts`.

### `sync-artifacts.yml` — site → branch

- Triggers: push to `binwalk` touching the workflow file, or manual `workflow_dispatch`.
- Downloads `https://binwalk-3-1-1-web-port-jh43gm-preview.freebuff.site/source/binwalk-web-port-source.tar.gz`,
  extracts it over the branch, and commits any changes ("Sync binwalk web port sources and
  prebuilt artifacts from site").
- This is how the initial branch content (including binary files: Wasm engine, samples, shim,
  screenshots) arrives from the published site archive. Binary artifacts are never hand-edited.

### `build-binwalk-wasm.yml` — rebuild + verify on a runner

- Triggers: push to `binwalk` touching `rust/**`, `scripts/build-wasm.sh`, `tests/**`, or the
  workflow file; manual `workflow_dispatch`.
- Steps: checkout → Rust 1.100.1 + `wasm32-wasip1` → install WASI SDK 35 → fetch upstream
  `26713972e3f` + check `patch -p1 --dry-run` → build native binary → `scripts/build-wasm.sh`
  → run `tests/differential.mjs` against the freshly built Wasm module → upload the rebuilt
  engine as the `binwalk-wasm-rebuilt` workflow artifact.
- This is the "compile things on a GitHub runner" path: it proves the shipped Wasm can be
  built from source and passes parity on a clean machine. It does **not** overwrite the
  committed engine, so the browser-tested artifact in `web/wasm/` stays stable (a runner build
  can differ by a few bytes while passing the same parity suite).

### Updating the app

1. Edit source locally (web UI in `web/`, engine in `rust/`).
2. Rebuild (`scripts/build-wasm.sh`) and run the parity tests.
3. `python3 scripts/package-site.py`, deploy the site preview, confirm `/healthz` and the app.
4. Push changes to `binwalk` (or edit docs/source on the branch) and run `sync-artifacts.yml`
   so the branch receives the rebuilt archive. For engine/test changes, let
   `build-binwalk-wasm.yml` run on the runner too.

## 7. AiWebPorts main-branch integration

The port appears as an app in the AiWebPorts main-branch web recreation:

- `branches.json` has a `binwalk` entry (`branch: "binwalk"`, `repoPath: "web"`,
  `entry: "index.html"`, fallback URL to the published preview site).
- `js/branch-apps.js` (`FALLBACK_BRANCH_APPS`) and `branches.json` provide catalog metadata and
  offline fallback links.
- `js/apps/branch.js` adds the `binwalk` iframe mount; `js/apps/index.js` registers it.
- `sw.js` (`PROXY_APPS`) proxies `/binwalk/...` requests to
  `raw.githubusercontent.com/mwahahahahha/AiWebPorts/binwalk/web/...` with correct MIME types
  (including `.wasm.gz` as `application/gzip`).
- `js/data.js` (`APPS`) defines the Binwalk app tile in the GitHub Apps folder with the icon at
  `assets/icons/app-binwalk.svg` (copy of `web/favicon.svg`).
