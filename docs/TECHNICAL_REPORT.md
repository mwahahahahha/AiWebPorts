# JADX Web Port — Technical Report

## 1. Scope and upstream baseline

| Item | Value |
| --- | --- |
| Upstream project | https://github.com/skylot/jadx |
| Pinned commit | `63356dd4742b4703e991d12e261ce2eb35bd5a77` (2026-12-14, `fix(kotlin-metadata): fix unused expression in parseDefaultMethods filter`) |
| Upstream license | Apache-2.0 (`LICENSE`, `NOTICE`) |
| Build used | Gradle wrapper, `./gradlew :jadx-gui:shadowJar --no-daemon`, Temurin JDK 21 |
| Bytecode target | Java 11 class files, executed on CheerpJ Java 17 |
| Ported artifact | `web/jadx-gui-all.jar`, 69,069,190 bytes (≈65.9 MiB) as committed by the GitHub Actions workflow (local clean build: 69,069,184 bytes; only ZIP timestamps differ), lazy-loaded by the browser |
| Web shell | Static HTML/CSS/JS in `web/` |
| Deployed app id | `jadx` on the AiWebPorts main site, backed by branch `Jadx`, path `web` |

The goal was to reuse the original application, source and assets instead of recreating JADX in JavaScript. The original JADX Swing GUI runs unchanged in the browser apart from a small browser bridge and two compatibility patches.

## 2. Phase 1 — Source investigation

### Languages and build system

- **Java** is the implementation language: 2,041 `.java` files across the full repository; the GUI module alone has 421 `.java` files (`jadx-gui/src/main`).
- **Kotlin** is used for 39 `.kt` files (plugins/tests) and 29 `.kts` Gradle build scripts; 26 `.properties`, 13 `.xml`, plus `.svg`, `.png`, `.tmpl`, `.jadxplugin`, `.raung` test resources and small `.dex`/`.apk` test fixtures.
- Build system: Gradle wrapper (Gradle 9.8.2), Kotlin DSL (`settings.gradle.kts`, `build.gradle.kts`, per-module `build.gradle.kts`). `jadx-gui:shadowJar` produces the executable fat JAR.

### Engine, framework and dependencies

JADX GUI is a Java Swing/AWT desktop application. Main libraries in the GUI fat JAR:

| Component | Version | Role |
| --- | --- | --- |
| FlatLaf (+ fonts) | 3.8; Inter 4.1; JetBrains Mono 2.304 | Look and feel, bundled UI fonts |
| ModernDocking | 1.4.9 | Docking panels/frames (the only dependency needing a source patch) |
| RSyntaxTextArea | 4.0.2 | Code editor with Java/Smali syntax highlighting |
| Gson | 2.15.0 | Project files, settings, bridge commands |
| graphviz-java / J2V8 | 0.18.1 / 4.6.0 | GraphViz DOT rendering for method graphs (native V8 libraries, stripped) |
| apksig (AOSP) | 9.5.3 | APK signature verification |
| RxJava | 3.1.12 / rxjava3-swing 3.1.1 | Background event streams |
| Smali / baksmali | 3.0.10 | Smali input/decompilation |
| JCommander, Logback, commons-lang3/text/io, fontchooser, image-viewer, bined | — | CLI args, logging, utilities, dialogs, hex viewer |

### Platform-specific APIs identified

- **Graphics/input:** AWT/Swing rendering, fonts, menus, dialogs, drag/drop between Swing components, keyboard shortcuts, clipboard, window manager hints. Rendered by CheerpJ's HTML/WebAssembly display.
- **Filesystem:** `java.nio.file` for input files, code caches (`/files/.cache/jadx/...`), exports, projects and settings. CheerpJ maps this to in-memory and IndexedDB-backed virtual filesystems (`/str`, `/files`, `/app`).
- **Concurrency:** background executors (`BackgroundExecutor`, `DecompileTask`, `ExportTask`), `AtomicBoolean.compareAndExchange` (missing CheerpJ native path), RxJava threads.
- **Networking:** update and plugin-update checks (GitHub), plugin downloads, optional adb/logcat debugger. Update checks are disabled in web mode; external binaries do not exist in the browser sandbox.
- **Native libraries:** J2V8 (`libj2v8_linux_x86_64.so`, `libj2v8_win32_x86_64.dll`) and Windows csjni DLLs. These cannot run in the browser and were removed from the JAR.
- **Audio/video/3D:** none.

