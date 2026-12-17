# Feature Compatibility Report

Legend: **Works (tested)** = observed in browser tests; **Works (upstream, not separately tested)** = normal JADX feature wired through, not individually exercised in this port's tests; **Limited** = works with documented caveat; **Unsupported** = cannot work in this browser port.

## Startup and runtime

| Feature | Status | Notes |
| --- | --- | --- |
| Launch original JADX Swing GUI | Works (tested) | CheerpJ 5.0, Java 17, patched JADX fat JAR. |
| First-run loading screen and progress | Works (tested) | Custom overlay with original JADX logo; hides on Java `ready`. |
| Start page with recent/open actions | Works (tested) | Renders full start page; toolbar Open and JADX start-page/toolbar Open route to the browser picker. |
| Full-window layout | Works (tested) | JADX window fills the display area in web mode; tested standalone at 1440×900 and inside the AiWebPorts GitHub Apps window (1180×740) on a 1440×900 viewport. |
| CheerpJ display resizing | Works (tested) | `cheerpjCreateDisplay(-1,-1,container)` tracks the container. |
| Startup time | Limited | 45–64 s to `ready` in headless CPU tests (software rendering). Expect slower than desktop. |

## File input

| Feature | Status | Notes |
| --- | --- | --- |
| Open APK via toolbar picker | Works (tested) | `small.apk` and two real FOSS APKs. |
| Open via drag-and-drop | Works (tested) | Synthetic drop of `dropped-small.apk` loaded successfully. |
| Open via JADX `Ctrl+O` | Works (tested) | Native `open-picker` event opens the HTML file chooser. |
| Open via JADX toolbar folder icon | Works (tested) | Same picker bridge. |
| Open via `File → Open files…` / start page buttons | Works (upstream, not separately tested) | Same `openFileDialog()` code path as `Ctrl+O`, which was tested. |
| Open project (`Ctrl+Shift+O`, `File → Open project…`) | Works (upstream, not separately tested) | Routed to browser picker; `.jadx` uploads are supported. |
| Add files (`File → Add files`) | Works (upstream, not separately tested) | Implemented via `add-picker` mode and `MainWindow.addFiles(paths)`; not separately automated. |
| APK | Works (tested) | Small 9.7 KB sample; 2.39 MB / 1,401-class FOSS APK; 8.10 MB / 9,666-class APK (class load only; GUI init very slow). |
| DEX, JAR, AAR, class, Smali, XAPK, AAB, ZIP inputs | Works (upstream, not separately tested) | Upstream input plugins included in the fat JAR; file picker accepts these extensions. Only APK was tested in the browser. |
| Multiple files in one open | Implemented | Bridge supports a file list and duplicate-name handling; single-file flows tested. |
| Built-in CheerpJ upload button | Not tested | CheerpJ's own title-bar upload places files under `/files/uploads`; JADX's Swing file chooser could open them, but the web picker/toolbar is the supported path. |
| Max input size | Limited | Bounded by browser memory and IndexedDB quota; large APKs (>5,000 classes) can take minutes in GUI initialization. |

## Decompiler UI

| Feature | Status | Notes |
| --- | --- | --- |
| Project tree (Source code, Resources, APK signature, Summary) | Works (tested) | Expands, selects, filters. |
| Decompiled Java editor with syntax highlighting | Works (tested) | `MainActivity` opened for `small.apk` and for the 2.39 MB flashlight APK. |
| Editor tabs Code / Smali / Bytecode / Simple / Fallback | Works (upstream, not separately tested) | Tabs visible; Code tab tested. |
| Tree filter | Works (tested) | Typed into CheerpJ Swing field; filtered tree updates. |
| Text search (`Ctrl+Shift+F`, `Auto search`) | Works (tested) | On sample: found `MainActivity` (1 result) and `Hello` (2 results). On the real APK, searching found early results but did not finish within the 12 s window in the CPU test environment. |
| Class search (`Ctrl+N`) | Limited | Browser reserves `Ctrl+N` (new window), so the default shortcut cannot reach JADX. Use `Navigation → Class…` from the menu. |
| Keyboard shortcut overrides | Works (tested) | `Ctrl+O` (open picker), `Ctrl+Shift+F` (text search), `Ctrl+Shift+E` (export) verified. Overrides requested for `Ctrl+O`, `Ctrl+Shift+O`, `Ctrl+F`, `Ctrl+Shift+F`, `Ctrl+S`, `Ctrl+J`, `Ctrl+E`, `Ctrl+Shift+E`, `Ctrl+Shift+P`, `Ctrl+Shift+L`. |
| Browser-reserved shortcuts | Limited | `Ctrl+T`, `Ctrl+N`, `Ctrl+W`, `Ctrl+Shift+A` (and some others depending on browser) cannot be captured; `F5` is not overridden because it reloads the page. Use menus/toolbar for those actions. |
| Find usage, go to declaration, rename, comments, deobfuscation toggle | Works (upstream, not separately tested) | Pure Swing/JADX logic inside the same running GUI. |
| APK signature / Summary views | Works (upstream, not separately tested) | Present in tree; not opened in automated tests. |
| Resource viewer / hex viewer | Works (upstream, not separately tested) | Upstream panels; resources export verified via ZIP. |
| GraphViz DOT rendering | Unsupported | graphviz-java needs J2V8 native V8 libraries, stripped from the browser JAR. Other graph export formats may work but were not tested. |
| Debugger / ADB / Logcat | Unsupported | Requires an external adb binary and device bridge that do not exist in the browser sandbox. |

