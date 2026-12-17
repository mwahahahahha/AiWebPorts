# Technical Report — Frida Source Investigation (Phase 1)

## 1. Source snapshot

| Item | Value |
| --- | --- |
| Upstream repository | https://github.com/frida/frida |
| Version | **17.32.1** |
| Snapshot commit | `ca8bd8f32cbea6fbf02d4444c5de94d8b9a46b4c` (2026-12-16) |
| Local checkout | `frida-src/` at the snapshot commit; core subprojects (`frida-gum`, `frida-core`, `frida-tools`, `frida-python`) populated, several binding submodules left as empty placeholders |
| Main license | wxWindows Library Licence v3.1 (`COPYING`) — LGPL-2.0-or-later with the wxWindows exception |
| Port target | Modern browsers (Chromium verified; Firefox/Safari-class target, WebSocket + JS) |

Frida is a dynamic instrumentation toolkit: a native **agent** (`frida-gum`) injected into
target processes, a **daemon** (`frida-server` / `frida-helper`), language **bindings**, and
tools built on top (`frida`, `frida-ps`, `frida-trace`, `frida-ls-devices`, `frida-kill`, …).

## 2. Languages and components

Observed in the checkout (approximate file counts from the populated submodules):

| Language | Presence | Components |
| --- | --- | --- |
| C (~455 `.c`, ~297 `.h`) | Core | `frida-gum` (interceptor, stalker, memory, GLib-based helpers), `frida-core` native helpers, tests, `frida-tools` native bits |
| Vala (~152 `.vala`) | Core daemon/bindings | `frida-core` service/agent/control-service, portals (local/remote), Linux/Android/Darwin/Windows backends, `frida-net` |
| C++ (~45 files) | Supporting | Gum tests/tools, embedded helpers |
| Python (~140 `.py`) | CLI & bindings | `frida-tools` (`frida`, `frida-trace`, `frida-ps`, `frida-ls-devices`, REPL), `frida-python`, build/releng scripts |
| TypeScript / JavaScript (~26 `.ts`, ~29 `.js`) | Web/tooling | `frida-tools` tracer web UI, `frida-node` TypeScript bindings, `frida-python` example web client, build scripts |
| C# / Swift | Separate subprojects | `frida-clr` (.NET) and `frida-swift` bindings in the Frida ecosystem |
| Meson | Build | Top-level `meson.build`, per-subproject `meson.build`; `Makefile`/`configure` wrappers |

Main subprojects in `frida-src/subprojects/`: `frida-gum`, `frida-core`, `frida-python`,
`frida-node`, `frida-tools`, `frida-qml`, `frida-swift`, `frida-go`, `frida-net`, `efni`, `idun`.

## 3. Build system and dependencies

- **Build orchestration:** top-level `meson.build` + `configure`/`Makefile` and
  `releng/` Python tooling; per-component `meson.build`; `embed-agent.py` and
  `embed-helper.py` turn compiled agents/helpers into C arrays embedded in `frida-core`.
- **Native dependencies:** GLib/GObject, libffi, QuickJS/V8 (JS runtime choices), zlib,
  OpenSSL (for secure transport), platform SDKs (Android NDK, Xcode/macOS SDK, MSVC/MinGW).
- **Bindings/tools:** Python packages (`frida`, `frida-tools`), npm packages (`frida`,
  `frida-web-client-browserify`), PyPI wheels built per platform via `releng`.
- **Runtime protocol:** Frida agent messages over a WebSocket-based control channel
  (`frida-server` default `127.0.0.1:27042`), plus the device/portal abstraction for
  USB/ADB/remote devices.

## 4. Platform-specific APIs (why direct compilation is not viable)

