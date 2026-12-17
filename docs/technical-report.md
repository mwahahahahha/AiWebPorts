# Technical report — Wireshark source investigation

## 1. Upstream source

- **Project:** Wireshark — https://github.com/wireshark/wireshark
- **Source clone used for investigation:** `wireshark/wireshark` at commit `b55b145` (development tree reporting project version 5.1 in `CMakeLists.txt`).
- **Engine actually shipped in the port:** **Wireshark 5.0.0**, compiled to WebAssembly inside `@goodtools/wiregasm@2.1.0`. The running engine reports `wiresharkVersion() === "5.0.0"`, 3,154 registered protocols and the seven standard packet-list columns.
- **Primary licence:** GPL-2.0-or-later (`COPYING` in upstream; retained as `public/licenses/WIRESHARK-GPL-2.0.txt` and `LICENSE`).

## 2. Languages used in the upstream repository

| Language | Where it is used |
| --- | --- |
| C | Core engine: `epan/` (libwireshark dissectors), `wiretap/` (capture file readers/writers), `wsutil/`, `dumpcap`, extcap |
| C++ | Qt desktop GUI (`ui/qt`), CLI tools, some utilities |
| CMake | Primary build system (plus Meson/Ninja pieces in packaging and sub-projects) |
| Lua | Plugin/scripting dissectors and taps |
| Python, Perl, shell | Code generation (dissector tables, ASN.1), tests, packaging, release tooling |
| AsciiDoc / XML | Documentation and resource manifests |

## 3. Original engine and application framework

- **Engine:** `libwireshark` (`epan`) performs framing, reassembly, protocol dissection, display-filter evaluation and taps; `libwiretap` reads/writes capture formats; `wsutil` provides shared utilities.
- **Automation API:** Wiregasm wraps a subset of Wireshark's `sharkd` API (`DissectSession`: `load`, `getFrames`, `getFrame`, `follow`, `tap`, `iograph`, `download`) plus preference, protocol and filter helpers.
- **Desktop framework:** Qt (C++). Menus, dialogs, packet list/tree/bytes views, colour rules and preferences are Qt widgets. This UI layer cannot run in a browser without a Qt WebAssembly port and a large compatibility effort.

## 4. Build system and dependencies (upstream vs. this port)

Wireshark's native build uses CMake, a C/C++ compiler, GLib, libgcrypt, GnuTLS, libpcap (or Npcap on Windows), zlib, Qt and many optional codec/parser libraries. Building it requires platform SDKs and takes a long time.

Wiregasm already solves this compilation problem:

- It vendors and patches Wireshark, GLib and dependencies with **Emscripten**, exposing a Emscripten module (`wiregasm.js`, `wiregasm.wasm`, `wiregasm.data`).
- npm package `@goodtools/wiregasm@2.1.0` ships the prebuilt artifacts (GPL-2.0-or-later): `wiregasm.wasm.gz` (21,500,452 bytes), `wiregasm.data.gz` (523,229 bytes), loader `wiregasm.js`, wrapper `module.js`/`main.js` and typings.
- The port therefore uses **Node.js 22+, Vue 3, TypeScript and Vite 6** only for the browser UI and worker; no native toolchain is needed to build the port.
- GitHub Actions runs `npm ci`, the engine regression tests and `npm run build`, then commits the generated `web/` directory back to the `Wireshark` branch.

## 5. Platform-specific APIs in upstream Wireshark

| Capability | Desktop Wireshark | Web port treatment |
| --- | --- | --- |
| Live packet capture | libpcap / Npcap / capture drivers, privileged capture service | **Not possible in a browser sandbox.** Capture menu items are intentionally disabled; the app opens saved capture files. |
| Capture file I/O | Native file system | Browser file picker, drag-and-drop, in-memory `Uint8Array`, downloads via Blob links; recent captures stored in IndexedDB. |
| Threads | Worker threads / async dissector jobs | Dissection runs in one dedicated Web Worker; Emscripten pthreads are not required. |
| Native window / Qt widgets | Qt | Original Vue 3 + TypeScript UI that follows the Wireshark desktop layout and reuses Wireshark icons. |
| Preferences storage | `preferences` file in user profile | Engine preferences are set live for the current tab; appearance/UI preferences (theme, font size, layout, time format, colourise) persist in `localStorage`. |
| Lua plugins | Lua runtime / plugins folder | Engine has `addPlugin`/`reloadLuaPlugins`, but no plugin manager UI is exposed in this port. |
| Name resolution, GeoIP, colour-filter editing | Engine settings and external databases | Not exposed; engine defaults and built-in colour rules are used. |

