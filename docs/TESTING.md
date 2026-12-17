# Testing Results

## Environment

| Item | Value |
| --- | --- |
| Date | 2026-12-17 |
| Browser | Chromium 160 via Playwright 1.x, `channel: 'chromium'` (full browser, headless mode) |
| Rendering | SwiftShader software rendering in a CPU-only Linux container (no GPU) |
| Viewport | 1440×900 |
| Runtime | CheerpJ 5.0, Java 17, loader from `https://cjrtnc.leaningtech.com/5.0/loader.js` |
| Build JDK | Temurin JDK 21.0.13.1+2; Gradle wrapper builds `:jadx-gui:shadowJar` |
| Local server | `scripts/serve.mjs` (HTTP Range support) |
| Main-site test | Local copy of the AiWebPorts main site with the updated `sw.js`, served over localhost so the service worker runs |

All timings below are from the CPU-only headless environment and include Swing rendering overhead. They are not a prediction of desktop GPU browser speed, which was not measured.

## 1. Build verification

| Check | Result |
| --- | --- |
| `git apply --check patches/jadx-gui-web.patch` on clean upstream `63356dd` | Passed |
| Clean checkout `./gradlew :jadx-gui:shadowJar --no-daemon` after patch | BUILD SUCCESSFUL (24 s with warm Gradle cache) |
| `scripts/patch-jar.sh` on clean build | Passed; local output 69,069,184 bytes; `WebBridge.class` SHA-256 identical to the tested JAR |
| GitHub Actions workflow | First run `50089008263` failed (web output directory did not exist at checkout); fixed with `mkdir -p web`. Run `50090107699` succeeded, then run `50094522648` succeeded after adding asset staging. Both committed the JAR to the `Jadx` branch (commit `05781419dc`, `[skip ci]`). |
| `web/jadx-gui-all.jar` on branch | 69,069,190 bytes (≈65.9 MiB), SHA-256 `acb672d46bbada20ffc503afd3cc24ca0e93418d7ce183a512ef697275a807d5`; raw URL returns `200` with `Accept-Ranges: bytes`, and `Range: bytes=0-99` returns `206` with `Content-Range: bytes 0-99/69069190`. Contains `jadx/gui/web/WebBridge.class` and the patched `FloatUtilsFrame.class`; desktop native libraries were stripped. |
| Original branch assets | `web/assets/jadx-logo.png` (15,610 bytes), `web/assets/jadx-logo-48.png` (6,975 bytes) and `web/sample/small.apk` (9,886 bytes) staged from the pinned upstream checkout by the workflow; SHA-256 equals the upstream copies. |

## 2. Smoke test — `tests/smoke.mjs`

Sequence: start page, sample load, export, toolbar picker.

| Step | Result |
| --- | --- |
| `ready` event / boot overlay hidden | Passed; 45–64 s across recorded runs (52.0 s run 1, 54.8 s run 2, 63.8 s with the packaged branch server, etc.) |
| Start page fully rendered | Passed (captured 6 s after `ready`; immediate 1.5 s screenshot was still painting) |
| Try sample APK (`small.apk`, 9,886 bytes) | Passed; `Loaded classes: 8, methods: 2, instructions: 20`; `loaded` event fired 2–3 s after log "Loaded classes" and ~20 s after opening in the slow headless renderer |
| Export ZIP via toolbar | Passed; downloaded `small.zip` (7,129 bytes); `unzip -t` OK; contains `sources/io/github/skylot/android/smallapp/MainActivity.java` and `resources/AndroidManifest.xml` |
| Open file via toolbar button + HTML file chooser | Passed; `small.apk` re-opened and decompiled |
| JAR network usage for whole flow | 124 HTTP 206 responses, 20,833,133 bytes of 69,069,184 |

## 3. UI, shortcuts and export tests — `tests/ui-actions.mjs`

Sequence: auto demo load, tree expansion, open class, tree filter, text search, JADX export action, JADX open picker, drag-and-drop.

| Step | Result |
| --- | --- |
| Auto-load with `?demo=1` | Passed (`small.apk` loaded once JADX ready) |
| Expand Source code → package → double-click `MainActivity` | Passed; decompiled Java shown with syntax highlighting |
| Tree filter typed via keyboard (`MainActivity`) | Passed; tree filtered to matching nodes |
| Text search (`Ctrl+Shift+F`) for `MainActivity` | Passed; dialog opened, search executed, 1 result found |
| Text search replace with `Hello` | Passed; 2 results found (code + string resource) |
| `Escape` closes search dialog | Passed |
| `Ctrl+Shift+E` (JADX export action, after focusing editor) | Passed; native `export-start`/`exported` events; downloaded `small.zip` (7,129 bytes) |
| `Ctrl+O` (after focusing editor) | Passed; native `open-picker` event and HTML file chooser opened |
| JADX toolbar folder icon | Passed; HTML file chooser opened |
| Synthetic drag-and-drop of `dropped-small.apk` | Passed; loaded with project name `dropped-small` |
| Window focus note | After closing a modal search dialog, keyboard shortcuts only reached JADX once the window/editor was clicked again; this is normal Swing focus behavior in the embedded display |

