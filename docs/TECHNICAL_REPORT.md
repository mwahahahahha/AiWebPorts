# Technical report — Mindustry → Web

## 1. Source investigation

### 1.1 Repository and languages

- **Source:** https://github.com/Anuken/Mindustry, pinned to commit `17012d61d9e4c3cbd9820d87e81c24495486ac53` (**v160.7**, October 2026).
- **Primary language:** Java 17 (game logic, UI, world simulation, rendering setup, networking, tools).
- **Other languages in the build:** Groovy (Gradle build scripts), Kotlin (Gradle plugin and kapt annotation processing; no gameplay Kotlin), GLSL (shaders), JavaScript (logic scripts and the web host), C/C++ (Arc native libraries, FreeType, SoLoud), Python (port tooling).
- **Engine/framework:** **Arc**, Anuken’s Java game framework (`Anuken/Arc`, commit `7445105cd2683daf5b9ac7033ebb07265d3e814d`). Arc provides the application loop, scene graph, 2D/3D graphics, audio, input, files, networking and platform backends. Mindustry is not built on Unity, Unreal, Godot or libGDX directly; Arc has a libGDX-like API and its own backends.
- **Build system:** Gradle 9.3.1 wrapper. Mindustry’s `core` module uses Java annotation processing through Kotlin kapt to generate `mindustry.gen.*` (entities, packets, `Sounds`, `Tex`, `Icon`, etc.). Arc is included as a local composite build when `../Arc` exists. Rhino is built locally with `-PlocalRhino`. Desktop uses Arc’s SDL backend, Android/iOS have their own backends.

### 1.2 Platform-specific APIs in the original

| Area | Desktop implementation | Browser requirement |
| --- | --- | --- |
| Window / loop | Arc SDL backend, OpenGL context, vsync | Canvas + WebGL 2 + `requestAnimationFrame` |
| Graphics | OpenGL 2/3 via Arc `GL20`/`GL30`, client-side vertex arrays, multithreaded sprite batching | WebGL 2 only; no client-side vertex arrays; single-threaded batching |
| Audio | SoLoud native library (OpenAL/miniaudio), FreeType native library | SoLoud + FreeType compiled to WebAssembly; Web Audio backend |
| Input | SDL keyboard/mouse/touch events | DOM pointer, keyboard, wheel and touch events |
| Files | `java.io.File`, NIO, memory-mapped files, internal/local/external storage | In-memory file system; read-only asset pack; IndexedDB for `/data` |
| Networking | ArcNet over TCP/UDP, Kryo serialization | No sockets; offline network provider |
| Threading | Worker threads, `ForkJoinPool`, `Thread.sleep`, async tasks | TeaVM green threads / single JS thread; shims for executors and sleep |
| Reflection / class loading | Dynamic class lookup, mod class loaders, Rhino scripts | Ahead-of-time reflection policy; generated block/building factories; mods disabled |
| Clipboard / URI / dialogs | AWT/SDL clipboard, browser/OS open, native file chooser | `navigator.clipboard`, `window.open`, `<input type=file>`, blob download |
| Storage | Local settings files, save files | IndexedDB (host page) + in-memory FS |

### 1.3 Asset formats

- **Sprites/textures:** PNG, packed Arc atlas (`.aatls` + atlas PNGs), cubemap PNGs, cursor PNGs.
- **Audio:** OGG Vorbis music (16 tracks) and sound effects (205 files).
- **Fonts:** WOFF (`font.woff`, `font_jp.woff`, `monospace.woff`) and TTF (`icon.ttf`, `logic.ttf`, `tech.ttf`).
- **Data:** `.properties` localization bundles, `.msav` maps/saves, `.msch` map headers, `.json` planet data, GLSL `.vert`/`.frag` shaders, `.dat`/extensionless metadata.
- **Raw sources:** `core/assets-raw` (2,315 files, ~10 MB) for sprite/icon generation; not shipped.

