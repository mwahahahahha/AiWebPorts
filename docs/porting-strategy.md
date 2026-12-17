# Porting Strategy (Phase 5)

## 1. Approaches compared

| Approach | Fit for Frida | Result |
| --- | --- | --- |
| **A. Direct compilation** (C/Vala → WebAssembly with Emscripten/WASI) | Poor. Frida's purpose is instrumenting **other native processes** via ptrace/VM APIs/JNI/ObjC, none of which exist in a browser sandbox. Wasm frida-gum could only instrument its own Wasm memory. | Rejected; documented in `technical-report.md` |
| **B. Compatibility layer** (re-implement OS APIs for a Wasm build) | Would require emulating a complete OS process model plus dynamic linker/JNI for every target; huge effort and still cannot instrument the user's real processes. | Rejected as full port; a small simulated OS layer is used instead for the Lab |
| **C. Existing runtime / existing tool** (real `frida-server` + browser WebSocket client) | Excellent for real instrumentation. `frida-web-client-browserify` already exposes the Frida protocol to pages, and reFrida already provides a full browser IDE for it. | **Adopted for real instrumentation** |
| **D. Hybrid port** (browser UI + JS Frida API + virtual lab + precompiled real code bytes) | Best way to make the app work standalone in the browser with meaningful, non-superficial behaviour. | **Adopted as the core of this port** |
| **E. Partial rewrite** (rewrite host-only pieces: CLI/REPL, target processes, OS layer) | Necessary companion to D. Frida's Python CLI/REPL (`frida-ps`, `frida-trace`, `frida`) and native targets are rewritten in TypeScript for the browser. | **Adopted** |
| **F. Engine/project recovery** | Not applicable; Frida has no game engine. | Skipped |

