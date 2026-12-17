# Testing report

This page records what was tested in the browser, what passed, what failed and was fixed, and what was not tested.

## 1. Test environments

| Environment | Details |
| --- | --- |
| Interactive browser | Chromium 158 (`Chrome/158.0.0.0`, Windows 10 x64) through the Freebuff preview browser. WebGL 2 via ANGLE (Intel Graphics, Direct3D 11). Viewports 688×587, 1280×720 and 1024×768 fullscreen. |
| Automated smoke test | Playwright with Chromium headless shell 160.0.8195.19 on Ubuntu 24.04 (2 vCPU, 4 GB RAM VM), WebGL 2 via SwiftShader, viewport 1280×720. |
| Static server | `python3 -m http.server 3000 --directory site` (local) and the signed preview URL (interactive pass). |
| Shipped runtime | Locally built `mindustry.js` (TeaVM 0.16.0, `BALANCED`, 12,870,228 bytes), wasmga `arc-natives.js/.wasm` and `mindustry-host.js`, locally packed `mindustry-core.pak` (41,995,534 bytes) and `mindustry-music.pak` (28,494,181 bytes). |

Earlier interactive checks also ran with the wasmga prebuilt `BALANCED` engine and prebuilt packs; the final pass re-ran the key flows with the locally built engine and local packs.

## 2. Interactive test log

| # | Test | Result | Evidence / notes |
| --- | --- | --- | --- |
| 1 | Landing page loads with original logo, hero image, facts and Play button | Pass | `docs/screenshots/landing.png`, `landing-desktop.png`. Hero is `assets/brand/hero.png` (real 1280×720 gameplay screenshot). |
| 2 | Loading screen shows progress and detail text | Pass | `docs/screenshots/` loading states; engine log `Version: 160.7`, `Total time to load: 9636 ms` (local engine, online) and `9529 ms` (offline). |
| 3 | Original main menu renders | Pass | `docs/screenshots/game-menu.png`, `menu-wide.png`, `menu-wide-local.png`. Logo, Play, Database, Editor, Settings. |
| 4 | Play → Custom Game map list | Pass | `docs/screenshots/custom-game.png`, `custom-game-wide.png`. Ancient Caldera, Archipelago, Debris Field, Domain, Fork, Fortress, Glacier, Islands, Labyrinth, Maze. |
| 5 | Map options dialog (Survival / Sandbox / Attack / PvP) | Pass | `docs/screenshots/map-options.png`, `map-options-wide.png`. |
| 6 | Sandbox game starts on Ancient Caldera | Pass | `docs/screenshots/gameplay.png`, `gameplay-wide.png`, `final-gameplay.png`. HUD, core, resources, minimap, build menu, tutorial hints. |
| 7 | Build menu selection and block placement | Pass | `docs/screenshots/gameplay-build.png`. Conveyor selected and placed. |
| 8 | Camera pan (WASD) and zoom (wheel) | Pass | `docs/screenshots/gameplay-moved.png`; tutorial hint changed to “Scroll to zoom in or out.” |
| 9 | Escape opens pause menu; Save & Quit writes a save | Pass | `docs/screenshots/pause-menu.png`, `after-save-quit.png`. `/data/saves/0.msav` created (~18 KB). |
| 10 | Save status pill shows “Saved” | Pass | Fixed during testing: `updateSaveState()` now runs after `state.syncing` is cleared. |
| 11 | Reload → Continue → Load Game → save card → loaded save | Pass | `docs/screenshots/reloaded-menu.png`, `load-game.png`, `loaded-save.png`, `final-load-game.png`. IndexedDB held 48 files. |
| 12 | Backup export | Pass | Downloaded `mindustry-web-backup-*.json`, 347,497 bytes, 48 files, `app: mindustry-web`, `format: 1`, `gameVersion: 160.7`. |
| 13 | Erase local data | Pass | Confirmation accepted; IndexedDB count returned to 0; landing showed “Play now”. |
| 14 | Backup import | Pass | Confirmation accepted; page reloaded; 48 files restored; landing showed “Continue” and the saved hint. |
| 15 | Campaign planet selection (Serpulo, Erekir) | Pass | `docs/screenshots/campaign.png`, `campaign-2.png`, `campaign-3.png`, `campaign-planet.png`, `campaign-planet2.png`. |
| 16 | Campaign sector map and Ground Zero launch | Pass | `docs/screenshots/campaign-ground-zero.png`. Objective HUD “Obtain: 0/15 Copper”; `/data/saves/sector-serpulo-170.msav` created. |
| 17 | Help / controls dialog | Pass | `docs/screenshots/help-dialog.png`. Opens and closes; desktop and touch tables. |
| 18 | About & licenses page | Pass | `docs/screenshots/about.png`. Credits, feature table, license links. |
| 19 | Mute toggle | Pass | `aria-pressed` changed, label changed to “Unmute sound”, `localStorage` key `mindustry-web-muted` set. |
| 20 | Fullscreen button | Pass | Entered fullscreen (viewport 1024×768), label changed to “Exit fullscreen”; exited back to windowed. |
| 21 | Offline cache | Pass (after fix) | First failed at a missing `hero.jpg` (fixed by adding `hero.png`), then failed with `Cache.put() encountered a network error` on the 42 MB core pack. Fixed by reading the response body into an `ArrayBuffer` before `cache.put`. Final: “Ready — the game is cached for offline play.” |
| 22 | Offline reload and game start | Pass | With network requests blocked, the page reloaded from the service worker cache, Continue started the game and the main menu rendered (`docs/screenshots/offline-menu.png`, `offline-ready.png`). |
| 23 | Final local engine + local packs | Pass | Landing, Continue, menu, campaign planet/sector/launch, save/load and offline reload re-checked with the shipped files. |
| 24 | Frame rate in the preview browser | Measured | ~21.7 fps at 688×587; ~10–11 fps at 1280×720 on a loaded sandbox save. Remote preview browser, not a local GPU benchmark. |