See `ASSET-LICENSES.md` for the full inventory and license findings.

### 1.4 Existing web ports and tools investigated

| Project / tool | Approach | Finding |
| --- | --- | --- |
| **wasmga-me/mindustry-wasm** | Fork of Mindustry v160.7 + Arc browser backend compiled with **TeaVM 0.16.0**; FreeType/SoLoud via **Emscripten** to `arc-natives.wasm`; host protocol in JS | Most complete and current base. Live at wasmga.me/games/mindustry. GPL-3.0. **Chosen as the port base.** |
| **khoichon/mindustry-web** | Two builds: deprecated CheerpJ JVM + JS shims; experimental TeaVM single-HTML offline build | Useful reference for browser shims; offline build still in development and has known minimap/save issues. Not chosen. |
| **randomdude-67/mindustryport** | CheerpJ + custom JS SDL/WebGL bridge for v157.4 | Requires CheerpJ runtime and network; older game version; no license file. Not chosen. |
| **Drmedkit/mindustry-web-public** | gdx-teavm-based browser port workbench | Alternative TeaVM route; less complete than wasmga at review time. Not chosen. |
| **lauraevan/Minedustry** | Workbench for current Mindustry → TeaVM/GWT | Blocked by memory ceiling at TeaVM codegen; useful documentation. Not chosen. |
| **minidogg/mindustry-browser** | Mindustry Classic (old Flash-era version) offline | Different, much older game. Not chosen. |
| **CheerpJ** | Commercial JVM-in-WASM runtime | Runs JARs but needs a large JVM download, network, and extensive native shims for SDL/OpenGL/FreeType; slower startup. Rejected. |
| **gdx-teavm** | libGDX TeaVM backend | Arc is not libGDX; would require porting Arc to gdx-teavm APIs. Rejected. |
| **TeaVM** | Java bytecode → JavaScript AOT compiler | Chosen compiler. Supports WebGL JSO bindings, reflection policies, substitutions, class library extensions. |
| **Emscripten 4.0.7** | C/C++ → WebAssembly | Chosen for FreeType and SoLoud native code. |
| **Binaryen / WABT** | WASM optimization/inspection | Not needed; Emscripten output is already optimized and small (639 KB wasm). |
| **AssetRipper, Cpp2IL, Il2CppDumper, AssetStudio, UABEA, UModel, FModel, CUE4Parse, QuickBMS, Noesis, Blender, FFmpeg, ImageMagick** | Unity/Unreal/asset recovery and conversion tools | Not applicable: Mindustry is open Java source with original assets already available in browser-friendly formats (PNG, OGG, WOFF/TTF, properties, msav). No proprietary engine packages or archives need recovery. |
| **WebWorks, DevX-Cracked, port2browser** | General porting/recovery projects | Not needed for this source-available Java game; no engine recovery required. |

## 2. Porting strategy

Six approaches were compared:

- **A. Direct compilation** — compile the original Java source to WebAssembly/JavaScript. Feasible with TeaVM; chosen as the core of the hybrid approach.
- **B. Compatibility layer** — implement the platform APIs Arc expects (graphics, input, files, audio, storage). Required in all cases; implemented by the wasmga browser backend (`port/web`) and extended by this port’s host page.
- **C. Existing runtime** — run the desktop JAR inside CheerpJ. Rejected: large JVM download, network requirement, native shims, slower startup, older game version in existing attempts.
- **D. Hybrid port** — TeaVM for Java + Emscripten WebAssembly for FreeType/SoLoud + JavaScript host page. **Chosen.** It keeps the original game code and assets, runs fully client-side, and needs no server runtime.
- **E. Partial rewrite** — rewrite rendering/input in JS while keeping game logic. Rejected: unnecessary and would diverge from the original.
- **F. Engine/project recovery** — not applicable; the project is not a Unity/Unreal binary.

### Why the wasmga base was reused