## 4. Save project and reopen — `tests/save-project.mjs`

| Step | Result |
| --- | --- |
| `File → Save project as…` | Passed; native `project-saved`; downloaded `small.jadx` (426 bytes) |
| Project JSON path rebasing | Saved file stored `"files": ["../jadx-web-files/<id>/small.apk"]`; upload rewrite resolved it to `/files/jadx-web-files/<id>/small.apk` |
| Re-upload downloaded `.jadx` via toolbar picker | Passed; project reopened, `Loaded classes: 8`, `loaded` event in ~14 s. Before the path-rewrite fix, JADX showed "File from project not found" |
| `File → Save project` | Disabled by upstream JADX when the project has no unsaved changes (expected upstream behavior); web mode uses the same download path when enabled |

## 5. Real APK tests

### 5.1 Simple-Flashlight 3.1.0 (FOSS, GPL-3.0; test fixture not shipped)

Downloaded from the app's GitHub release, 2.39 MB APK, 1,401 classes / 10,123 methods / 283,441 instructions.

| Step | Result |
| --- | --- |
| Upload via toolbar picker (2.39 MB) | Passed; upload + copy staged in ~0.5 s |
| JVM ready → `loaded` | 43.3 s from upload to `loaded` (JVM start separate: 44.8 s); log: `Loaded classes: 1401...` at +6 s, `loaded` event after tree/tab preparation |
| Filter tree for `MainActivity`, expand package, open class | Passed; `MainActivity.java` decompiled with syntax highlighting |
| Text search for "Flashlight" | Dialog opened; initial 2 results shown; search still running (5%) at 12 s in CPU environment — not waited to completion |
| Export ZIP via web toolbar | Passed after timeout fix; 93.5 s; 2,085,195 bytes; 583 `.java` files including `activities/MainActivity.java` and `SettingsActivity.java`; 1,772 ZIP entries; `unzip -t` OK |
| Before timeout fix | Upstream timeout (34 s for 583 classes) canceled export with 443 `.java` files; the port now detects skipped jobs and removes the time limit |

### 5.2 Privacy-Friendly-Notes 2.2.2 (FOSS, GPL-3.0; test fixture not shipped)

8.10 MB APK, 9,666 classes / 66,316 methods / 1,615,974 instructions.

| Step | Result |
| --- | --- |
| Upload via toolbar picker | Passed quickly |
| Class loading | Passed; `Loaded classes: 9666...` about 25 s after upload |
| GUI tree initialization | **Did not finish within 180 s** after the upload in the CPU-only headless environment; progress bar remained active. No `loaded` event before test timeout. This is recorded as a performance limitation for very large APKs. |

## 6. Main-site integration and service-worker proxy

The main-site changes (`branches.json`, `js/data.js`, `js/apps/index.js`, `js/branch-apps.js`, `sw.js`, `assets/icons/app-jadx.webp`) were tested with a local copy of the AiWebPorts main site on localhost, served by `scripts/serve.mjs`-style static hosting so the service worker runs. The page was loaded at 1440×900 in Playwright Chromium 160; it registered the service worker and fetched the live `branches.json` catalog from `raw.githubusercontent.com`. The same main-site files are on the `main` branch; a later ILSpy app commit by another author touched some of the same shared files, and GitHub API checks of `main` confirmed that `sw.js` still contains both `ilspy` and `jadx` with the Content-Range logic, and that `js/data.js`, `js/branch-apps.js`, `js/apps/index.js` and `branches.json` contain the `jadx` entry alongside `ilspy`. The live production URL was not tested (the repository does not state one).

