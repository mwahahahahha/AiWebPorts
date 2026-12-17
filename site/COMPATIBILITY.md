# Feature compatibility report

Comparison target: **Mindustry v160.7** desktop (Java 17, Arc SDL backend, OpenGL) versus **Mindustry Web** (TeaVM 0.16.0, WebGL 2, WebAssembly audio/fonts) in Chromium 158 on Windows, WebGL 2 via ANGLE/D3D11.

Status key:

- **Verified** — exercised in the browser during this port’s test pass and observed to work.
- **Included** — code path is present and the game starts, but the specific feature was not exercised.
- **Not tested** — no check was possible in this environment.
- **Not available** — intentionally unsupported in the browser build.

## 1. Feature matrix

| Area | Feature | Status | Evidence / notes |
| --- | --- | --- | --- |
| Startup | Landing page, loading progress, engine/data download | Verified | 42 MB core pack + engine downloaded with progress; menu reached in ~10 s in the preview browser. |
| Startup | Original main menu, logo, version string | Verified | Menu rendered with original logo and `release build 160.7`. |
| Startup | Music streaming after start | Included | Music pack requested after `onReady`; tracks are loaded lazily. Audio output was not listened to in the headless test. |
| Game modes | Custom Game → Sandbox | Verified | Ancient Caldera loaded; core, resources, minimap, build menu and tutorial hints visible. |
| Game modes | Campaign planet selection | Verified | Serpulo and Erekir 3D planets rendered in the “Select Starting Campaign” dialog. |
| Game modes | Campaign sector map and launch | Verified | Serpulo sector map opened; Ground Zero launched; objective HUD (`Obtain: 0/15 Copper`) and sector save created. |
| Game modes | Erekir campaign gameplay | Not tested | Erekir appeared in planet selection; its campaign was not launched. |
| Game modes | Survival, Attack, PvP custom games | Included | Same map dialog and game code; only Sandbox was launched. |
| Game modes | Map editor | Included | Original editor is in the menu; not exercised. |
| Game modes | Schematics / database | Included | Original dialogs are present; not exercised. |
| Gameplay | Camera movement (WASD) | Verified | Camera panned right; tutorial hint changed to “Scroll to zoom in or out.” |
| Gameplay | Zoom (mouse wheel) | Verified | Wheel zoom changed the view. |
| Gameplay | Build menu and block placement | Verified | Conveyor selected from the build menu; placement click accepted. |
| Gameplay | Pause menu, Save & Quit | Verified | Escape opened the pause menu; Save & Quit wrote `/data/saves/0.msav`. |
| Gameplay | Unit control, combat, waves, logic processors | Included | Original game code runs; not individually exercised in this pass. |
| Input | Keyboard and mouse | Verified | WASD, Escape, mouse clicks, wheel, build-menu clicks. |
| Input | Touch controls | Not tested | Enabled automatically on `(pointer: coarse)` devices; no physical phone/tablet test. |
| Input | Gamepad | Not available | Host maps keyboard, mouse and touch only. |
| Input | Text fields (search, save names, schematics) | Included | Host forwards text input; not exercised. |
| Graphics | WebGL 2 rendering, sprites, shaders, particles | Verified | Menu, planets, terrain, water, buildings, HUD and minimap rendered. |
| Graphics | 3D planet renderer | Verified | Serpulo/Erekir planet selection and sector map rendered. |
| Graphics | Screenshots / in-game screenshot key | Included | Uses canvas readback; not exercised. |
| Graphics | OpenGL 3-only features | Not available | Game logs “Using OpenGL 2 API… performance issues”; WebGL 2 path is used. |
| Audio | Sound effects and music | Included | SoLoud + FreeType compiled to `arc-natives.wasm`; audio context starts. Output not listened to in the headless environment. |
| Audio | Mute toggle | Verified | Toolbar button changed `aria-pressed`, label and persisted `mindustry-web-muted=1`. |
| Storage | IndexedDB local saves | Verified | `/data` files mirrored to IndexedDB; 48 files restored after reload. |
| Storage | Save/load across reload | Verified | Save & Quit → reload → Continue → Load Game → save card loaded with camera and world state. |
| Storage | Campaign sector save | Verified | Launching Ground Zero created `/data/saves/sector-serpulo-170.msav`. |
| Storage | Backup export | Verified | Downloaded `mindustry-web-backup-*.json` (48 files, 347 KB) with saves and settings. |
| Storage | Backup import | Verified | After erasing local data, import restored 48 files and both saves. |
| Storage | Erase local data | Verified | Confirmation accepted; IndexedDB count returned to 0 and landing showed “Play now”. |
| Storage | In-game save export/import buttons | Included | Host provides download and file picker; not exercised. |
| Storage | Settings persistence | Verified | `/data/settings.bin` and backups stored and restored. |
| Offline | Service worker cache | Verified | “Cache for offline play” reached “Ready — the game is cached for offline play.” |
| Offline | Offline reload and game start | Verified | With network requests blocked, page reloaded from cache and game reached the main menu. |
| Host UI | Fullscreen button | Verified | Entered fullscreen (1024×768 viewport) and label changed to “Exit fullscreen”. |
| Host UI | Help / controls dialog | Verified | Opened and closed; desktop and touch control tables shown. |
| Host UI | About & licenses page | Verified | Loaded with credits, feature table, license links. |
| Host UI | Fatal error overlay | Included | Not triggered in normal tests. |
| Multiplayer | Join/host servers | Not available | Browser build uses an offline network provider; server list is fetched for display only. |
| Mods | Java/JS mods, mod browser | Not available | TeaVM compiles classes ahead of time; dynamic class loading is not supported. |
| Platform | Steam / itch.io / desktop integration | Not available | Desktop-only services are not part of the web build. |
| Platform | PWA install / manifest | Included | Manifest and icon present; install prompt not exercised. |

