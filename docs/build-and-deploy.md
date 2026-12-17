# Build and deploy guide

## 1. Local build

Prerequisites: **Node.js 22+** and npm (tested with Node 24.22.1). No C/C++ toolchain, Emscripten or Python is needed because the WebAssembly engine ships prebuilt in `@goodtools/wiregasm@2.1.0`.

```sh
npm ci
npm run assets      # validate assets + regenerate docs/asset-manifest.json / asset-inventory-table.md (optional)
npm test            # 18 engine regression checks
npm run build       # vue-tsc --noEmit && vite build -> dist/
npm run preview     # static preview of dist/ at http://localhost:4173
```

`npm run dev` starts Vite on port 3000.

What happens automatically:

- `predev` / `prebuild` run `node scripts/derive-logo.mjs` (creates `public/logo/wslogo-outlined.svg` from `wslogo.svg`) and `node scripts/sync-engine.mjs` (copies `wiregasm.wasm.gz`, `wiregasm.data.gz` from `node_modules/@goodtools/wiregasm/dist` into `public/engine/` and writes `engine.json`).
- Vite uses `base: './'`, so all URLs in `dist/` are relative to the page. The build can be hosted at a domain root or under any sub-path.
- `public/` is copied to `dist/` (icons, logo, licences, samples, engine). `dist/index.html` references hashed `./assets/*` JS/CSS and the worker bundle.

### Output size

| Item | Approx. size |
| --- | ---: |
| `assets/index-*.js` (Vue + app) | ~252 kB |
| `assets/index-*.css` | ~61 kB |
| `assets/wiregasm.worker-*.js` | ~167 kB |
| `engine/wiregasm.wasm.gz` | 21.5 MB |
| `engine/wiregasm.data.gz` | 0.52 MB |
| `icons/`, `logo/`, `licenses/`, `samples/` | ~0.6 MB |
| **Total `dist/`** | **~23 MB** |

The engine `.gz` files are fetched once at runtime and stored in the Cache API under `wireshark-web-engine-wiregasm-2.1.0`; later loads are served from that cache.

## 2. Branch layout (AiWebPorts `Wireshark`)

The port source lives at the root of the `Wireshark` branch, mirroring the other AiWebPorts branch apps:

```
.github/workflows/build.yml   CI: install, test, build, commit web/
index.html                    Vite HTML entry (source)
src/                          Vue/TypeScript UI + worker
public/                       icons, logo, licences, samples (public/engine is gitignored)
scripts/                      sync-engine.mjs, derive-logo.mjs, asset-manifest.mjs
tests/engine-regression.mjs   Node regression tests
docs/                         reports, screenshots, exports, manifests
package.json / package-lock.json
vite.config.ts / tsconfig.json
LICENSE / NOTICE / README.md
web/                          production build (generated; index.html, assets/, engine/, icons/, logo/, licences/, samples/)
```

The main AiWebPorts Windows 11 shell proxies `webapps/wireshark/<path>` to `https://raw.githubusercontent.com/mwahahahahha/AiWebPorts/Wireshark/web/<path>` via `sw.js`:

```js
const PROXY_APPS = {
  retdec: { branch: 'RetDec', root: 'web' },
  angr: { branch: 'angr', root: 'web' },
  mindustry: { branch: 'mindustry', root: 'site' },
  wireshark: { branch: 'Wireshark', root: 'web' },
};
```

`branches.json`, `js/branch-apps.js` (`FALLBACK_BRANCH_APPS`), `js/data.js`, `js/apps/branch.js`, `js/apps/index.js`, `js/apps/terminal.js` and `js/copilot/tools.js` register the app (`wireshark`) so it appears in the Windows 11 Start menu and the GitHub Apps list.

## 3. GitHub Actions workflow

`.github/workflows/build.yml` runs on `workflow_dispatch` and on pushes to `Wireshark` (ignoring generated `web/**`, docs-only and README changes to avoid loops):