### Asset inventory (summary, full report in `ASSETS_AND_LICENSES.md`)

- Original JADX logos: `jadx-gui/src/main/resources/logos/jadx-logo.png` (252×252) and `jadx-logo-48px.png` (48×48); staged unmodified into `web/assets/` by the build workflow and used by the web shell. No conversion was necessary.
- UI icons bundled in the JAR (SVG/PNG inside upstream sources and dependencies), Inter and JetBrains Mono fonts inside FlatLaf font artifacts, API database `.ser`, `.jcst` cache data, resource/test files. All remain inside the original JAR.
- Sample input `small.apk` copied from upstream `jadx-cli/src/test/resources/samples/small.apk` into `web/sample/` by the build workflow.
- No textures, models, animations, music or sound assets exist in JADX.

### Existing ports and conversion tools

JADX has no official web build. Its GUI is tightly bound to Swing; rewriting it would discard the original application. Tools investigated:

- **CheerpJ 5.0 (chosen):** a browser JVM that supports Java 17, Swing/AWT, a virtual filesystem and JavaScript native methods. It runs the actual unmodified JAR logic.
- **TeaVM / GWT / J2CL / JWebAssembly:** compile Java to JS/Wasm, but do not provide a full Swing/AWT implementation or the reflection/native surface JADX needs; rewriting the GUI would be an extensive rewrite.
- **GraalVM / LWJGL / LibGDX:** not applicable to Swing desktop software in the browser.
- **Emscripten, Pyodide, Wasmoon, .NET/Unity/Unreal recovery tools, Blender/FFmpeg/etc.:** not relevant; the source is Java with no game/custom-engine assets. No asset conversion was needed.
- **Headless JADX CLI in a Pyodide/WASM JVM:** would lose the original user interface; not chosen.

## 3. Phase 5/6 — Port architecture

```
+--------------------------------------------------------------+
|  web/index.html + app.css + app.js                           |
|  toolbar: Open file | Try sample APK | Export ZIP | status  |
|  boot overlay, drop overlay, toasts, hidden <input type=file>|
+----------------------------+---------------------------------+
                             | cheerpjInit / cheerpjRunMain
                             v
+--------------------------------------------------------------+
|  CheerpJ 5.0 (Java 17, loader from cjrtnc.leaningtech.com)  |
|  /app/webapps/jadx/jadx-gui-all.jar -> origin-relative URL   |
|  /str  (JS -> Java command inbox, in-memory)                |
|  /files (persistent virtual FS, IndexedDB; downloads trigger|
|          browser downloads)                                  |
+----------------------------+---------------------------------+
                             | runs original fat JAR
                             v
+--------------------------------------------------------------+
|  jadx-gui-all.jar = upstream JADX 63356dd + web patch        |
|  JadxGUI -> MainWindow -> full Swing GUI                    |
|  jadx.gui.web.WebBridge: polls /str command JSON, copies     |
|  uploads into /files, calls mainWindow.open/addFiles, runs   |
|  ExportTask, saves projects, calls native notifyBrowser()    |
+--------------------------------------------------------------+
```

### CheerpJ configuration

```js
await cheerpjInit({
  version: 17,
  status: 'none',
  disableScaling: true,
  clipboardMode: 'system',
  javaProperties: ['jadx.web=true'],
  natives: { Java_jadx_gui_web_WebBridge_notifyBrowser },
  overrideShortcuts: (event) => { /* Ctrl+O/F/S/J/E and Ctrl+Shift+O/F/E/P/L */ }
});
cheerpjCreateDisplay(-1, -1, document.getElementById('display'));
cheerpjRunMain('jadx.gui.JadxGUI', '/app' + new URL('jadx-gui-all.jar', document.baseURI).pathname);
```

