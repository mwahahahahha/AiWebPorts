# AI Port Prompt — Phase Checklist

## Phase 1 — Source Investigation
- [x] Complete upstream source cloned and inspected (`frida-src/`, Frida 17.32.1, commit `ca8bd8f3…`).
- [x] Languages identified (C, Vala, C++, Python, TypeScript/JavaScript, plus ecosystem C#/Swift bindings).
- [x] Engine/framework identified (no game engine; native Gum agent + Core daemon + Python CLI/tools).
- [x] Build system and dependencies identified (Meson + Make/configure wrappers, GLib, libffi, QuickJS/V8, OpenSSL, per-platform SDKs; npm/PyPI bindings).
- [x] Platform-specific APIs catalogued (ptrace/Mach/ReadProcessMemory, mprotect, ART/JNI, ObjC, sockets, procfs).
- [x] Graphics/audio/input/networking/storage investigated (no graphics/audio; CLI text input; WebSocket protocol; in-process/file storage).
- [x] Asset formats identified (SVG/PNG/ICO/CSS/fonts/docs; no game assets).
- [x] Existing web ports and similar projects investigated (reFrida, frida-web-client-browserify, frida-python web_client, frida-tools tracer).
- [x] Existing conversion/porting tools checked (Emscripten, WASI SDK, Cheerp, TeaVM, Pyodide, Binaryen, asset tools) and applicability assessed.
- [x] Technical report written → `docs/technical-report.md`.

## Phase 2 — Research Available Tools
- [x] C/C++/Wasm toolchains (Emscripten, WASI SDK, LLVM/Clang, Binaryen, WABT, CMake) assessed: cannot inject into host processes from a browser sandbox; not used.
- [x] C#/Java/Python/Lua/custom-engine routes assessed and rejected as not applicable to Frida's native instrumentation role.
- [x] Existing browser runtime/tool reused where possible: reFrida (IDE shell), frida-web-client-browserify (remote transport).

## Phase 3 — Existing Porting, Recovery & Reverse Engineering Tools
- [x] General porting projects (WebWorks, DevX-Cracked, port2browser) and game/Unity/Unreal/asset tools (AssetRipper, Cpp2IL, Il2CppDumper, UModel, FModel, CUE4Parse, QuickBMS, 7-Zip, FFmpeg, ImageMagick, Noesis, Blender) reviewed; none apply to Frida (not a game/engine/asset archive; no Unity/Unreal content). No untrusted cracked tools were executed.
- [x] Frida-specific tooling inspected: `frida-tools` (`tracer`, `ps`, `repl`), `frida-python` example web client, `frida-web-client-browserify`, reFrida; native Frida 17.32.1 reference installed for behaviour comparison.

## Phase 4 — Asset Preservation, Extraction & Conversion
- [x] Main and third-party licenses inspected (Frida wxWindows Library Licence/LGPL-2.0+; reFrida MIT; frida-web-client MIT; Font Awesome OFL/CC/MIT).
- [x] Original brand assets reused (official Frida logotype SVG, original favicon ICO from frida-tools tracer).
- [x] Asset discovery scan completed → `docs/asset-inventory.md`.
- [x] Asset license & attribution report written → `docs/asset-license-report.md`.
- [x] Automated conversion pipeline created (`scripts/build_lab_target.py`: gcc + objcopy + readelf + objdump → TS data module).
- [x] Visual/functional preservation: original Frida wordmark/favicon, Frida coral `#EF6456` theme, authentic Frida 17.32.1 REPL banner and prompt, CLI output formats.

## Phase 5 — Porting Strategy
- [x] Approaches A–F compared → `docs/porting-strategy.md`.
- [x] Hybrid strategy D+E chosen (reuse existing web IDE + remote client; rewrite host-only CLI/REPL and target environment as Browser Lab; keep real frida-server path for true instrumentation).

## Phase 6 — Implementation
- [x] Existing open-source components reused (reFrida UI/stores/templates, frida-web-client-browserify).
- [x] Original Frida assets reused where permitted; original lab target C code + conversion script created.
- [x] Frida scripting API implemented in-browser (Interceptor, Stalker, Memory, Module, Process, Thread, NativeFunction/Callback, ApiResolver, DebugSymbol, Instruction, Java subset, RPC, timers, send/recv).
- [x] Networking: remote frida-server WebSocket transport preserved; Browser Lab requires no network.
- [x] Storage/persistence: localStorage for settings/tabs/theme/scripts; in-memory lab state.
- [x] Input/UI: Monaco IDE, panels, terminal keyboard handling, light/dark theme, responsive/mobile layout from reFrida.
- [x] Frida Web branding, Welcome/About/Connection dialogs, auto-connect/auto-attach to Browser Lab, terminal mode toggle, View menu entry.
- [x] Deployable static website emitted to `web/index.html` with relative URLs.

## Phase 7 — Testing
- [x] Automated regression tests: 39 files, 360 tests pass (incl. 29 new Local Lab runtime/CLI tests).
- [x] TypeScript strict typecheck passes.
- [x] Production build passes and is exercised in a real browser (auto-connect, live hook events, CLI `frida-ps`, REPL, `frida-trace`, Ctrl+C, disconnect/reconnect, process picker, About, theme toggle, no console errors on load).
- [x] Integrated into AiWebPorts main branch as a GitHub Apps app: verified in Chromium that Frida appears in Start search, opens from `frida/web/index.html` through the service-worker proxy, auto-connects Browser Lab and fires live `license_check` events (`docs/screenshots/10-win11-main-branch-app.png`).
- [x] Testing results recorded → `docs/testing-results.md`.
- [x] Limitations recorded → `docs/known-limitations.md`; compatibility matrix → `docs/feature-compatibility.md`.

## Phase 8 — Debugging and Optimization
- [x] Bugs found during testing fixed (see testing-results §4).
- [x] Bundle kept lean: 612 kB JS (171 kB gzip) + 103 kB CSS + 243 kB fonts; Monaco loaded lazily from CDN; remote client classic script 1.98 MB unchanged.
- [x] No native Wasm heap used; lab memory sparse on demand.

## Phase 9 — Final Deliverables
- [x] Complete web-port source (`src/`, `lab-target/`, `scripts/`, config files).
- [x] Working browser build (`web/index.html` + assets, relative base).
- [x] JavaScript/TypeScript modules (no Wasm needed; lab target metadata generated from compiled code).
- [x] Original assets reused (`public/frida-logo.svg`, `public/favicon.ico`) and conversion script (`scripts/build_lab_target.py`).
- [x] Build scripts (`package.json`, Vite config, build script).
- [x] Documentation (`README.md`, `docs/*`).
- [x] Feature compatibility report (`docs/feature-compatibility.md`).
- [x] Testing results (`docs/testing-results.md`).
- [x] Known limitations (`docs/known-limitations.md`).
- [x] Asset license and attribution report (`docs/asset-license-report.md`), asset inventory (`docs/asset-inventory.md`).
- [x] Static hosting ready (GitHub Pages/Cloudflare/Netlify/Vercel via `web/`).
- [x] Saved to `mwahahahahha/AiWebPorts` branch `frida` and integrated on `main` so Frida appears as a launchable app on the Win11 desktop HTML.
