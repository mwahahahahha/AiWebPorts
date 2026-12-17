# Mindustry Web

An unofficial browser port of **Mindustry v160.7** — the automation tower-defense RTS by Anuken. The original Java game code, Arc engine, maps, sprites, sounds, music and fonts run in a modern browser; nothing is a remake.

- **Playable site:** [`index.html`](index.html) (static files, no server code)
- **Engine:** TeaVM 0.16.0 (Java → JavaScript), built locally from the pinned source with `BALANCED` optimization
- **Native audio/fonts:** FreeType + SoLoud compiled to WebAssembly with Emscripten 4.0.7
- **Assets:** original Mindustry v160.7 assets, packed unchanged into two `.pak` files
- **License:** GPL-3.0 (same as Mindustry). See [`LICENSE`](LICENSE), [`NOTICE.md`](NOTICE.md) and [`ASSET-LICENSES.md`](ASSET-LICENSES.md).

## Quick start

The site is fully static. Serve the `site/` folder with any web server:

```bash
python3 -m http.server 3000 --directory site
# open http://localhost:3000
```

Deploy the contents of `site/` to GitHub Pages, Cloudflare Pages, Netlify, Vercel or any static host. All URLs are relative, so it also works from a subpath. HTTPS (or localhost) is required for the service worker and offline cache.

First load downloads about **55 MB** to reach the menu (42 MB core data + 13 MB engine); the 28 MB music pack streams after the game starts. Later visits use the browser cache, and **Menu → Cache for offline play** stores everything for offline use.

## What was verified

Checked in Chromium 158 (desktop, WebGL 2) during this port’s test pass:

- Landing page, loading progress, original main menu and logo.
- **Custom Game → Sandbox** on Ancient Caldera: map load, camera movement (WASD), zoom (wheel), build menu selection and block placement.
- **Campaign:** planet selection (Serpulo and Erekir), Serpulo sector map, Ground Zero launch and campaign HUD.
- **Saves:** in-game Save & Quit, page reload, Continue → Load Game → save restored; IndexedDB persistence and automatic sync.
- **Port menu:** storage summary, backup export (48 files, saves included), erase local data, backup import (restored 48 files), reload.
- **Offline:** cache-for-offline completed, then the page reloaded and the game started with network requests blocked.
- **Toolbar:** mute toggle (persisted) and fullscreen (entered/exited).
- **Help dialog** and **About & licenses** page.

The automated Playwright smoke test (`tests/smoke.mjs`) repeats the main flow (landing, engine start, sandbox save, backup export, reload/load, offline cache and reload, erase, import, help, about) and passed all 9 checks in headless Chromium 160.

Not verified here: physical touch devices, Firefox/Safari, audible sound output (headless test), in-game save export/import buttons, map editor, Erekir gameplay, multiplayer/mods (not available). See [`TESTING.md`](TESTING.md) and [`COMPATIBILITY.md`](COMPATIBILITY.md).

## Project layout

```
site/                     Static website (deploy this folder)
  index.html              Landing page, loading screen, game canvas, port menu
  about.html              About, feature status, credits, licenses
  app.js                  Host logic: IndexedDB saves, backup, offline cache, toolbar
  sw.js                   Service worker (cache-first runtime assets, network-first shell)
  styles.css              Responsive dark/orange theme
  manifest.webmanifest    PWA manifest
  assets/engine/          mindustry.js, arc-natives.js/.wasm, mindustry-host.js
  assets/paks/            mindustry-core.pak, mindustry-music.pak
  assets/brand/           Original Mindustry logo, icon and a real gameplay screenshot
  LICENSE, NOTICE.md, ASSET-LICENSES.md, README.md, TESTING.md, COMPATIBILITY.md
source/
  patches/                mindustry.diff, arc.diff, backend.diff (from wasmga-me/mindustry-wasm)
  port/                   Browser backend, native bridge, host protocol, build tools
  wasmga-build.sh         Original wasmga build script (reference)
scripts/
  build.sh                Full pinned-source build (engine + natives + packs)
  build-engine-local.sh   Low-memory TeaVM engine rebuild (the path used for this build)
  fetch-runtime.sh        Fetch the verified prebuilt wasmga runtime (fallback)
  verify-runtime.sh       Check shipped runtime files and checksums
  pack-assets.py          Pack original assets into the two .pak files
tests/smoke.mjs           Playwright browser regression test
docs/
  TECHNICAL_REPORT.md     Source investigation, tools, strategy, implementation
  BUILD.md                Build instructions, pinned revisions, checksums, memory notes
  screenshots/            Real screenshots captured during testing
```

