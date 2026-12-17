# Testing Results (Phase 7 & 8)

Environment: Linux VM (Ubuntu 24.04-class), Node.js 24.22.1, pnpm via Corepack, Python 3.12.3,
gcc 13.3.0, vitest 4.0.18 (happy-dom), Vite 7.3.1. Upstream Frida 17.32.1 checkout
(`ca8bd8f3…`) was used as reference; a native Frida 17.32.1 Python install
(`/tmp/frida-venv`) was used to compare real CLI banner/help/tracer wording.

## 1. Automated checks

| Check | Command | Result |
| --- | --- | --- |
| TypeScript typecheck | `corepack pnpm exec tsc -p tsconfig.app.json --noEmit` | **Pass** (exit 0) |
| Full unit/integration suite | `corepack pnpm run test:run` | **Pass** — 39 test files, **360 tests passed**, 0 failed (≈5.5 s) |
| Local Lab runtime tests | `vitest run src/__tests__/local/runtime.test.ts` | **Pass** — 19 tests |
| Local Lab CLI tests | `vitest run src/__tests__/local/cli.test.ts` | **Pass** — 10 tests |
| Production build | `corepack pnpm run build` | **Pass** — `tsc -b && vite build`, emits `web/` (index 1.11 kB, JS 612.28 kB / 170.85 kB gzip, CSS 103 kB / 32.66 kB gzip, 3 Font Awesome WOFF2 fonts, favicon, logo, 1.98 MB remote client; total ≈2.9 MB) |
| Theme store tests | included above | Pass after updating storage key to `frida-web-theme` |

The 360 tests include the original reFrida unit/integration suite (connect guards, session
store, templates, utility runner, monitors, memory/disasm/search panes, console, JSON tree,
modal, storage, etc.) plus 29 new Local Lab tests covering: pointer/memory semantics, real
compiled target bytes & disassembly, module/export lookup, native call simulation, Interceptor
attach/replace/revert/unload, Stalker events/parse, memory scan, DebugSymbol/ApiResolver,
NativeFunction/NativeCallback, Java hooks/instances/registerClass/choose, all lab target
platforms, tick loops, LocalFridaClient sessions/scripts/RPC/errors, and FridaCli
`frida-ps`/`-a`/`-j`, `frida-ls-devices`, `frida-kill`, `frida-trace` (`-i`/`-x`/`-f`,
Ctrl+C), REPL banner/variables/expressions/magic/`object?`/`-f` spawn/error handling. All 15
reFrida templates are loaded against the lab runtime: 11 produce live events on their matching
targets (including `backtrace`, fired by a scripted `malloc(2048)` call), and the 4 iOS/ObjC
templates report `ObjC runtime not available` without errors.

Not run in this session: the opt-in Playwright E2E suite (`src/__tests__/e2e`, requires a
live `frida-server` at `FRIDA_HOST`), and live remote-server UI testing (see §3).

## 2. Browser verification (actual built app)

The production build (`web/`) was served over HTTP on the reserved preview port and opened
in a cloud Chromium browser via the HTTPS preview hostname. Steps and observed results:

1. **Fresh load** — page title `Frida Web — Dynamic Instrumentation in the Browser`; dark
   Frida theme; original `frida-logo.svg` loaded (`naturalWidth > 0`); favicon fetched;
   console log capture on load: **no errors or warnings**.
2. **Auto-bootstrap** — console showed, in order:
   `Connecting to Browser Lab...` → `Lab device: Frida Browser Lab 1.0 (simulated) x64` →
   `Frida runtime: v17.32.1` → `Connected to Browser Lab (simulated device). 14 processes found.`
   → `Attaching to fridalab-target (PID 1337)...` → `Attached to fridalab-target (PID 1337)`.
   Title bar showed attached session, `Browser Lab` pill, `Detach`/`Switch`, `Disconnect`,
   `Terminal`, and the starter script in Monaco.
3. **Run starter script** — clicking **Run** produced log lines
   `Frida fridalab-target · x64 · linux · PID 1337` and `Hooked license_check at
   0x55555555503e — waiting for the next native call...`, then repeated live events every
   ~1.2 s: `event: "license_check"`, `serial: "FRD-0000-0000-0000-0000"`, `returned: 0`,
   `action: "forcing return value to 1"`. Status bar showed `Script Active`.