- `version: 17` was the most reliable CheerpJ runtime for this Swing application.
- `disableScaling: true` avoids truncated fonts on high-DPI displays.
- `clipboardMode: 'permission'` caused an immediate `NotAllowedError` on startup in testing and prevented the GUI from finishing initialization; `'system'` starts correctly and supports copy/paste via CheerpJ's documented Ctrl+C/Ctrl+V integration.
- `/app` maps to the web origin root, not the page directory. The launcher therefore builds `/app` + the full URL pathname, so subpath deployments such as `/webapps/jadx/index.html` work.
- The native callback is an `async` JS function registered under `Java_jadx_gui_web_WebBridge_notifyBrowser`; Java calls `WebBridge.notifyBrowser(event, json)` from its bridge thread.

### Java changes (see `patches/jadx-gui-web.patch`)

1. **New `jadx.gui.web.WebBridge`** (573 lines):
   - Polls `/str/jadx-web-command.json` every 120 ms for `{"id","action","files":[...]}` commands (`open`, `add`, `export`, `ping`).
   - Copies uploaded `/str/jadx-web-inbox-<id>-<n>.bin` files into `/files/jadx-web-files/<id>/<safe-name>` and calls `MainWindow.open(paths)` or `addFiles(paths)` on the Swing EDT. Names are sanitized, de-duplicated and length-limited.
   - Sends `ack` after staging, then `opening`, `loaded` (after JADX finishes loading), `error`, `export-start`, `exported` and `project-saved` events back to JS.
   - **ZIP export:** subclasses `ExportTask` with output under `/files/jadx-web-export/<id>/out`; after the task completes, zips the directory on a background thread and copies the finished archive into `/files/downloads/<project>.zip` (CheerpJ then triggers a browser download). It overrides `timeLimit()` to `0`: upstream JADX's default export timeout (50 ms per class + 5 s) is tuned for desktop JVMs and silently truncated exports in CheerpJ (443 of 583 classes saved before cancellation). With no limit, the same export produced all 583 classes in 93.5 s. If the task is canceled (user or memory pressure) or any jobs are skipped, the bridge reports an error and does not deliver a partial ZIP.
   - **Project save:** saves `.jadx` via `JadxProject.saveAs()` into `/files/jadx-web-projects/<name>.jadx`, copies it to `/files/downloads/`, and notifies JS.
   - **Project upload rewrite:** uploaded `.jadx` files land in a new request directory, so relative input paths (`../jadx-web-files/<old-id>/<file>`) are rewritten to absolute `/files/...` paths when those files exist. This makes download → re-upload of a saved project work.
   - **File picker bridge:** native `open-picker` events let JADX's own Open/Add actions open the HTML file input instead of Swing's `JFileChooser`.
2. **`JadxGUI.java`:** installs `WebBridge` before UI setup when `-Djadx.web=true`, and calls `WebBridge.attach(mw)` after `mw.init()`.
3. **`MainWindow.java`:**
   - Web mode uses full display bounds and ignores saved window positions.
   - Skips update/plugin-update checks in web mode.
   - Routes `openFileDialog()`, `openProjectDialog()` and `addFiles()` to the browser picker.
   - Routes `exportProject()`, `saveProject()` and `saveProjectAs()` to `WebBridge`.
   - Sends `loaded` after the project load finishes; reports load failures (except user-canceled loads).
4. **`InternalTask.java` (CheerpJ compatibility):** `firstUpdate.compareAndExchange(true, false)` threw `UnsatisfiedLinkError: Java_jdk_internal_misc_Unsafe_compareAndExchangeInt` under CheerpJ. It is replaced with the semantically equivalent `firstUpdate.compareAndSet(true, false)` (the flag only ever transitions `true → false`).

### ModernDocking patch (`patches/io/.../FloatUtilsFrame.java`)

ModernDocking 1.4.9 calls `setBackground(new Color(0, 0, 0, 0))` and enables per-pixel translucency for floating panels. CheerpJ throws `UnsupportedOperationException: PERPIXEL_TRANSLUCENT translucency is not supported`. The patched class:

