# JADX Web Port (CheerpJ 5.0)

This branch contains the source, patches, build scripts, documentation and deployable web files for the browser port of **JADX — Dex to Java decompiler** (https://github.com/skylot/jadx).

The port runs the **original JADX Swing GUI** in a modern browser with CheerpJ 5.0 (Java 17). JADX is not rewritten: the Apache-2.0 upstream code is compiled into one fat JAR, with a small browser bridge and two compatibility patches. The web page adds a toolbar, file picker, drag-and-drop, ZIP download and project download around the original GUI.

On the [AiWebPorts](https://github.com/mwahahahahha/AiWebPorts) main site the app appears under **Start → GitHub Apps → JADX**. The main site's service worker proxies `webapps/jadx/*` from this branch (`Jadx/web`) and forwards HTTP Range requests for the JAR.

## Quick start (local)

```bash
node scripts/serve.mjs
# open http://localhost:8080/web/
# optional demo: http://localhost:8080/web/?demo=1
```

A static server must support **HTTP Range** for `jadx-gui-all.jar` (CheerpJ loads the JAR lazily). GitHub raw content, GitHub Pages, Cloudflare Pages, Netlify and Vercel support this; `scripts/serve.mjs` is a small Range-capable server for local use. Browsers need WebAssembly and a desktop-sized viewport. First start downloads the CheerpJ runtime from `cjrtnc.leaningtech.com` and the JAR (69,069,190 bytes) on demand.

## Features

- Original JADX GUI: project tree, decompiled Java tabs (Code / Smali / Bytecode / Simple / Fallback), resources, text search, tree filter, themes, preferences, tabs and menus.
- **Open file** toolbar button, drag-and-drop, `Ctrl+O`, JADX's toolbar folder icon, and `File → Open` / `Add files` all use the browser file picker. APK, DEX, JAR, AAR, class, Smali, XAPK, AAB and JADX project files are accepted (handled by upstream JADX input plugins).
- **Try sample APK** opens the bundled upstream `small.apk`.
- **Export ZIP** (toolbar, `File → Export project`, `Ctrl+Shift+E`) decompiles everything and downloads one ZIP with `sources/` and `resources/`.
- **File → Save project as…** downloads a `.jadx` project file; uploading that `.jadx` file reopens the project in the browser while its inputs remain in browser storage.
- Files stay in the tab: uploads go to CheerpJ `/files`, never to a server.

See [docs/FEATURE_COMPATIBILITY.md](docs/FEATURE_COMPATIBILITY.md) for the full tested/untested/unsupported list and [docs/TESTING.md](docs/TESTING.md) for measured results.

## Layout

| Path | Purpose |
| --- | --- |
| `web/` | Static site (`index.html`, `app.css`, `app.js`, original JADX logos, `sample/small.apk`, `jadx-gui-all.jar` added by CI). |
| `patches/jadx-gui-web.patch` | Git patch against upstream JADX `63356dd4742b4703e991d12e261ce2eb35bd5a77` (WebBridge, `JadxGUI`/`MainWindow` hooks, `InternalTask` fix). |
| `patches/io/.../FloatUtilsFrame.java` | Patched ModernDocking 1.4.9 class (translucency fallback for CheerpJ). |
| `scripts/patch-jar.sh` | Compiles the ModernDocking fix into a built JAR and strips desktop-only native libraries. |
| `scripts/build-local.sh` | Rebuilds `web/jadx-gui-all.jar` locally (needs JDK 17+, git, zip, network). |
| `scripts/serve.mjs` | Local static server with HTTP Range support. |
| `.github/workflows/build-jadx-web.yml` | GitHub Actions workflow that builds the JAR and commits it to `web/jadx-gui-all.jar` on the `Jadx` branch. |
| `tests/` | Playwright smoke/UI/project tests plus AiWebPorts main-site integration checks (`main-site-jadx.mjs`, `sw-range-check.mjs`) used for the recorded results. |
| `docs/` | Technical report, feature compatibility, testing results and asset/license report. |

## Build

**GitHub Actions (used for this branch):** push changes to `patches/`, `scripts/patch-jar.sh` or the workflow on the `Jadx` branch, or run the **Build JADX web JAR** workflow manually. It checks out upstream JADX at the pinned commit, applies the patch, runs `./gradlew :jadx-gui:shadowJar`, runs `scripts/patch-jar.sh`, copies the original JADX logos and upstream `small.apk` into `web/`, and commits the ~66 MB JAR plus those original assets to the branch. The workflow needs `contents: write` permission (declared in the YAML).

**Locally:**

```bash
JAVA_HOME=/path/to/jdk-21 bash scripts/build-local.sh
```

The clean build was verified locally: the patch applies cleanly, Gradle builds, and the patched JAR is 69,069,184 bytes.

## Documentation

- [Technical report](docs/TECHNICAL_REPORT.md) — source investigation, tool research, architecture, patches, main-site integration.
- [Feature compatibility](docs/FEATURE_COMPATIBILITY.md) — what works, caveats, limitations and untested areas.
- [Testing](docs/TESTING.md) — environment, automated tests, measured timings and results.
- [Assets and licenses](docs/ASSETS_AND_LICENSES.md) — original assets, attribution, third-party licenses.

## Credits and license

JADX is Copyright 2015 Skylot and contributors, licensed under Apache-2.0 (see `LICENSE` and `NOTICE`). The port-specific code in this branch is provided under the same Apache-2.0 license. JADX and its logos are reused from the upstream repository.

The browser JVM is [CheerpJ 5.0](https://cheerpj.com/) by Leaning Technologies, loaded from `https://cjrtnc.leaningtech.com/5.0/loader.js`. CheerpJ is not included in this repository. CheerpJ Community Edition is free for personal and non-commercial use; commercial use requires a license from Leaning Technologies (set `licenseKey` in `cheerpjInit` if you have one).