The task asks to reuse existing tools and avoid rewriting what already exists. The wasmga fork already solves the hardest parts: a WebGL 2 implementation of Arc’s `GL20`, TeaVM class-library extensions (concurrency, security, text), reflection policy, generated block/building factories, JNI-to-WASM generation for FreeType/SoLoud, and a working host protocol. It is GPL-3.0, the same license as Mindustry, and its live build was verified to run. This port therefore:

1. Reuses the wasmga browser backend, native modules and host protocol (with checksums and attribution), compiles `mindustry.js` locally from the patched Mindustry + Arc sources, and packs the original assets locally into both data packs.
2. Adds a new, self-contained host page with a proper loading flow, responsive layout, IndexedDB persistence, backup export/import, offline caching, fullscreen, mute, help and error handling.
3. Adds build/verification scripts, documentation, licensing reports and automated browser tests.

## 3. Implementation details

### 3.1 Engine patches (`source/patches/`)

- `mindustry.diff` — browser-specific changes in Mindustry: disable desktop FPS limiter, scale UI for browser pixel density, adapt input/control paths, and related small fixes.
- `arc.diff` — adds `Music.webLoader` for lazy music loading, disables client-side vertex arrays on web, disables multithreaded sprite batching on web, marks `OS.isWeb` for TeaVM.
- `backend.diff` — adds `port/web` (browser backend), `port/natives` (JNI generator and native build), `port/host` (host protocol) and `port/tools/GenBuildTypes.java`.

### 3.2 Browser backend (`port/web`)

- `WebLauncher` — entry point; installs the in-memory file system, mounts assets and saved files, sets touch mode from `(pointer: coarse)`, installs the music loader, creates the application.
- `WebApplication` — runs the Arc loop on `requestAnimationFrame`; pauses/resumes on tab visibility; posts runnables; flushes storage.
- `WebGraphics` / `WebGL20` — WebGL 2 context and GL20 implementation; canvas sized in physical pixels using `devicePixelRatio`; extensions for float color buffers; no GL30.
- `WebInput` — drains DOM events from the host queue: keyboard, mouse buttons/move, wheel, multi-touch pointers, text input, blur handling.
- `WebFileSystem` / `WebFiles` — in-memory tree behind `java.io.File`; `/assets` read-only, `/data` player files, `/downloads` triggers browser downloads.
- `WebStorage` — mounts asset and saved files; every 2 seconds sends dirty `/data` files to the host and deletes removed files.
- `WebMusic` — requests music lazily from the host and loads it when bytes arrive.
- `WebHost` — JSO bridge to `window.mindustryHost` (canvas, clipboard, file picker, crash/log/ready/exit callbacks).
- `WebReflection` / `WebPlugin` / `WebSubstitutions` — TeaVM reflection policy, class-library patches, substitutions for missing JDK methods.
- `emu/*` — generated `Soloud` and `FreeType` Java classes calling `arc-natives.wasm`; `Buffers`, `Unsafe`, `Scripts`, `ArcNetProvider`, `ModClassLoader`, `BeControl` stubs.
- `org.teavm.classlib.*` — TeaVM class-library extensions for concurrency, message digests and `StringCharacterIterator`.

### 3.3 Native modules (`port/natives`)

- `jni2wasm.py` parses jnigen-style native methods in Arc’s `Soloud.java` and `FreeType.java`, emits C++ wrappers for Emscripten and Java classes whose native methods call `window.arcNatives` via `@JSBody`.
- `build-natives.sh` compiles FreeType (TrueType, SFNT, smooth, autofit, gzip, PS names, etc.), SoLoud (core, WAV, filters, miniaudio backend, stb_vorbis) and the JNI shims with `emcc`/`em++` 4.0.7, linking `arc-natives.js` + `arc-natives.wasm` (639 KB).
- `web_audio.cpp` exports `_arc_set_muted`, used by the page’s mute button.

### 3.4 Host protocol (`mindustry-host.js`)