| Check | Result |
| --- | --- |
| Main-site boot and service worker | Passed; desktop ready ~7 s, service worker controlling the page, catalog fetched from GitHub (ids incl. `jadx`). |
| JADX appears in Start → GitHub Apps | Passed; GitHub Apps view showed 9 tiles in the local snapshot (JADX plus the 8 other apps present there). JADX tile label `JADX`, icon `assets/icons/app-jadx.webp` loaded (`naturalWidth > 0`), `GitHub Apps` pill active. A screenshot showed the original JADX logo in the tile grid. |
| Launching JADX from the tile | Passed; opened the branch-app window titled “JADX (GitHub)” and its iframe at `/webapps/jadx/index.html` (proxied by the service worker from `Jadx/web`) at 6.3 s. Initial logo assets 404ed before the workflow staged them; after staging, `sw-range-check.mjs` confirmed `index.html` (4,171 bytes), `assets/jadx-logo.png` (15,610), `assets/jadx-logo-48.png` (6,975), `sample/small.apk` (9,886) and `app.js` (19,347) all return 200 through the proxy, and the test screenshots showed the logos rendered. |
| Service worker proxies `web/jadx-gui-all.jar` Range requests | Passed; direct browser fetch of `/webapps/jadx/jadx-gui-all.jar` returned `206` with `Content-Range: bytes 0-99/69069190` (100 bytes) and `bytes 100-199/69069190` (100 bytes), `Accept-Ranges: bytes`. In the final full iframe run, Playwright recorded 124 responses for `webapps/jadx/jadx-gui-all.jar`, all status 206, e.g. `Content-Range: bytes 0-0/69069190` (1 byte), `bytes 68943872-69069189/69069190` (125,318 bytes), with `X-Win11-Branch-Source: Jadx/web/jadx-gui-all.jar`. CheerpJ started successfully: JADX status `Ready` at 51.3 s. |
| Sample load and export inside the main-site iframe | Passed; `Try sample APK` loaded `small.apk` at 73.8 s; `Export ZIP` downloaded `small.zip` (7,129 bytes, ZIP magic OK) at 75.0 s. A screenshot of the loaded state showed the original JADX Swing GUI with the `small.apk` project tree inside the branch-app window; the post-export screenshot showed the “Export ready — small.zip (7.0 KB) was saved to your browser downloads” toast. |
| Raw main content | `branches.json` lists `jadx` (branch `Jadx`, `repoPath: web`, entry `index.html`, source `github`); `assets/icons/app-jadx.webp` is 3,656 bytes served as `image/webp` and is identical to the generated icon. |

The integration test scripts are shipped in this branch as `tests/main-site-jadx.mjs` (full iframe flow) and `tests/sw-range-check.mjs` (proxy and Range check). Early attempts of this test failed because the script clicked `#start-btn` (the main site uses `[data-tb="start"]`), then because the logos/sample were not yet staged and GitHub did not expose `Content-Range` through CORS, then because the JAR URL filter in the script was too narrow. The final run passed with the results above.

## 7. Automated tests in this branch

`tests/` contains the Playwright scripts used for the flows above, adapted to read the deployed/local URL from an argument:

```bash
cd tests
npm install
npx playwright install chromium
node smoke.mjs http://127.0.0.1:8080/web/index.html
```

- `smoke.mjs` — boot, ready, sample load, toolbar export + ZIP sanity, toolbar file picker.
- `ui-actions.mjs` — tree/code view, filter, text search, JADX export and open actions, drag-and-drop.
- `save-project.mjs` — save project download, re-upload reopen.
- `real-apk.mjs` — parameterized (`TEST_APK=/path/to/app.apk`) real-APK load and export test.
- `main-site-jadx.mjs` — AiWebPorts main-site integration test: Start → GitHub Apps → JADX tile, iframe launch, service-worker Range proxy, sample load and ZIP export inside the iframe. It expects the main-site HTML/JS/`sw.js` to be served on `http://127.0.0.1:8090/` by default (pass another base URL as the first argument); the service worker then loads the JADX branch build from GitHub.
- `sw-range-check.mjs` — quick service-worker proxy check against the same base URL: JAR Range requests must return 206 with the correct `Content-Range`, and `index.html`, logos, `app.js` and `sample/small.apk` must return 200.

Notes: the tests use Chromium's full build (`channel: 'chromium'`) and require Linux libraries/fonts if run in a minimal container. Timings are not asserted; the tests assert state transitions, downloads and ZIP structure. Logs, screenshots and downloaded ZIPs are written under `tests-out/`.

## 8. Not tested

- GPU-accelerated browsers, Firefox, Safari/WebKit and mobile devices.
- Clipboard copy/paste in and out of JADX.
- Preferences dialog, theme switching, rename/comment/deobfuscation actions, plugin manager, mappings/scripts dialogs, Swing JFileChooser-based secondary saves.
- DEX/JAR/Smali/AAR/class inputs directly (APK inputs were tested).
- APKs larger than the 9,666-class test above, and exporting that large APK.
- Opening a `.jadx` project created on another machine or after clearing browser site data.