### Bugs found and fixed during testing

1. **Save pill stuck on “Saving…”** — `updateSaveState()` was called before `state.syncing` was cleared; moved the call into `flushSaves()`’s `finally` block.
2. **Service worker cached the shell stale** — changed to cache-first only for `/assets/`; shell files are network-first. Added `crossorigin="use-credentials"` to the manifest link.
3. **Offline cache failed on missing `hero.jpg`** — replaced with the real gameplay screenshot `hero.png` and added it to `OFFLINE_FILES`.
4. **Offline cache failed on the large core pack** — `cache.put(url, res)` on a streaming 42 MB response raced with the service worker’s own cache write. The host now reads `res.arrayBuffer()` and puts a fresh `Response` into the cache.
5. **Save count included backup files** — landing hint now excludes `-backup.msav` from the campaign save count.
6. **Backup import was only reachable after starting the game** — added an “Import backup” button to the landing page actions.
7. **Landing fact said ~71 MB** — corrected to “~55 MB to start · music streams” (42 MB core + 13 MB engine; 28 MB music streams after start; ~84 MB total).
8. **Save pill could stay on “Saving…” under heavy writes** — the automated test caught a write queued in the short window after the sync loop exited but before `state.syncing` was cleared; its scheduled flush saw `syncing` set and returned without writing. The `finally` block now schedules another flush when pending writes or `syncAgain` remain.
9. **About-page links failed offline** — `README.md`, `TESTING.md`, `COMPATIBILITY.md`, `NOTICE.md`, `ASSET-LICENSES.md` and `LICENSE` are now in `OFFLINE_FILES`, and the cache name was bumped to `mindustry-web-v160.7-4` so offline users can open the license and testing documents.

## 3. Automated smoke test

`tests/smoke.mjs` runs in headless Chromium via Playwright. It covers landing, engine start, sandbox start and save creation, backup export, reload and save load, offline cache and offline reload, erase, import, help dialog and about page.

Result of the final run:

```
PASS  landing page loads — Mindustry Web — Play Mindustry in your browser
PASS  engine starts and main menu is ready — phase=running, saveLabel=Saved
PASS  sandbox game starts and creates a save — save /data/saves/0.msav created
PASS  backup export downloads a valid file — 42 files, 318534 bytes
PASS  reload restores saves and loads the save — Welcome back — 1 campaign save and 42 stored files found in this browser.
PASS  offline cache completes and offline reload starts the game — Ready — the game is cached for offline play.
PASS  erase local data clears saves — Single-player saves stay in this browser. No account needed.
PASS  backup import restores saves — Welcome back — 1 campaign save and 42 stored files found in this browser.
PASS  help dialog and about page — About this port
```

To run it:

```bash
npm install
npx playwright install chromium
python3 -m http.server 3000 --directory site &
node tests/smoke.mjs
```

On a minimal Linux container, Chromium also needs the usual desktop libraries (`libglib2.0`, `libnss3`, `libatk`, `libgbm`, `libasound`, `libxkbcommon`, `fontconfig` and fonts). The test VM used a local sysroot for these; on a normal desktop they are already installed.

## 4. Not tested

- Physical phones and tablets (touch controls are enabled on coarse pointers but were not exercised).
- Firefox and Safari.
- Audible sound output: the audio context starts and the mute toggle works, but the test environment is headless and sound was not listened to.
- In-game save export/import buttons (the port’s own backup export/import was tested).
- Map editor, schematic import/export, database details, logic processors, unit control, combat and waves.
- Erekir campaign gameplay (Erekir appeared in planet selection only).
- Survival, Attack and PvP modes (only Sandbox was launched).
- Multiplayer and mods (not available in this build).
- PWA install prompt.
- Local desktop GPU performance and long-session memory growth.

## 5. Screenshots

All screenshots are in `docs/screenshots/`. Key files:

- Landing: `landing.png`, `landing-desktop.png`
- Menu: `game-menu.png`, `menu-wide.png`, `menu-wide-local.png`, `menu-wide-submenu.png`
- Custom game: `custom-game.png`, `custom-game-wide.png`, `map-options.png`, `map-options-wide.png`
- Gameplay: `gameplay.png`, `gameplay-wide.png`, `gameplay-build.png`, `gameplay-moved.png`, `final-gameplay.png`
- Saves: `pause-menu.png`, `load-game.png`, `loaded-save.png`, `final-load-game.png`
- Campaign: `campaign.png`, `campaign-planet.png`, `campaign-planet2.png`, `campaign-ground-zero.png`
- Port UI: `help-dialog.png`, `about.png`, `offline-ready.png`, `offline-menu.png`
- Automated test artifacts: `tests/artifacts/` (not committed; generated by `tests/smoke.mjs`)