`window.startMindustry(opts)` loads `arc-natives.js` and `mindustry.js`, creates the Emscripten module, reads the core pak, records input events on the canvas, exposes `window.mindustryHost` (files, store/remove, version, setMuted, download, pickFile, clipboard, cursor, crash/log/ready/exit, lazy music loading), and calls `window.main([])`.

### 3.5 New host page (this port)

The static site in `site/` is framework-free HTML/CSS/JS:

- **Splash screen** with original logo/icon, a real gameplay screenshot, port facts and local-save detection.
- **Loading screen** with byte-accurate progress for the 42 MB core pack and staged status text.
- **Game toolbar** (shown after start): save-status pill, mute, fullscreen, port menu.
- **Port menu**: local storage summary and quota, manual sync, backup export/import, erase data, reload, offline cache, help and about links.
- **Persistence**: IndexedDB database `mindustry-web` (store `files`). The host wraps `mindustryHost.store/remove` to mirror every Java-side file change immediately, plus a 1-second version check as a safety net. Writes are debounced, serialized, retried on failure, and flushed on tab hide/pagehide. `navigator.storage.persist()` is requested. Backups are JSON with base64 file data; import validates paths and replaces the store atomically before reload.
- **Offline cache**: `sw.js` service worker caches engine/data assets cache-first and HTML network-first. The menu can pre-cache every required file with progress; after that the game starts offline.
- **Input/UX**: canvas focus management, keyboard shortcuts for the UI, native `<dialog>` help, accessible labels, reduced-motion support, responsive layout for desktop and touch screens, fatal-error overlay with copyable diagnostics.
- **Local page assets**: all CSS, JS, images and fonts are local and URLs are relative, so the site works from any static host or subpath. The game itself fetches the community server list from GitHub when online; the list is display-only (the build uses an offline network provider) and the failure is ignored when offline.

## 4. Build and verification

- `scripts/build.sh` reproduces the full source build (requires JDK 17, emsdk 4.0.7, 8 GB+ RAM; the low-memory environment variables are documented in its header and `docs/BUILD.md`).
- `scripts/build-engine-local.sh` rebuilds only `mindustry.js` with the 4 GB settings used for the shipped engine.
- `scripts/fetch-runtime.sh` fetches the pinned prebuilt wasmga fallback runtime with SHA-256 checks.
- `scripts/verify-runtime.sh` checks the runtime files and page files.
- `scripts/pack-assets.py` packs original assets into the two `.pak` files.
- `tests/smoke.mjs` is the automated browser regression test (Playwright).

The local build environment for this port had 4 GB RAM. `core:jar` and all Arc/Rhino jars built successfully, and `tools:pack` regenerated the sprite atlas. Early TeaVM runs with default memory settings were killed near the VM memory limit; with `processMemory = 3100` and Gradle `-Xmx2200m -XX:MaxMetaspaceSize=300m -XX:ReservedCodeCacheSize=48m -XX:+UseSerialGC`, a local `NONE` build (1m53s) and a local `BALANCED` build (1m10s) both succeeded. The shipped `site/assets/engine/mindustry.js` is the locally built `BALANCED` engine (12,870,228 bytes, SHA-256 `8109d077…`), and both data packs were packed locally from the original assets. `arc-natives.js`, `arc-natives.wasm` and `mindustry-host.js` are the verified wasmga prebuilt source/build outputs. The local music pack is byte-identical to the wasmga prebuilt pack; the local core pack differs only in atlas page order and `version.properties`. See `TESTING.md` and `docs/BUILD.md` for details.

## 5. Known limitations

See `COMPATIBILITY.md` for the feature matrix and `site/about.html` for the user-facing list. The main limits are: single-player only (no multiplayer or mods), WebGL 2 required, about 55 MB to reach the menu (42 MB core pack + 13 MB engine; the 28 MB music pack streams after start, about 84 MB total), single-threaded JS performance, browser-managed storage, and no physical mobile-device or Firefox/Safari test pass in this environment.