## Building from source

Requirements: JDK 17+, Python 3, git, curl, unzip, and for the native modules **Emscripten SDK 4.0.7**. The full build also needs enough RAM for TeaVM (8 GB+ recommended; see the low-memory notes below).

```bash
# Full build: fetch pinned sources, apply patches, build natives, compile Java, pack assets
EMSDK=/path/to/emsdk ./scripts/build.sh

# Low-memory TeaVM engine rebuild (uses jars already built in .build/Mindustry)
TEAVM_OPT=BALANCED TEAVM_MEM=3100 \
GRADLE_JVMARGS='-Xmx2200m -XX:MaxMetaspaceSize=300m -XX:ReservedCodeCacheSize=48m -XX:+UseSerialGC' \
./scripts/build-engine-local.sh
```

This port was built in a 4 GB RAM VM. `core:jar`, `tools:pack`, the Arc/Rhino jars and TeaVM with `BALANCED` optimization all completed there using the low-memory settings above. See [`docs/BUILD.md`](https://github.com/mwahahahahha/AiWebPorts/blob/mindustry/docs/BUILD.md) for exact revisions, commands and checksums.

If you do not want to compile, `scripts/fetch-runtime.sh` downloads the verified prebuilt wasmga runtime (same GPL source, checksums checked). The shipped site uses the locally built engine and locally packed assets; `scripts/verify-runtime.sh` checks them.

## Testing

```bash
npm install            # installs Playwright (dev dependency)
npx playwright install chromium
python3 -m http.server 3000 --directory site &
node tests/smoke.mjs   # set BASE_URL=http://localhost:3000 to override
```

The smoke test covers landing, loading, main menu, sandbox start, save creation, reload persistence, backup export/import, reset, offline cache, help and about. The manual test pass that produced the screenshots and status tables is recorded in [`TESTING.md`](TESTING.md).

## How it works

1. **Mindustry + Arc → JavaScript.** TeaVM compiles the original Java classes. The browser backend in `source/port/web` implements Arc’s graphics (WebGL 2), input, files, storage, music and an offline network provider. Patches in `source/patches/` adapt the game and engine.
2. **FreeType + SoLoud → WebAssembly.** `source/port/natives/jni2wasm.py` generates the Java/JS bridge from Arc’s JNI declarations; Emscripten builds `arc-natives.wasm` (639 KB) with a Web Audio backend.
3. **Original assets → data packs.** `scripts/pack-assets.py` packs `core/assets` plus Arc’s `vfxshaders/` into `mindustry-core.pak` (42 MB) and `mindustry-music.pak` (28 MB). Music is listed lazily in the core pack and streamed by the host after startup.
4. **Host page.** `site/app.js` loads the engine, passes input events to the game, mirrors `/data` files to IndexedDB, and adds backup export/import, reset, offline caching, fullscreen, mute, help and error handling.

More detail: [`docs/TECHNICAL_REPORT.md`](https://github.com/mwahahahahha/AiWebPorts/blob/mindustry/docs/TECHNICAL_REPORT.md).

## Known limitations

- **Single-player only.** Multiplayer and mods are disabled: the TeaVM build has no sockets and cannot load Java classes at runtime.
- **WebGL 2 required.** No WebGL 2 means no game.
- **Single-threaded game loop.** Frame rate depends on the device and scene size. In the remote preview browser, gameplay measured about 22 fps at 688×587 and about 10–11 fps at 1280×720; a local desktop browser was not benchmarked.
- **Browser storage is not permanent.** Clearing site data or browser storage pressure removes local saves. Export a backup from the port menu.
- **Browser coverage.** Tested in Chromium only. Firefox and Safari use the same APIs but were not verified here.
- **Touch and audio output** were not checked on physical hardware.

## Credits and licenses

Mindustry and Arc are © Anuken and contributors, GPL-3.0. The browser backend, native bridge, host protocol and patches come from [wasmga-me/mindustry-wasm](https://github.com/wasmga-me/mindustry-wasm) (GPL-3.0, commit `4e4497e5eb`). TeaVM (Apache-2.0), Emscripten (MIT/NCSA), FreeType (FTL/GPLv2), SoLoud (zlib), Rhino (MPL-2.0), lz4-java (Apache-2.0). Full notices: [`NOTICE.md`](NOTICE.md). Asset inventory and licensing: [`ASSET-LICENSES.md`](ASSET-LICENSES.md).

This is an unofficial fan port, not affiliated with or endorsed by Anuken or the Mindustry contributors.

Source for this port: <https://github.com/mwahahahahha/AiWebPorts/tree/mindustry>.