| Area | Upstream mechanism | Browser availability |
| --- | --- | --- |
| Process injection / attach | `ptrace` (Linux/Android), `task_for_pid`/Mach VM (Darwin), `OpenProcess`/`CreateRemoteThread` (Windows) | **Not available** in browser sandbox |
| Memory access | `/proc/<pid>/mem`, `process_vm_readv`, `mach_vm_*`, `ReadProcessMemory`, `mprotect` | **Not available**; only JS heap / WebAssembly linear memory |
| Code patching / breakpoints | `mprotect` + inline trampolines via Gum Interceptor; Stalker JIT code Rewriter | Not available; WebAssembly cannot patch native code pages of host processes |
| Runtime bridges | Android ART/JNI (`Java`/`JavaVM`), Apple ObjC runtime, .NET CLR, Swift | Not available |
| Networking | TCP/UDP sockets, Unix sockets, TLS, WebSocket server (frida-server) | Only HTTP(S)/WebSocket client APIs from a page |
| File system / process enumeration | OS procfs, `/proc`, `frida-helper` | No host process list/filesystem; OPFS/sandbox only |
| Debug info | ELF/Mach-O/PE parsers, DWARF symbol resolution | Not applicable to host processes |
| JS runtime for scripts | QuickJS or V8 embedded in Gum (JavaScriptCore/Node options in old versions) | Browser JS engine (scripts run natively in page realm) |

Graphics/audio: none (Frida is a CLI/daemon/API toolkit; no game/app rendering engine).
Assets in upstream: docs/CI images, web example logos, tracer web-app favicon/CSS, test
SVGs, localization messages for tools. Input is text/CLI and (in the ecosystem) web UIs;
storage is in-process state, files for scripts, and frida-server session state.

## 5. Existing web ports and tools investigated

| Candidate | Finding | Decision |
| --- | --- | --- |
| **Emscripten / WASI SDK / LLVM** | Cannot provide ptrace/injection or host process access; compiled frida-gum in Wasm would only instrument Wasm/its own sandbox | Not used for the daemon; used conceptually only as research reference |
| **Cheerp / TeaVM / Pyodide / Brython** | Not relevant: no JVM/Python app UI to port (upstream CLI is native/Python host tooling) | Not used |
| **frida-web-client-browserify** (`zahidaz`) | MIT browser bundle of the Frida WebSocket client that talks to a real `frida-server` from a page | **Reused** as the remote transport (copied at build time into `public/frida-web-client.browser.js`; shipped as `web/frida-web-client.browser.js`) |
| **reFrida** (`zahidaz`, MIT) | Existing browser IDE for `frida-server` (Monaco editor, console, modules, memory, Stalker, interceptor, templates, monitors, crash log), pure static site | **Reused and extended** as the IDE shell (Frida branding, Browser Lab, Terminal) |
| **frida-python `examples/web_client`**, **frida-tools `tracer`** | Upstream examples of browser UIs; depend on a running frida-server / local bridge | Inspected for protocol/UX reference; not directly reusable as a full port |
| **DevX-Cracked / AssetRipper / UModel / QuickBMS / FFmpeg / ImageMagick / Blender** | Game/Unity/Unreal/asset recovery tools; Frida has no game engine or complex asset formats | Not applicable (documented as evaluated and skipped) |

## 6. Asset formats found

- Upstream `frida`: PNG/SVG/ICO (logos, favicons, docs/social images, test profile SVG),
  CSS, JSON/JS/TS/Vala/C/Python source, XML/UI resources, `.po` localization files, native
  binaries built from source. No textures/models/audio/video or engine resource archives.
- `reFrida` base: SVG banner/social preview, favicon, Font Awesome webfonts (WOFF2) and CSS,
  screenshots (docs), built JS/CSS; brand assets from frida.re (wordmark SVG from
  `https://frida.re/img/logotype.svg`, favicon ICO from `https://frida.re/favicon.ico`,
  retrieved 2026-12-17).
- All original Frida brand assets that are applicable were **reused**; see
  `docs/asset-inventory.md` and `docs/asset-license-report.md`.

## 7. Porting constraints and conclusion

A browser page cannot perform OS-native dynamic instrumentation: no `ptrace`, no foreign
process memory, no code-page patching, no JNI/ObjC bridges. A direct C/Vala → Wasm build
(approach A) would not reproduce Frida's purpose. The only honest way to preserve real
instrumentation is to keep a real `frida-server` as the backend for native targets
(approach C, already enabled through `frida-web-client-browserify` + reFrida).

To make the port useful **without** an external server, the port adds a **Browser Lab**
(strategy D/E hybrid): an in-browser simulated device with real compiled target code bytes
and an in-page implementation of the Frida scripting surface used by the IDE, templates and
CLI. The resulting architecture keeps real remote capability and provides a genuine,
interactive Frida experience inside a static website. See `docs/porting-strategy.md`.