4. **Terminal mode** — clicking **Terminal** opened the Frida terminal with Frida coral
   prompt/banner; quick-command chips present.
   - `frida-ps` printed all 14 lab processes (systemd… `fridalab-target` 1337,
     `com.fridalab.securevault` 4242, `FridaLab` 5150, `crackme64.exe` 7320).
   - `frida fridalab-target` printed the authentic Frida 17.32.1 banner and attached:
     prompt became `[Local::PID::1337]->`.
   - `Process.enumerateModules().map(m => m.name).join(', ')` returned
     `"fridalab-target, libcrypto.so.3, libssl.so.3, libc.so.6, ld-linux-x86-64.so.2, [vdso]"`.
   - `exit` printed `Detached from fridalab-target (PID 1337).` and returned to `frida> `.
   - `frida-trace -i "open" fridalab-target` printed `Started tracing 1 function. Press Ctrl+C to stop.`,
     `/* TID 0x539 */`, then live `37 ms  open()`, `1836 ms  open()`, `3637 ms  open()`, …
     Pressing Ctrl+C printed `Stopped tracing.` and restored `frida> `.
5. **Disconnect → Connect dialog** — `Session detached: application requested` /
   `Disconnected.`; Connect button opened the dialog showing the Frida Browser Lab card
   (`SIMULATED`, description of 4 targets) and the remote `frida-server` form
   (`127.0.0.1:27042`, TLS, Auth Token). Clicking **Use Browser Lab** reconnected and opened
   the Process Picker listing all 14 processes with **Kill** actions.
6. **About dialog** — logo, `WEB PORT · FRIDA 17.32.1`, Frida Web v1.0.0, honest-limits box,
   credits/links (AiWebPorts, frida/frida, Frida docs, reFrida MIT, frida-web-client MIT),
   LGPL-2.0+/wxWindows and MIT notices.
7. **Theme toggle** — switched to light theme with coral accents; layout remained legible.

Screenshots captured during these checks (in `docs/screenshots/`):
`01-ide-auto-connected.png`, `02-ide-live-hook.png`, `03-terminal.png`, `04-repl.png`,
`05-trace.png`, `06-about.png`, `07-connect-dialog.png`, `08-process-picker.png`,
`09-light-theme.png`.

### 2.1 AiWebPorts main-branch integration (2026-12-17)

The main branch HTML (served locally on the reserved preview port, after deploying `frida`
branch `3920b5b…` and main commit `c4c664b…`) was opened fresh in Chromium. Observed:

- Start search for `frida` returns **Frida — App**; launching it opens a `Frida (GitHub)`
  window with status **Loaded from GitHub** (`GitHub live` tag) from
  `/webapps/frida/index.html` (service-worker proxy → `raw.githubusercontent.com/…/frida/web/`).
- Inside the window the app title is `Frida Web — Dynamic Instrumentation in the Browser`, the
  starter script is loaded, Browser Lab auto-connects (`14 processes found`), and it attaches to
  `fridalab-target` (PID 1337).
- Clicking **Run** produces live `license_check` events with `serial` values and the
  “forcing return value to 1” action.

Screenshot: `docs/screenshots/10-win11-main-branch-app.png`.

## 3. What was not verified live / comparison with native Frida

- **Real remote frida-server over WebSocket from the browser UI** was not exercised
  end-to-end here: the cloud browser cannot reach a server on the VM's localhost, and
  exposing a test server publicly was out of scope. The remote path is the unmodified
  reFrida client + `frida-web-client-browserify`; unit tests cover connection guards,
  history, disconnect, and remote-client construction, and the browser loaded and executed
  the 1.98 MB client script without errors.
- **Native Browser Lab execution** is simulated by design; hooks and memory effects are
  validated against the lab's own tick loops and tests, not against a native ELF process.
- **Performance:** production bundle is 612 kB JS (171 kB gzip) plus the 1.98 MB classic
  remote client and 243 kB of fonts; initial load and lab startup completed in under a second
  in the test browser. Memory usage was not benchmarked (no native memory wasm heap).
- **Browser compatibility:** verified in Chromium (cloud preview) only. The stack uses standard
  React 19/Vite output and browser APIs; Firefox/Safari were not run. Monaco loads from
  jsDelivr in this environment.

## 4. Issues found and fixed during testing

- `tsc` errors in Local Lab modules (type-only imports, unused symbols) — fixed before test run.
- Read-only `.rodata` writes during setup — setup now uses `memory.poke`.
- `TargetConfig.suspended` missing — set after construction.
- REPL `var/let/const` variables were not visible to later expressions — variables are now
  written to the REPL scope by `setReplVar`.
- CLI `object?` help printed lowercase `number` — normalized to `Number`/`BigInt`/`Undefined`
  labels to match the intended REPL help format.
- Connection dialog remote address field could show `127.0.0.1:27042` while the store still
  held `browser-lab` — split into local `remoteUrl` state and explicit `setServerUrl` on connect.
- Title bar repeated "Frida Browser Lab" badges for the lab device — device badges are now
  shown only for remote connections; the lab connection pill identifies the Browser Lab.
- Connection error path could leave `busy` true when an exception occurred before the outer
  `finally` — explicit reset added.