## 6. Graphics, audio, input, networking and storage

- **Graphics:** CSS/HTML only (no canvas/WebGL). Icons are 98 original 24×24 SVG files plus PNG application icons; the logo is the original SVG with its outlined-glyph layer enabled. I/O Graph and sparklines are inline SVG generated from engine data.
- **Audio:** none (Wireshark has no audio subsystem).
- **Input:** mouse, keyboard shortcuts (Ctrl+O/S/F/G/N/B/E/T/M, focus filter Ctrl+/, layouts, zoom, etc.), context menus, drag-and-drop files, resizable splitters.
- **Networking:** only same-origin HTTP fetches for the app's own engine/static assets; no capture data is uploaded. The worker sends requests to the engine; nothing else is called.
- **Storage:** Cache API caches the gzipped engine assets (`wireshark-web-engine-wiregasm-2.1.0`); IndexedDB stores recent capture files (up to a bounded number); localStorage stores UI preferences and filter history; downloads use the standard browser download flow.

## 7. Asset formats

| Format | Count | Treatment |
| --- | --- | --- |
| SVG icons | 98 | Original Wireshark `resources/svg_icons/*.svg`, byte-identical |
| SVG logo | 1 original + 1 derived | `wslogo.svg` kept as source; `wslogo-outlined.svg` derived by switching Inkscape layers |
| PNG application icons | 3 | Byte-identical `wsicon32/64/256.png` from Wireshark |
| Capture files | 5 | Byte-identical PCAP/PCAPNG samples from Wiregasm's `samples/` (originating from Wireshark wiki SampleCaptures) |
| Engine binaries | 2 gzip files | Wasm and data files from `@goodtools/wiregasm@2.1.0`, inflated at runtime |
| Text/HTML licences | 4 | GPL-2.0 texts from Wireshark and Wiregasm, GPL standalone HTML, Fluent MIT notice |

No 3D models, textures, audio, video, shaders, animations, fonts or engine-specific level data exist in the upstream project, so Blender, FFmpeg, ImageMagick, glTF tooling and similar converters were not needed. Full per-file details are in [asset-inventory.md](asset-inventory.md) and [asset-manifest.json](asset-manifest.json).

## 8. Existing web ports and tools investigated

- **Wiregasm (`good-tools/wiregasm`, GPL-2.0-or-later):** the key enabling project. It is an actively maintained compilation of Wireshark to WebAssembly with a documented JavaScript API and samples. Reused as the engine runtime.
- **good.tools packet dissector (`good-tools/good-tools`, MIT):** a hosted web UI around Wiregasm. Inspected for feature ideas only; no source was copied.
- **WebShark (`good-tools/webshark`, AGPL-3.0-or-later):** inspected as an alternative; not reused because of its AGPL licence and to keep this port a GPL-2.0-or-later derivative with an original UI.
- **Emscripten / Binaryen / WABT / CMake / LLVM:** available and suitable if a custom engine build were needed; however Wiregasm already provides a fresh Wireshark 5.0.0 build with the required GLib patches and sharkd bindings, so rebuilding the engine from scratch would duplicate work with no functional gain.

## 9. Porting conclusion

The most faithful and lowest-risk strategy is a **hybrid port**:

1. Reuse the real Wireshark 5.0.0 engine through Wiregasm (no reimplementation of dissection or filtering).
2. Rebuild only the browser-incompatible Qt shell as an original Vue 3 UI that mirrors Wireshark's layout, terminology, icons and workflows.
3. Reuse upstream visual assets verbatim wherever licensing permits.

Details of the alternatives and the chosen architecture are in [porting-strategy.md](porting-strategy.md).
