# Known Limitations

Frida Web is a hybrid port. Real dynamic instrumentation stays with `frida-server`; the
standalone browser experience is provided by the simulated Browser Lab. These limits are
intentional and are surfaced in-app (About dialog, connection dialog, welcome screen).

## 1. Browser Lab is simulated

- Hooks, memory pages, modules, threads, Java objects and syscalls in Browser Lab are
  virtual. The `fridalab-target` main module uses **real compiled x86-64 code bytes** and a
  real decoded instruction table (so reads, disassembly, exports and `Instruction.parse` are
  authentic), but the code is not executed natively; lab tick loops call TypeScript native
  implementations and simulated hooks.
- Virtual memory is sparse and per-tab; allocations and module data live in JS memory and
  are lost on reload.
- Lab threads are descriptors/contexts, not concurrently executing native threads.
- `frida-trace` traces lab exports only; timings are synthetic (lab tick cadence ~1.2 s).
- Killing a lab target removes/resets it for the lab engine; the IDE session attached to it
  is not automatically re-attached.
- `Memory.protect` does not modify protections; `Module.load`, `Memory.patchCode`,
  `Memory.free`, `Interceptor.replaceFast` are not implemented.
- `Thread.sleep/suspend/resume` and `Stalker.garbageCollect/exclude` are no-ops.
- `ApiResolver("objc", …)` returns no matches.

## 2. Runtime bridges not simulated

- **ObjC / Swift:** `ObjC.available === false`; ObjC templates (e.g. `objc-observer`) cannot
  find classes in the lab. Full ObjC/Swift instrumentation requires a real macOS/iOS
  `frida-server`.
- **Java:** only a subset of the Android Java API and framework classes is modelled for
  `com.fridalab.securevault`; there is no dex loading, ART runtime, real reflection, JNI
  invocation, exceptions across Java/native boundaries, or arbitrary app classes.
- **.NET / CLR, QML, Node.js bindings:** not simulated. There is no Node.js `require`, no
  `CModule`, no `ObjC.bindClass`, no full Gum JS runtime.

## 3. Real instrumentation (remote mode)

- Requires a reachable `frida-server` speaking the Frida WebSocket protocol (reFrida
  recommends frida-server ≥ 16.6.0; this port targets 17.32.1). The browser must be able to
  open a WebSocket to `host:port`; mixed-content rules mean an HTTPS page needs `wss://` or
  TLS (`tls=enabled`/`auto`), and a plain HTTP page is needed for plain `ws://` unless a
  proxy terminates TLS.
- No support for USB/ADB device discovery, spawn gating on remote devices via USB, or
  running the Python `frida-tools` binaries themselves in the browser.
- The remote path was not re-tested live end-to-end in this session (see
  `testing-results.md`).

## 4. CLI limitations

- The terminal CLI is a TypeScript emulation for the lab, not the upstream Python
  `frida-tools` packages. It runs only against Browser Lab targets.
- Supported: `frida-ps` (`-a`, `-j`, substring filter), `frida-ls-devices`, `frida-kill`,
  `frida-trace` (`-i`, `-x`, `-f`, target by PID/name), `frida` REPL with `-f`, magic
  `%help/%time/%env/%reset/%attach/%kill/%exit`, `exit`/`quit`, Ctrl+C.
- Not supported: `frida-trace` advanced flags/handler script generation, `frida-ps -U/-D/-H`
  device selectors, `frida-ls-devices` multiple devices, `%resume/%load/%reload/%unload/
  %autoperform/%autoreload` and other frida-tools magic commands, tab completion, multi-line
  REPL continuation, binary payloads over `send`/`recv`.
- Terminal history is in-memory per view mount; it is not persisted.

## 5. UI / hosting limitations

- **Monaco Editor is loaded from jsDelivr at runtime** (`@monaco-editor/react` loader
  default). Without internet access the editor pane will not initialise; the terminal and
  Browser Lab runtime still load. Offline bundling of Monaco was not added.
- `web/` is a static site (~2.9 MB plus CDN Monaco); no service worker is bundled. The
  AiWebPorts service worker caches branch-app files under its own cache.
- The terminal view uses fixed terminal colours regardless of the light/dark theme.
- Android template guidance notes that Android templates need the Android lab target
  (`com.fridalab.securevault`, PID 4242) attached.
- Local storage keys changed from `refrida-*` to `frida-web-*`; previous reFrida preferences
  do not carry over.

## 6. Not ported from Frida

- `frida-gum`/`frida-core` native code is not compiled to Wasm (not meaningful in a browser
  sandbox and would not provide host process instrumentation).
- No Python/.NET/Swift/QML bindings, no `frida-helper`, no daemon management, no native
  debug-symbol/DWARF loading, no full Stalker JIT rewriting.