## Export and project files

| Feature | Status | Notes |
| --- | --- | --- |
| Export ZIP via web toolbar | Works (tested) | `small.apk`: 7,129-byte ZIP with `sources/` + `resources/`. 2.39 MB APK: 2,085,195-byte ZIP, 583 `.java` files, 1,772 entries, `unzip -t` OK. |
| Export via JADX `File → Export project` / `Ctrl+Shift+E` | Works (tested) | Routed to the same ZIP export; `small.zip` downloaded. |
| Export time limit | Limited (fixed) | Upstream per-class timeout was disabled in web mode because CheerpJ is slower; incomplete/canceled exports now produce an error instead of a partial ZIP. |
| Export very large APKs | Not tested | 9,666-class APK GUI initialization did not finish in the test environment; export would be slow and memory-heavy. |
| Save project as `.jadx` (`File → Save project as…`) | Works (tested) | `small.jadx` (426 bytes) downloaded; toast shown. `File → Save project` is enabled by JADX only when the project has unsaved changes; in web mode it uses the same download path. |
| Reopen saved `.jadx` by uploading it | Works (tested) | Uploaded `small.jadx` reopened the project because its input under `/files/jadx-web-files` still existed in browser storage. |
| Open a `.jadx` file made on another machine | Limited | Relative input paths on the desktop do not exist in browser storage; JADX will report missing input files. |
| Save mappings / scripts / custom export directory | Works (upstream, not separately tested) | These still use JADX's Swing `JFileChooser` on the virtual filesystem; only the main save/export flows are bridged to browser downloads. |
| Persistent browser storage | Limited | CheerpJ `/files` is backed by IndexedDB; clearing site data removes saved project inputs and code caches. |

## Clipboard, settings, network and browser matrix

| Feature | Status | Notes |
| --- | --- | --- |
| Copy / paste inside JADX | Limited | `clipboardMode: 'system'` is configured (CheerpJ's system clipboard flow uses Ctrl+C/Ctrl+V). Not individually tested. |
| Preferences dialog (`Ctrl+Shift+P`) | Works (upstream, not separately tested) | Shortcut override requested; dialog not exercised. |
| Theme/font switching (FlatLaf) | Works (upstream, not separately tested) | Bundled themes/fonts remain inside JAR. |
| Update checks / plugin update checks | Disabled | Skipped in web mode to avoid failed background network calls and dialogs. |
| Plugin manager / external plugin downloads | Limited | Built-in plugins are bundled; update/install flows that rely on desktop files/network are not supported or tested. |
| Local-only processing | Works (tested) | No input files leave the tab; only static CheerpJ/GitHub assets are fetched. |
| Chromium desktop | Works (tested) | Playwright Chromium 160 (full build), headless with SwiftShader, 1440×900. |
| Embedded in AiWebPorts main site | Works (tested) | Start → GitHub Apps → JADX opens the branch-app window/iframe; the service worker proxies `webapps/jadx/*` with working HTTP Range responses for the JAR; sample load and ZIP export work inside the iframe. |
| Firefox | Not tested | CheerpJ 5.0 supports modern browsers, but this port was not tested there. |
| Safari / WebKit | Not tested | Not tested. |
| Mobile / touch | Not tested | Swing desktop UI is not designed for small touch screens; not optimized. |
| CheerpJ Community Edition | Limited | Free for personal/non-commercial use; commercial use needs a CheerpJ license. The loader shows CheerpJ's own edition information (console notice observed); set `licenseKey` in `cheerpjInit` if licensed. |

## Known limitations summary

1. **Performance:** the browser JVM is substantially slower than a desktop JVM. Small sample files load in seconds; a 1,401-class APK took ~43 s to become editable and 93.5 s to export in headless CPU testing. An 8.1 MB / 9,666-class APK did not finish GUI initialization within 180 s after class loading. Recommend JADX web for small and medium APKs; use desktop JADX for large apps.
2. **GraphViz DOT rendering** is unavailable because J2V8 native libraries were removed.
3. **Desktop integrations** that need JFileChooser-based paths, adb, or update/plugin download servers are unavailable or untested.
4. **Browser-reserved keys** (`Ctrl+N`, `Ctrl+T`, `Ctrl+W`, etc.) cannot be forwarded to JADX; use menus and toolbar buttons.
5. **First start** downloads the CheerpJ runtime from its CDN and about 21 MB of JAR ranges for the sample path. Startup takes roughly 45–60 s in the test environment.
6. **Clipboard and some dialogs** were not individually verified in tests.
7. **Firefox, Safari and mobile** were not tested.