1. Checkout the branch (`actions/checkout@v4`).
2. Set up Node 22 (`actions/setup-node@v4` with npm cache).
3. `npm ci`.
4. `node tests/engine-regression.mjs`.
5. `npm run build` (runs logo derivation, engine sync, `vue-tsc --noEmit`, Vite build).
6. Upload `dist/` as an artifact (`wireshark-web-build`, 14 days retention).
7. Replace `web/` with `dist/` contents, configure `github-actions[bot]` git identity, commit if changed and push back to the same branch with `[skip ci]` in the message.

Workflow permissions: `contents: write`; `GITHUB_TOKEN` is the default Actions token, no user secret required. The commit adds roughly 22 MB to `web/engine/`, well below GitHub's 100 MB per-file limit (`wiregasm.wasm.gz` is 21.5 MB).

If the workflow needs a manual rerun, use **Actions → Build Wireshark Web → Run workflow** on branch `Wireshark`, or call `GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT` with `workflow_id: "build.yml"`, `ref: "Wireshark"`.

## 4. Static hosting

The built `web/` (or local `dist/`) directory is a plain static site with relative URLs. It can be deployed to GitHub Pages, Cloudflare Pages, Netlify, Vercel or any HTTP server.

Recommended headers (optional but useful):

- `engine/*.gz` is already precompressed; do **not** add `Content-Encoding: gzip` unless you configure the server to serve it as encoded — the app inflates it itself with `DecompressionStream('gzip')`. Serving it as an opaque binary (`application/gzip` or `application/octet-stream`) is correct.
- Long cache lifetime for `assets/*` (hashed filenames) and `engine/*.gz`; the app has a fallback Cache API layer even when HTTP caching is absent.
- HTTPS is required for service-worker proxying (AiWebPorts), Clipboard API and some storage features.

### AiWebPorts proxy details

- Main shell registers `sw.js`, which intercepts only `<scope>/webapps/*` requests on the same origin.
- Paths such as `webapps/wireshark/index.html` are fetched from raw.githubusercontent.com; MIME types are assigned by `mimeFor()` in `sw.js` (`js`, `css`, `svg`, `png`, `gz`, `json`, etc.). If the main `sw.js` changes, browsers need the updated service worker to activate (the existing app handles registration).
- The app itself uses relative URLs (`./assets/...`, `./icons/...`, `./engine/...`, `./logo/...`, `./samples/...`) so it works under `webapps/wireshark/`.
- Optional offline cache: the main AiWebPorts shell has a “Cache: On/Off” button per GitHub branch app. Wireshark's own engine is additionally cached in the page's Cache API.

## 5. Verification checklist after deployment

1. `https://raw.githubusercontent.com/mwahahahahha/AiWebPorts/Wireshark/web/index.html` returns the built HTML.
2. `web/engine/wiregasm.wasm.gz` (21,500,452 B) and `web/engine/wiregasm.data.gz` (523,229 B) exist.
3. Open the main AiWebPorts HTML over HTTPS/localhost; **Wireshark** appears in the Start menu under GitHub Apps with its shark-fin icon.
4. Open Wireshark from the main shell: the window shows the Wireshark Web welcome page; engine reaches “Wireshark 5.0.0 dissection engine ready · 3,154 protocols loaded”; opening the HTTP sample shows 43 packets and real dissections.
5. `web/` must include `assets/*`, `engine/*`, `icons/*`, `logo/*`, `licenses/*`, `samples/*`; missing `samples/` only disables welcome sample cards, missing `engine/` breaks dissection.

## 6. Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| “Could not download the WebAssembly engine (HTTP 404)” | `web/engine/wiregasm.wasm.gz` missing — rerun the workflow or `npm run sync:engine` + rebuild. |
| Worker fails with bare specifier `ws`/`fs` | Vite aliases missing/misconfigured; see `vite.config.ts` node stub alias and `src/shims/node-stub.ts`. |
| Blank logo on welcome | `public/logo/wslogo-outlined.svg` missing — run `npm run derive:logo` (predev/prebuild do this). |
| PDF/asset loading blocked | `base: './'` expects relative asset URLs; ensure `index.html` is served from the same directory as `assets/`. |
| Service worker proxy 404 | `PROXY_APPS.wireshark` missing in main `sw.js` or branch `web/` not yet built. |
| Preferences changes vanish after reload | Known limitation: engine prefs/protocol toggles are session-scoped; UI appearance prefs persist in localStorage. |