- falls back to an opaque color (`new Color(43, 45, 48)`) when translucency is unsupported;
- returns early from `activate()` when the window cannot be made translucent.

The upstream source is not part of JADX; `scripts/patch-jar.sh` compiles the replacement class against the built JAR with `javac --release 11` and updates the class entry.

### JAR trimming

Desktop native libraries are useless in CheerpJ and cost ~11.7 MB compressed (~33.4 MB uncompressed): `libj2v8_linux_x86_64.so` (6.35 MB compressed), `libj2v8_win32_x86_64.dll` (5.35 MB), plus small csjni Windows DLLs under `META-INF/native/`. `scripts/patch-jar.sh` deletes them after patching, reducing the JAR from ~78 MB to 69,069,184 bytes. J2V8 is only used by graphviz-java; DOT graph rendering is therefore a documented limitation.

### File and command flow

```
Open file:
  JS File API -> arrayBuffer -> cheerpOSAddStringFile('/str/jadx-web-inbox-<id>-<i>.bin')
  -> cheerpOSAddStringFile('/str/jadx-web-command.json', {id, action:'open'|'add', files})
  -> WebBridge poll -> copy to /files/jadx-web-files/<id>/<name> -> ack
  -> SwingUtilities.invokeLater(MainWindow.open/addFiles)
  -> JADX background load -> onOpen -> WebBridge.projectLoaded -> notifyBrowser('loaded')
  -> JS enables Export ZIP.
```

JS serializes commands: a new command overwrites the single `/str` command file only after the previous command was acknowledged. Up to hundreds of file paths can be staged per command.

### Export flow

```
JS 'Export ZIP' -> WebBridge -> ExportTask (background, no time limit)
  -> sources/ + resources/ written under /files/jadx-web-export/<id>/out
  -> onFinish (EDT): if complete and jobsSkipped == 0, background thread zips into
     request dir, copies finished ZIP to /files/downloads/<name>.zip
  -> CheerpJ triggers download; WebBridge notifies 'exported' with name/size
  -> JS toast shows "Export ready" with a "Download again" action using cjFileBlob().
```

### Web shell behavior

- Custom boot overlay with original JADX logo and indeterminate progress; hidden on the Java `ready` event.
- Toolbar buttons disabled until runtime/JADX is ready; Export disabled until a project has loaded.
- `?demo=1` automatically loads `sample/small.apk` once JADX is ready (used by tests).
- Drag-and-drop overlay captures files dropped anywhere on the page.
- Toasts report load/export/project-save errors and successes, with a fallback download button using `cjFileBlob`.
- Footer carries attribution; layout reserves a 26 px strip at the bottom for CheerpJ's notice area.

## 4. Main AiWebPorts integration

To make JADX appear as an app on the main branch HTML, the main repo changes are:

| File | Change |
| --- | --- |
| `branches.json` | New `jadx` catalog entry: branch `Jadx`, `repoPath: web`, `entry: index.html`, `source: github`, license `Apache-2.0`, size hint. |
| `js/branch-apps.js` | Matching fallback catalog entry for offline/initial load. |
| `js/data.js` | `APPS.jadx` metadata (icon `assets/icons/app-jadx.webp`, window 1180×740, GitHub Apps category) and adds `'jadx'` to `START_CATEGORIES` GitHub Apps list. |
| `js/apps/index.js` | Imports `mountBranchApp` and registers `jadx: ctx => mountBranchApp(ctx, 'jadx')` (the generic branch-app mounter; no change to `js/apps/branch.js`). |
| `sw.js` | Adds `jadx: { branch: 'Jadx', root: 'web' }` to `PROXY_APPS`; extends `proxyFetch` to forward `Range` requests to `raw.githubusercontent.com`, reconstruct the `Content-Range` response header (GitHub does not expose it through CORS), return `206 Partial Content` with `Accept-Ranges`/`Content-Length`, and skip caching partial bodies. |
| `assets/icons/app-jadx.webp` | 80×80 WebP downscale (3,656 bytes) of the original 252×252 JADX logo for the Start-menu tile. |

### Service-worker Range support