## 2. Final architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│ Browser (static site, relative base "./", hostable at /webapps/frida)│
│                                                                      │
│  Frida Web UI (reFrida MIT shell + Frida branding)                   │
│   ├─ TitleBar (Frida wordmark, Browser Lab pill, IDE/Terminal)       │
│   ├─ IDE workspace: Monaco editor, console, panels, templates        │
│   └─ TerminalView: Frida CLI / REPL / tracer emulation               │
│                                                                      │
│  Browser Lab runtime (src/local/*, original TypeScript, MIT)         │
│   ├─ LabEngine: 4 lab targets + 10 background processes              │
│   ├─ LabTarget: real compiled .text/.rodata bytes, imports/exports,  │
│   │  threads, hooks, replacements, Stalker subs, Java classes, tick  │
│   ├─ SparseMemory + NativePointer (64-bit bigint) + decoder          │
│   ├─ frida-api: Script runtime with Frida globals                    │
│   ├─ java-bridge: Android Java API subset                            │
│   ├─ LocalFridaClient: FridaClient (sessions, scripts, RPC, errors)  │
│   └─ FridaCli: frida-ps / frida-ls-devices / frida-trace / frida     │
│                                                                      │
│  Remote path (unchanged reFrida + frida-web-client-browserify, MIT)  │
│   └─ WebSocket ───────────────► frida-server (real OS instrumentation)│
└──────────────────────────────────────────────────────────────────────┘
```

## 3. Reuse decisions

- **UI shell:** reFrida v3.x snapshot (MIT, upstream commit
  `f29f2393c7ca74a880e5ebc71c18faa7315f7282`) is reused instead of writing an IDE from
  scratch: editor, console, modules, memory, disassembler, scanner, Stalker/interceptor/
  monitors/crashes panels, templates, utility scripts, stores, tests. Changes: Frida
  branding (`public/frida-logo.svg`, `favicon.ico`, coral `#EF6456` theme tokens, default dark
  theme, Frida Web titles/copy, `frida-web-*` localStorage keys), integrated terminal view
  and mode toggle, connection store defaulting to the Browser Lab with auto-connect/attach,
  Browser Lab section in the connection dialog, and `WelcomeScreen`/`AboutDialog` rewrite.
- **Remote transport:** `frida-web-client-browserify` (MIT) is kept as the remote
  `frida-server` client. Its prebuilt browser bundle is copied by the Vite build plugin at
  `buildStart` into `public/frida-web-client.browser.js` (gitignored) and shipped as
  `web/frida-web-client.browser.js`. Remote connect behaviour is unchanged except friendlier
  messaging and UI integration.
- **Brand assets:** original Frida logotype SVG (`https://frida.re/img/logotype.svg`) and
  favicon ICO (`https://frida.re/favicon.ico`) are reused as-is (`public/frida-logo.svg`,
  `public/favicon.ico`, retrieved 2026-12-17); the favicon is byte-identical to the upstream
  `frida-tools` tracer favicon.
- **No Frida native code was thrown away or recreated inside the bundle:** the browser bundle
  contains no Frida native binaries; real native instrumentation remains delegated to a real
  `frida-server`.

## 4. Browser Lab design

1. **Real compiled target code.** `lab-target/fridalab_target.c` implements `license_check`,
   `verify_serial`, `check_password`, `generate_token`, MD5/SHA-256/AES helpers, etc.
   `scripts/build_lab_target.py` compiles it with gcc (`-O1 -fno-pie …`), extracts `.text` and
   `.rodata` with `objcopy`, parses `readelf` symbols and `objdump -d` instructions, and emits
   `src/local/labTarget.generated.ts`. The lab maps these real bytes into virtual memory at
   the module's real layout (`fridalab-target` base `0x555555554000`), so Memory reads,
   `Module.findExportByName`, `DebugSymbol`, disassembly and `Instruction.parse` show authentic
   x86-64 code. Execution is simulated by tick loops calling native implementations
   (`native-impl.ts`), not by running the ELF natively.
2. **Simulated OS layer.** `SparseMemory` (4 KiB pages, protections, heap/stack/anon regions,
   file-backed regions incl. `/proc/self/environ`), `NativePointer`/`UInt64`/`Int64` on
   `bigint`, module/import/export tables, virtual threads, `NativeFunction`/`NativeCallback`.
3. **Targets.** Linux `fridalab-target` (PID 1337, x64), Android
   `com.fridalab.securevault` (PID 4242, arm64, Java classes `LicenseManager`,
   `TrustManagerImpl`, `MainActivity`, `Log`, `File`, `ActivityThread`, …), iOS `FridaLab`
   (PID 5150, arm64), Windows `crackme64.exe` (PID 7320, x64), plus 10 generic background
   processes (systemd, sshd, bash, …) for process-list fidelity. Each target ticks on a timer
   (~1.2 s) to produce live calls, file/network activity, anti-debug checks and Java calls.
4. **Frida API compatibility.** `createScriptRuntime(host)` provides `Interceptor`, `Stalker`,
   `Memory`, `Module`, `Process`, `Thread`, `NativeFunction`, `NativeCallback`, `ApiResolver`,
   `DebugSymbol`, `Instruction`, `ptr/nullptr`, `send`/`recv`, timers, `hexdump`, `ObjC` stub,
   `Java` (Android subset) inside a per-script sandbox with load/unload cleanup, REPL
   persistent variables, RPC exports and runtime error reporting.
5. **Client integration.** `LocalFridaClient` implements reFrida's `FridaClient` interface
   (`querySystemParameters`, `enumerateProcesses/Applications`, `attach`, `spawn`, `resume`,
   `kill`, sessions, scripts, `post` → `recv`, `exports` RPC proxy), so the unmodified IDE
   panels, templates, utility scripts, monitors and tests work against it.
6. **CLI terminal.** `FridaCli` emulates `frida-tools` commands for the lab: `frida-ps`
   (`-a`, `-j`, filters), `frida-ls-devices`, `frida-kill`, `frida-trace` (`-i`, `-x`, `-f`,
   Ctrl+C stop, `%6d ms  name()` lines with TID header), and `frida` REPL with the authentic
   Frida 17.32.1 startup banner, `[Local::PID::<pid>]->` prompt, expression evaluation,
   persistent variables, `object?` help, magic commands (`%help`, `%time`, `%env`, `%reset`,
   `%attach`, `%kill`, `%exit`) and `-f` spawn.

## 5. Deployment and integration

- Vite builds to `web/` with `base: "./"` so every URL is relative; the AiWebPorts service
  worker proxies `/webapps/frida/*` to `raw.githubusercontent.com/.../AiWebPorts/frida/web/*`.
- On the AiWebPorts `main` branch, `frida` is registered in `PROXY_APPS`, `branches.json`,
  `branch-apps.js`, `js/data.js`, `assets/icons/app-frida.svg`, `js/apps/branch.js`,
  `js/apps/index.js`, `js/apps/terminal.js`, and the copilot tool alias map so it appears as a
  launchable app on the Win11 desktop.
- Standalone hosting on any static host works from the `web/` directory.
