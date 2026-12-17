# Build and deployment guide

## 1. Prerequisites

- **WebAssembly build:** Emscripten SDK 5.0.x (`emcc` on `PATH`, `EMCC=/path/to/emcc`, or installed at `/tmp/tools/emsdk` / `~/emsdk`), Python 3.10+, network access.
- **Running locally:** any static HTTP server. Node.js 18+ is used by `server.mjs`.
- **Tests:** Node.js 18+; Playwright + Chromium for the browser test.
- **Deployment:** Freebuff Sites (used here) or any static host. A GitHub repository can keep the sources; the included Actions workflow syncs binary artifacts from the deployed site.

## 2. Rebuilding the WebAssembly and Python artifacts

```bash
scripts/build_all.sh
```

The script exports `EMCC` if it finds an Emscripten installation and runs:

1. `scripts/build_pyvex_wasm.py`
   - Downloads the pyvex 9.2.99 sdist into `build/cache`, compiles VEX C sources with `emcc -O2 -fPIC -fwasm-exceptions`, links `build/wasm/libpyvex.so` as an Emscripten side module (`-sSIDE_MODULE=2 -sSUPPORT_LONGJMP=wasm`) with exports from `scripts/pyvex_exports.txt` (1260 symbols), and applies the wasm32 patches to the pyvex Python package.
2. `scripts/build_capstone_wasm.py`
   - Fetches Capstone 5.0.0.post1, builds the x86/ARM/AArch64/MIPS/PowerPC/SystemZ/RISC-V backends (40 C sources) with the same side-module flags, exports 20 `cs_*` functions, and patches the Python capstone loader.
3. `scripts/build_python_wheels.py`
   - Downloads the pinned pure-Python wheels (sha256 verified using `scripts/packages.lock.json`), repacks angr/pyvex/capstone, builds `CppHeaderParser`, `mulpyplexer` and the `psutil-5.9.8+wasm.1` shim, and writes `web/wheels/*.whl` plus `web/wheels/packages.json`.

Intermediate native files are written under `build/` (git-ignored). The browser build does not need them after the wheels are produced.

To build only one stage:

```bash
EMCC=/path/to/emcc python3 scripts/build_pyvex_wasm.py
EMCC=/path/to/emcc python3 scripts/build_capstone_wasm.py
python3 scripts/build_python_wheels.py
```

## 3. Run locally

```bash
node server.mjs
# open http://127.0.0.1:3003/
```

`server.mjs` serves `web/` with correct MIME types, Range support, cache headers and `/healthz`; environment variables: `PORT` (default 3003), `HOST` (default `0.0.0.0`), `ACCESS_LOG=1`.

The page must be served over HTTP(S), not `file://`. Boot fetches Pyodide 314.0.8 from jsDelivr; wheels are loaded from `web/wheels/`.

To self-host Pyodide (no CDN): download the Pyodide 314.0.8 `full/` distribution into `web/pyodide/`, then change the import and `PYODIDE_BASE` in `web/js/worker.js` to `new URL("../pyodide/", import.meta.url).href` and add the directory to `web/`. Package sizes grow by roughly 20-30 MB.

## 4. Tests

```bash
# Engine regression (Node + Pyodide): 10 checks, ~12 s
cd tests
npm install
npm test

# Browser smoke test (Playwright + Chromium)
npx playwright install chromium
npm run test:browser
# or against a deployment: SITE_URL=https://... npm run test:browser
```

`npm install` in `tests/` installs the `pyodide` npm package matching the CDN runtime and `playwright` (declared in `devDependencies`); `npx playwright install chromium` downloads the browser binary once. `npm test` runs the engine regression test; `npm run test:browser` runs the browser smoke test against `server.mjs` (or set `SITE_URL=https://...` to test a deployment).

## 5. Package for static hosting

```bash
python3 scripts/package_site.py
```

Copies `web/` and `docs/` into `site/assets/`, verifies that every wheel listed in `web/wheels/packages.json` exists and that every file is below 25 MiB. Current output: 83 files, 28.7 MiB, largest file 6.4 MiB (`z3_solver-5.3.3.0-py3-none-pyemscripten_2026_0_wasm32.whl`). `site/assets/` is generated and git-ignored.

## 6. Deploy to Freebuff Sites

Site ID (stored in `site/site-id.txt`): `cf6ac576-eb15-4ee8-a8e3-c9dfb3c2f549`.

Manifest `sites-manifest.json`:

```json
{
  "entrypoint": "site/worker.js",
  "compatibilityDate": "2026-12-16",
  "modules": [{ "name": "site/worker.js", "type": "esm", "path": "site/worker.js" }],
  "assetsDirectory": "site/assets",
  "spa": false
}
```

- **Preview environment:** https://angr-9-2-99-web-port-kukctc-preview.freebuff.site (deployed and tested).
- **Production environment:** https://angr-9-2-99-web-port-kukctc.freebuff.site (created, not published; publish requires the site owner's approval in the Sites panel or via `set_published`).