CheerpJ reads the JAR with HTTP Range requests instead of downloading it whole. The original `sw.js` proxy fetched the complete upstream file and returned `200`, which broke CheerpJ's virtual `/app` file reads. The updated proxy:

- forwards the browser's `Range` header to `raw.githubusercontent.com` when present;
- returns `206 Partial Content` with `Content-Range`, `Content-Length` and `Accept-Ranges`. GitHub's raw host sends `Content-Range` but does not include it in `Access-Control-Expose-Headers`, so a cross-origin service-worker `fetch` cannot read it; the proxy therefore reconstructs `Content-Range` from the requested range and the total size obtained with a cached `HEAD` request (and slices the body itself if an upstream ever answers `200`);
- bypasses the branch Cache Storage lookup/store for Range requests (partial bodies cannot be cached as complete files);
- keeps the previous full-file buffering and optional offline caching for all non-Range assets (HTML, JS, CSS, sample APK, icons).

This is what allows the main site to run the 66 MB JAR straight from the `Jadx` branch without hosting it separately. Verified against the main-site service worker through `/webapps/jadx/index.html` (see `TESTING.md`).

## 5. Performance, memory and network

- **Lazy JAR loading:** CheerpJ requests only the JAR ranges it needs. In the sample flow, 124 HTTP Range requests totalling 20,833,133 bytes of the 69,069,184-byte JAR were fetched (startup + sample load + export + second open).
- **Startup:** 45–64 s to JADX `ready` in the headless CPU-only test container (51–59 s inside the main-site iframe in the final runs). This includes loading the CheerpJ runtime (cached by the CDN between runs within a browser profile) and Swing class initialization.
- **Class loading:** sample APK (8 classes) 2–3 s; 2.39 MB flashlight APK (1,401 classes, 10,123 methods) about 6 s from `opening` to `Loaded classes`, then ~37 s of Swing tree/tab preparation on the CPU renderer.
- **Huge APK warning:** an 8.1 MB APK with 9,666 classes/66,316 methods reached `Loaded classes` in 25 s, but GUI initialization had not completed after 180 s in the headless test environment. Desktop JVMs handle this fine; in CheerpJ the Swing tree/class processing dominates. Users should expect slow loading and possible memory limits on very large apps.
- **Export:** 72 s (old timeout, partial 443 classes) and 93.5 s (no timeout, complete 583 classes) for the 2.39 MB APK; ZIP 2,085,195 bytes. Sample export takes ~1 s.
- **First-load network:** CheerpJ runtime from `cjrtnc.leaningtech.com` plus ~21 MB of JAR ranges for the sample path. With main-site branch cache on, only non-Range assets are cached by the service worker; the JAR is re-fetched lazily via Range.

## 6. Security and privacy

- Decompilation runs entirely in the browser tab. Uploaded files are written only to CheerpJ's virtual filesystem (`/str`, `/files`), and nothing is sent to an application server.
- The only external requests are the CheerpJ loader/runtime CDN, GitHub raw content via the main-site service worker (static files), and optional links opened by the user. JADX's own update checks are disabled in web mode.
- Exported files and saved projects are delivered with normal browser downloads.

## 7. Reproducibility

- Upstream commit pinned in `.github/workflows/build-jadx-web.yml` and `scripts/build-local.sh`.
- `patches/jadx-gui-web.patch` applies cleanly to that commit (verified with `git apply --check` and a clean checkout build).
- Clean local build produced the same 69,069,184-byte JAR structure and identical `WebBridge.class` hash; only ZIP timestamps differ.
- The branch workflow commits the rebuilt JAR plus the original logos (`web/assets/jadx-logo.png`, `web/assets/jadx-logo-48.png`) and upstream `web/sample/small.apk` to the `Jadx` branch with `[skip ci]` to avoid rebuild loops. Workflow run `50094522648` produced commit `05781419dc`; the committed JAR is 69,069,190 bytes with SHA-256 `acb672d46bbada20ffc503afd3cc24ca0e93418d7ce183a512ef697275a807d5`, and the staged logos/sample match the upstream SHA-256 values.
