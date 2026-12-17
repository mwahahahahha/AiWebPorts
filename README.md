# Frida Web

A browser port of **[Frida](https://frida.re)** 17.32.1 — the dynamic instrumentation toolkit —
built for the AI Web Ports collection (`mwahahahahha/AiWebPorts`, branch `frida`).

Frida Web runs fully in a modern browser. It combines a full instrumentation IDE, a Frida
CLI/REPL terminal, and a built-in **Browser Lab** with live simulated devices — and it still
connects to a real `frida-server` over WebSocket for OS-native instrumentation.

![Frida Web IDE — auto-connected to the Browser Lab](docs/screenshots/01-ide-auto-connected.png)

## What works in the browser

- **Browser Lab (no server required)** — opens automatically and attaches to `fridalab-target`
  (PID 1337, Linux x64). Four live lab targets are included:
  - `fridalab-target` — Linux x64 license-check target, backed by real compiled x86-64 code
  - `com.fridalab.securevault` — Android arm64 app with Java + JNI + SSL pinning
  - `FridaLab` — iOS arm64 target
  - `crackme64.exe` — Windows x64 crackme with anti-debug and license checks
- **Frida scripting API in the browser** — `Interceptor` (attach/replace/revert/detach),
  `Stalker` (follow/unfollow/parse/flush), `Memory` (read/write/scan/alloc/protect),
  `NativePointer`, `NativeFunction`, `NativeCallback`, `Module`, `Process`, `Thread`,
  `ApiResolver`, `DebugSymbol`, `Instruction.parse`, timers, `send`/`recv`,
  `rpc.exports`, and a `Java` subset for the Android lab target.
- **Frida CLI terminal** — switch with the **Terminal** button in the title bar:
  `frida-ps`, `frida-ls-devices`, `frida-kill`, `frida-trace`, and the `frida` REPL
  (`%help`, `%time`, `%env`, `%reset`, `%attach`, `%kill`, `%exit`, `object?`).
- **IDE** — Monaco script editor, console with filters/export, module/export browser,
  memory hex viewer and scanner, disassembler, Stalker/interceptor/monitor panels,
  bookmarks, crash log, templates, utility scripts and light/dark Frida themes.
- **Real remote frida-server** — in the connection dialog choose *Connect to frida-server*
  and enter `host:port` (with optional TLS and auth token), or open
  `index.html?host=HOST:PORT&tls=enabled`. A real server is required for true OS-native
  process instrumentation.

### Honest limits

Browser security sandboxes cannot inject into host OS processes, so **Browser Lab is a
simulated environment**: hooks, memory, modules, threads and Java objects are virtual,
though the `fridalab-target` main module is backed by real compiled x86-64 code bytes and a
real decoded instruction table. In the lab, `ObjC.available` is `false` and only a subset of
the Android Java API is modelled. Real instrumentation of real processes needs a reachable
`frida-server`. Browser verification was done in Chromium; Firefox and Safari were not run.
See [docs/known-limitations.md](docs/known-limitations.md) and
[docs/feature-compatibility.md](docs/feature-compatibility.md).

## Screenshots

| Live hook triggered on `license_check` | CLI terminal (`frida-ps`) |
| --- | --- |
| ![Live hook](docs/screenshots/02-ide-live-hook.png) | ![Terminal](docs/screenshots/03-terminal.png) |

| Frida REPL (`frida fridalab-target`) | `frida-trace -i "open" fridalab-target` |
| --- | --- |
| ![REPL](docs/screenshots/04-repl.png) | ![Trace](docs/screenshots/05-trace.png) |

![Frida app opened on the AiWebPorts Win11 desktop (main branch)](docs/screenshots/10-win11-main-branch-app.png)

## Quick start (integrated app)

1. Open the Win11 web desktop (AiWebPorts main branch) and launch the **Frida** app.
2. Frida Web connects to the Browser Lab and attaches to `fridalab-target` automatically.
3. Press **Run** — the starter script hooks `license_check` and forces its return value to 1.
   Console events arrive every ~1.2 s from the live target loop.
4. Click **Terminal** in the title bar and try:
   ```
   frida-ps
   frida fridalab-target
   frida-trace -i "open" fridalab-target
   ```

## Build from source

Prerequisites: Node.js 20+ (tested on 24.22.1), Corepack (`corepack pnpm …`), Python 3 and
gcc/objcopy/readelf/objdump only if you regenerate the lab target metadata.

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm run build        # emits static site into web/ (relative base "./")
corepack pnpm run preview      # serve the production build locally
corepack pnpm run dev          # Vite dev server with HMR
corepack pnpm run test:run     # 360 unit/integration tests
corepack pnpm exec tsc -p tsconfig.app.json --noEmit
python3 scripts/build_lab_target.py   # optional: recompile lab target and regenerate TS
```

`web/index.html` is a self-contained static site (relative asset URLs) that can be hosted at
any path, including `/webapps/frida/` through the AiWebPorts service-worker proxy. Monaco is
loaded at runtime from jsDelivr, so the editor needs internet access on first load. See
[docs/build-and-deploy.md](docs/build-and-deploy.md).

## Project layout

```
index.html                     App shell (dark Frida theme by default)
public/
  frida-logo.svg               Original Frida wordmark (reused brand asset)
  favicon.ico                  Original Frida favicon (from frida.re; same as frida-tools tracer)
  frida-web-client.browser.js  Generated at build time (remote frida-server transport, MIT),
                               gitignored in source and shipped in web/
src/
  local/                       Browser Lab runtime (this port's implementation)
    memory.ts, pointer.ts      Sparse virtual memory + 64-bit NativePointer
    code.ts                    Instruction decoding for compiled lab code
    labTarget.generated.ts     Generated real x86-64 .text/.rodata + insn table
    target.ts, targets.ts      Lab targets, modules, hooks, loops, Java engine
    native-impl.ts             Simulated libc/libcrypto/libssl/Win32 impls
    java-bridge.ts             Frida Java API subset
    frida-api.ts               In-browser Frida scripting API
    client.ts                  FridaClient implementation (sessions/scripts/RPC)
    cli.ts                     frida/frida-ps/frida-trace/frida-ls-devices/frida-kill
  components/, stores/, lib/   Frida Web UI (IDE + Terminal), based on reFrida (MIT)
  __tests__/                   39 test files, 360 tests (incl. 29 Local Lab tests)
lab-target/fridalab_target.c   C source of the Linux lab target
scripts/build_lab_target.py    Automated compile + section/instruction extraction pipeline
web/                           Production build (static, deployable, also served by AiWebPorts)
docs/                          Reports, compatibility notes, screenshots
```

## Documentation

- [Technical report (source investigation)](docs/technical-report.md)
- [Porting strategy](docs/porting-strategy.md)
- [Asset inventory](docs/asset-inventory.md)
- [Asset license & attribution report](docs/asset-license-report.md)
- [Feature compatibility report](docs/feature-compatibility.md)
- [Testing results](docs/testing-results.md)
- [Known limitations](docs/known-limitations.md)
- [Build & deploy guide](docs/build-and-deploy.md)
- [AI Port prompt checklist](docs/ai-port-checklist.md)

## Credits and licenses

- **Frida** © Frida project contributors — LGPL-2.0-or-later with the wxWindows Library
  Licence exception (`COPYING` in `frida/frida`). This port targets Frida 17.32.1 (upstream
  commit `ca8bd8f32cbea6fbf02d4444c5de94d8b9a46b4c`).
- **reFrida** by [@zahidaz](https://github.com/zahidaz) (MIT) — base web IDE shell, UI
  components, stores, templates and remote client integration. See `LICENSE-REFRIDA.md`.
- **frida-web-client-browserify** (MIT) — browser WebSocket client for `frida-server`.
- **Font Awesome Free** — fonts/icons bundled in the build, CC BY 4.0 / SIL OFL 1.1 / MIT.
- Frida Web port code and its lab target are MIT licensed (`LICENSE.md`).
- Frida name and logo are used to identify the upstream project; see
  [docs/asset-license-report.md](docs/asset-license-report.md) for trademark notes.