## 2. Differences from the desktop build

- **Networking:** `OfflineNet` replaces ArcNet. The main menu still shows the server list (fetched from GitHub when online), but joining or hosting is disabled.
- **Mods:** `ModClassLoader` and `Platform.loadJar` are stubs. Built-in content and the map editor work; external mods do not load.
- **Threading:** The game runs on the browser main thread. TeaVM green threads and shims replace worker threads and `ForkJoinPool`; long operations can pause rendering.
- **Graphics:** Only WebGL 2 is available. The game reports “Using OpenGL 2 API” and disables multithreaded sprite batching and client-side vertex arrays. GL30-only paths are not used.
- **Fullscreen:** The page owns fullscreen (`requestFullscreen`); the in-game fullscreen setting is a no-op. Use the toolbar button or F11.
- **Files:** The game sees an in-memory file system. `/assets` is read-only from the data packs; `/data` is persisted to IndexedDB by the host; `/downloads` triggers browser downloads; file pickers use `<input type=file>`.
- **Storage:** Saves live in the browser profile, not in `~/.local/share/Mindustry`. Clearing site data removes them. The port menu can export/import a JSON backup.
- **Audio:** SoLoud runs as WebAssembly with a Web Audio (miniaudio) backend. Music is fetched after startup and loaded as tracks arrive; the first track may start a few seconds after the menu appears.
- **First load:** About 55 MB before the menu (42 MB core pack + 13 MB engine); the 28 MB music pack streams in the background. Desktop ships the same data locally.

## 3. Browser compatibility

| Browser | Status | Notes |
| --- | --- | --- |
| Chrome / Edge (Chromium 158) | Verified | Full test pass in this environment. |
| Firefox | Not tested | Requires WebGL 2 and WebAssembly; expected to work but not verified. |
| Safari (macOS/iOS) | Not tested | Requires WebGL 2; IndexedDB/service worker behavior and memory limits differ. |
| Mobile Chrome / Safari | Not tested | Touch controls are enabled on coarse pointers; memory and performance on phones are unknown. |
| Headless / software WebGL | Partially verified | Game runs, but frame rate is low; hardware acceleration is recommended. |

## 4. Performance and memory

Measured in the remote preview browser (Chromium 158, WebGL 2 via ANGLE/D3D11, 12 logical cores reported):

| Scene | Viewport | rAF rate |
| --- | --- | --- |
| Loaded sandbox save (water/terrain, HUD, build menu) | 688×587 | ~21.7 fps |
| Loaded sandbox save (same scene) | 1280×720 | ~10–11 fps |

- Startup log reports ~9.5–10.4 s from launch to “Total time to load” in the preview browser.
- The game logs `[RAM] Available: 2.1 GB` inside the browser heap.
- Frame rate depends heavily on viewport size, scene complexity and the browser’s GPU process. A local desktop browser with a dedicated GPU was not benchmarked.
- The engine is single-threaded; very large late-game factories may be slower than desktop Java.

## 5. Known bugs and limitations

- **Slow first menu frame at large viewports:** after the loading screen finishes, the menu background can take several seconds to generate at 1280×720; the canvas may show the loading screen until the first menu frame is ready. The page toolbar already shows “Saved”.
- **Music timing:** music starts only after the music pack has streamed enough data; on slow connections the menu may be silent at first.
- **No mods or multiplayer:** see above.
- **Storage eviction:** browsers may evict IndexedDB/cache under storage pressure; use backup export.
- **In-game save export/import** and **screenshot** paths were not exercised.
- **Fonts:** upstream Mindustry does not record per-font licenses; see `ASSET-LICENSES.md`.