Steps for a redeploy:

1. `python3 scripts/package_site.py`
2. Deploy `sites-manifest.json` to the `preview` environment with a new `requestId`.
3. Verify: `curl https://angr-9-2-99-web-port-kukctc-preview.freebuff.site/healthz`, load `/` in a browser, confirm boot and sample analysis.

Worker behaviour (`site/worker.js`):

- `GET /` serves `index.html` with `Cache-Control: no-cache`.
- Static files are served through `env.ASSETS.fetch` with overridden cache headers and MIME fallbacks (`.whl` octet-stream, `.py` text/x-python, `.ttf` font/ttf, etc.).
- `Range` requests return `206 Partial Content` (single range, including suffix ranges); invalid ranges return `416`; `HEAD` is supported.
- `/wheels/*` (except `packages.json`) and `/assets/*` get `Cache-Control: public, max-age=604800` / `86400`; `/js`, `/css`, `/py`, `/samples`, `/docs` get `no-cache`.
- `/healthz` returns `{"ok":true,"service":"angr-web-port"}`.
- Only `GET`/`HEAD` are allowed (405 otherwise).

If the site ID is lost, create a new site with `sites create` and write the new UUID into `site/site-id.txt`.

## 7. Deploy to other static hosts

Upload the contents of `web/` (or `site/assets/`, which also includes `/docs`) to GitHub Pages, Cloudflare Pages, Netlify, Vercel or any static host:

- HTTPS is required (Web Workers + WebAssembly).
- HTTP `Range` is not required for normal operation (the worker adds it for convenience); plain static servers work because the app only fetches whole wheels and the runner.
- Ensure `.whl`, `.so`-inside-wheel and `.py` files are served as binary/plain content appropriately; the app reads wheels as `ArrayBuffer`, so `application/octet-stream` is fine.
- The Pyodide 314.0.8 CDN must be reachable, or self-host Pyodide as described above.
- Do not enable a Content-Security-Policy that blocks `cdn.jsdelivr.net`, `blob:`, or WebAssembly compilation (`'wasm-unsafe-eval'`).

## 8. GitHub branch and artifact sync

Repository: `mwahahahahha/AiWebPorts`, branch `angr`.

Committed directly (text): `README.md`, `docs/*.md`, `web/index.html`, `web/css/`, `web/js/`, `web/py/angr_runner.py`, `web/wheels/packages.json`, `scripts/`, `tests/`, `site/worker.js`, `site/site-id.txt`, `sites-manifest.json`, `server.mjs`, `testdata/crackme.c`, `.gitignore`, `.github/workflows/sync-artifacts.yml`.

Materialized by GitHub Actions (`.github/workflows/sync-artifacts.yml`): the workflow downloads the text source archive `/source/angr-web-port-source.tar.gz` (written by `scripts/package_site.py`, containing all sources, scripts, configs, tests and reports) and extracts it over the branch, then runs `scripts/pull_artifacts_from_site.py` to fetch the binary outputs from the public preview site (`SITE_URL`): `web/wheels/*.whl`, `web/assets/**`, `web/samples/crackme`, `docs/screenshots/*.png`. It commits with `GITHUB_TOKEN` (`permissions: contents: write`) when files changed and stops when the tree is already in sync. It runs on pushes to `angr` that touch the workflow, the sync script or `packages.json`, and on manual `workflow_dispatch`. To refresh the branch after a new deployment, re-run the workflow (or push a touch to one of the trigger paths). If the preview site URL changes, update `SITE_URL` in the workflow. This means the GitHub branch is a mirror of what was deployed; the independent rebuild path from upstream sources remains `scripts/build_all.sh`.

`site/assets/source/angr-web-port-source.tar.gz` is generated by `scripts/package_site.py` and excluded from the binary-artifact list (the workflow extracts it directly).

Full rebuild path from upstream sources remains `scripts/build_all.sh`; it does not depend on the preview site.

## 9. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| Boot stops at "Loading Pyodide" | CDN blocked/offline; check network access to `cdn.jsdelivr.net` or self-host Pyodide |
| `Cannot load wheels/packages.json` | Server root is wrong (serve `web/`, not the repo root) |
| Import error mentioning `pycparser` | Old wheels were installed; run `scripts/build_python_wheels.py` and redeploy |
| `libcapstone.so`/`libpyvex.so` not found | Wheels were mixed with upstream x86 wheels; rebuild with `scripts/build_all.sh` |
| Browser console shows CSP errors | Allow `cdn.jsdelivr.net` and `'wasm-unsafe-eval'` in CSP |
| GitHub workflow `sync` has nothing to push | Check the run log; ensure the preview site is reachable and `SITE_URL` is current |
| GitHub workflow push is rejected for modifying a workflow file | `GITHUB_TOKEN` cannot update `.github/workflows/*`; keep the workflow file in the source archive identical to the branch copy (or update it with a normal user push) |
