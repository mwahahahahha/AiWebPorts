# Porting strategy

## 1. Approaches compared

| Approach | Description | Fit for Wireshark |
| --- | --- | --- |
| **A. Direct compilation** | Compile original C/C++ source (including Qt GUI) to WebAssembly | Engine only is feasible (done by Wiregasm); compiling the Qt desktop GUI to a browser and reimplementing native capture APIs would be a very large effort with little benefit. |
| **B. Compatibility layer** | Shim OS APIs under native code | Not viable for Qt widgets, capture drivers and native dialogs. |
| **C. Existing runtime** | Run the app through a browser-compatible runtime | There is no browser runtime for the Qt desktop app. |
| **D. Hybrid port** | Real engine in WebAssembly + browser-native UI layer + browser platform APIs | **Chosen.** Preserves the actual Wireshark dissection engine, rules and data formats while rebuilding only the GUI shell. |
| **E. Partial rewrite** | Rewrite dissection/filter engine in JS | Rejected: would be a superficial recreation and could not match Wireshark's 3,154 protocols or filter semantics. |
| **F. Engine/project recovery** | Recover project data from binaries/assets | Not applicable: Wireshark is open source and no binary-only engine had to be recovered. |

## 2. Tools evaluated

| Tool / project | Verdict | Reason |
| --- | --- | --- |
| Wireshark source (`wireshark/wireshark`) | Used as reference, icons/logos | Authoritative behaviour, asset source. Engine compiled via Wiregasm. |
| `@goodtools/wiregasm@2.1.0` | **Used** | Prebuilt Wireshark 5.0.0 WebAssembly engine, GPL-2.0-or-later, browser and Node APIs, actively maintained. |
| Emscripten toolchain | Not invoked directly | Already used by Wiregasm to produce the engine; no custom C changes were required. |
| Binaryen / WABT | Not needed | Engine is already validated and optimised by its upstream build. |
| CMake / LLVM / Clang | Not needed | Same reason. |
| WebShark (AGPL-3.0) | Not used | Copyleft incompatibility with a GPL-2.0-or-later-only port; also avoided copying UI code. |
| good.tools monorepo (MIT) | Reference only | No code copied; used only to understand Wiregasm's API capabilities. |
| Vue 3 + TypeScript + Vite 6 | **Used** | Small, static-host-friendly UI stack already familiar in this environment; no runtime CDN. |
| Playwright (browser preview) | **Used for manual/automated browser checks** | Exercises the real web app in a Chromium tab; not a build-time dependency. |
| Node.js test runner (`tests/engine-regression.mjs`) | **Used** | Drives the same engine with 18 assertions; runs in CI. |
| Blender, FFmpeg, ImageMagick, Assimp, glTF tools, QuickBMS, etc. | Not applicable | Wireshark has no 3D/audio/video assets; its SVG/PNG/PCAP assets need no conversion. |
| ImageMagick / rsvg / inkscape CLI | Not required | Logo fix is an XML layer toggle done reproducibly by `scripts/derive-logo.mjs`. |

## 3. Chosen hybrid architecture

### Engine layer (reused, not rewritten)

- `@goodtools/wiregasm` is loaded inside a dedicated module Web Worker (`src/engine/wiregasm.worker.ts`).
- The worker fetches `engine/wiregasm.wasm.gz` and `engine/wiregasm.data.gz` from the app's own origin, inflates them with `DecompressionStream('gzip')`, caches the compressed downloads in the Cache API, and initialises Emscripten with `wasmBinary` + `getPreloadedPackage`.
- Embind vectors and maps are copied to plain JavaScript objects/arrays and freed in the worker. The UI only ever sees structured-cloneable plain objects.
- A serialized client queue (`src/engine/client.ts`) prevents concurrent engine calls from interleaving; every request has a matching id and error path.
- Vite aliases Node-only specifiers (`fs`, `node:fs`, `node:child_process`, `ws`) inside Emscripten's guarded glue code to a tiny browser stub (`src/shims/node-stub.ts`), so the worker bundle contains no unresolvable bare imports.

### UI layer (original browser implementation of the Wireshark desktop shell)

- Vue 3 single-page app (`src/App.vue`, `src/components/*`, `src/store.ts`, `src/style.css`).
- Layout mirrors Wireshark: menu bar, toolbar, display filter bar, welcome screen, packet list, protocol details, packet bytes, status bar, modal dialogs, context menus and toasts.
- Four pane layouts (list only; list + details + bytes; list + details; list + bytes) with draggable splitters; panes save their ratio in localStorage and collapse to a vertical stack below 760 px width.
- Light, dark and follow-system themes built with CSS custom properties; Wireshark's colour rules are applied from per-frame `bg`/`fg` values returned by the engine.
- Packet details and bytes are virtualised so large protocols/captures stay responsive.

### Browser platform layer

- File open: hidden `<input type=file>` via a shared picker helper and full-window drag-and-drop.
- Saving: Blob downloads for Save As, export dissections, stream exports and export objects.
- Recents: IndexedDB (`src/utils/recent.ts`) stores capture bytes and metadata; welcome page lists them with sizes, packet counts and timestamps.
- UI preferences and filter history: localStorage.
- Clipboard: asynchronous Clipboard API with a fallback.

## 4. Why this is faithful

- Dissection, display-filter parsing/matching, reassembly, follow-stream extraction, taps, export objects, I/O graph bucketing, colouring rules, protocol enable/disable and preference handling all come from the real Wireshark engine.
- The UI reproduces Wireshark's concepts, labels, shortcuts and visual identity (original icons and logo), while replacing only the Qt-specific shell that cannot run in a browser.
- Live capture is the one desktop capability that is physically unavailable in a browser sandbox; it is clearly disabled rather than faked.

## 5. Trade-offs and decisions

| Decision | Benefit | Cost |
| --- | --- | --- |
| Use prebuilt Wiregasm engine | Wireshark 5.0.0 fidelity, fast reproducible builds | Engine version follows Wiregasm releases; fresh upstream 5.1 tree is not compiled here |
| Original Vue UI instead of Qt WASM | Works reliably on static hosting; small payload; responsive | Not every Wireshark dialog/preference exists; UI is a close port, not pixel-identical Qt |
| Bundle original SVG/PNG/samples in `public/` | Full visual fidelity; offline capable | +~620 KB of assets in the repo (excluding engine) |
| Commit only `web/` build via Actions | Branch stays buildable and static host needs no Node | 22 MB engine assets are committed to `web/engine/` on the branch |
| Session-only engine preferences | Simple, no stale engine state across versions | Protocol toggles/engine prefs reset on full page reload (documented) |
