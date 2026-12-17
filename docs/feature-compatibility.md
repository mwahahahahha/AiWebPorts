# Feature Compatibility Report

Legend: **Yes** = implemented and exercised; **Sim** = supported against the Browser Lab's
simulated OS layer (virtual memory/modules/threads); **Partial** = subset; **No** = not
available; **Remote** = provided by a real `frida-server` through the unchanged reFrida +
frida-web-client path (requires a live server and network reachability).

## 1. Core instrumentation

| Frida feature | Browser Lab (no server) | Real remote `frida-server` | Notes |
| --- | --- | --- | --- |
| Connect / disconnect / device info | Yes | Remote | Lab auto-connects on open (`serverUrl = "browser-lab"`) |
| Enumerate processes / applications | Yes | Remote | Lab has 4 targets + 10 background processes; Android target exposes apps |
| Attach / detach, session state | Yes | Remote | Lab auto-attaches `fridalab-target` PID 1337 |
| Spawn / resume / kill | Sim | Remote | Lab spawnable targets: `fridalab-target`, `com.fridalab.securevault`, `com.fridalab.ios`, `crackme64.exe`; kill resets simulated process |
| Load / unload scripts, compile errors, runtime errors | Yes | Remote | Compile errors reject `createScript`; runtime errors emit `{type:"error"}` |
| `send()` / `recv()` / `script.post()` | Yes | Remote | JSON-serialisable payloads |
| `rpc.exports` invocation | Yes | Remote | Promise-based proxy |
| `setTimeout`/`setInterval`/`clear*`/`setImmediate` | Yes | Remote | Tracked and cleared on script unload |
| Script unload cleanup (hooks/timers) | Yes | Remote | Verified by tests (reverts hooks on unload) |

## 2. Frida scripting API (Browser Lab)

| API | Status | Details |
| --- | --- | --- |
| `Interceptor.attach` / `detachAll` | Sim | `onEnter(args)`, `onLeave(retval)`, `this.context`, `this.returnAddress`, `this.threadId`, `this.depth`, `this.errno`; live lab loops invoke exports, so hooks fire repeatedly |
| `Interceptor.replace` / `revert` | Sim | Native replacements can call original via `NativeCallback`; `Interceptor.flush()` is a no-op |
| `Stalker.follow` / `unfollow` / `flush` / `parse` | Sim | Generates synthetic call/ret/block events for followed exports/threads; `onReceive`/`onCallSummary`; `transform`/`transformCall` accepted; `Stalker.parse` formats events; `garbageCollect`/`exclude` are no-ops |
| `Memory.read*` / `write*` (via pointers) / `alloc*` / `copy` / `move` | Sim | Sparse 4 KiB page virtual memory, protections enforced on writes (`.text` r-x, `.rodata` r--, `.data` rw-); `Memory.alloc`, `allocUtf8String`, `allocUtf16String`, `allocAnsiString`, `readByteArray`, `writeByteArray` |
| `Memory.scanSync` / `scan` | Sim | Patterns with wildcards (`??`, nibble masks) across readable ranges; `onMatch`/`onComplete` |
| `Memory.protect` | Partial | Validates the address is mapped and returns a boolean; it does not change page protections. `Memory.patchCode` and `Memory.free` are not implemented |
| `ptr`, `NativePointer`, `UInt64`, `Int64` | Yes | 64-bit `bigint` core; arithmetic, comparisons, `read*`/`write*`, `readUtf8String`, `readCString`, `readPointer`, `writePointer`, `toMatchPattern`, `equals`, `isNull`, `toJSON` |
| `NULL`, `NativeFunction` | Sim | Calls simulated libc/libcrypto/libssl/Win32 implementations (e.g. `open`, `read`, `connect`, `AES_encrypt`, `ptrace`, `VirtualAlloc`) |
| `NativeCallback` | Sim | Callable JS callbacks passed to replacements/APIs |
| Static `Module.findGlobalExportByName` / `getGlobalExportByName` / `findExportByName` / `getExportByName` / `findBaseAddress` / `findSymbolByName`; per-module `enumerateExports` / `enumerateImports` / `enumerateSymbols` / `enumerateRanges` | Sim | Modules: main target, `libcrypto.so.3`, `libssl.so.3`, `libc.so.6`, `ld-linux-x86-64.so.2`, `[vdso]` on Linux; per-platform equivalents on Android/iOS/Windows. Static `Module.load` throws (unsupported) and static `enumerateImports/Exports` return empty arrays |
| `Process.id`, `arch`, `platform`, `mainModule`, `enumerateModules/Ranges/MallocRanges/Threads`, `findModuleByName`, `getModuleByAddress`, `findRangeByAddress` | Sim | Linux x64, Android arm64, iOS arm64, Windows x64 targets |
| `Thread.backtrace` | Sim | Returns paths through hooked/intercepted frames; `Thread.sleep/suspend/resume` are no-ops |
| `ApiResolver(kind, query)` | Sim | Glob queries over module exports and `debug-symbols`; `objc` kind returns no matches; `onMatch`/`onComplete` |
| `DebugSymbol.fromAddress` / `fromName` / `getFunctionByName` | Sim | Resolves exports, symbols and generated lab stub names; no DWARF |
| `Instruction.parse` | Sim | Decodes real compiled x86-64 instructions (mnemonic/opStr/size/address) from generated table; other architectures use generated stubs |
| `hexdump`, `int64`, `uint64` | Yes | Formatting/64-bit helpers |
| `ObjC` | **No** (`available=false`) | Apple ObjC runtime is not simulated; use real frida-server on macOS/iOS |
| `Java` (Android) | Partial (Sim) | `Java.available=true` on Android target; `Java.use`, `$new`/`new Cls()`, `$init`, static/instance methods, `.overload(...).implementation`, `.implementation = fn`, `Java.registerClass`, `Java.choose`/`chooseSync`, base classes `java.lang.Object`, `android.app.Activity`, `android.content.Context`, `ActivityThread`, `SharedPreferences`, `File`, `Runtime`, `SSLContext`, `ArrayList`, `HashMap`, `Set`, `Iterator`, `Entry`, `Log`, `Build` fields; `$className`; no dex loading, reflection, or full ART fidelity |
| Native CModule | **No** | No in-browser native compiler; use remote frida-server |
| `ObjC`/Swift/.NET bridges | **No** | Not simulated |

## 3. Built-in templates & utility scripts

All 15 reFrida templates are loaded by the test suite against the Local Lab runtime.
Eleven drive live events on their matching lab targets:

`hello`, `hook-native` (`open`), `stalker`, `ssl-pinning-bypass-android` (Java TrustManager
+ native), `java-hook` (Android `Activity.onCreate`), `anti-debug` (Linux `ptrace` loop),
`crypto-trace` (AES/MD5/SHA), `network-trace` (`connect`/`send`/`recv`),
`root-detect-bypass`, `shared-prefs` (Android SharedPreferences), and `backtrace` (installs a
`malloc` hook; fires with a `malloc(2048)` call from the test script).

Four iOS/ObjC templates — `ssl-pinning-bypass`, `objc-observer`,
`jailbreak-detect-bypass`, `keychain-dump` — load without errors on every lab target and
report `ObjC runtime not available`, because the Browser Lab has no ObjC runtime. Select
those templates only with a real macOS/iOS `frida-server`.

Utility scripts and monitors (modules, exports, imports, memory scan, threads, stalker
summary, etc.) run against `LocalFridaClient`; 360 unit/integration tests pass.

## 4. CLI tools

| Command | Support in Frida Web Terminal | Notes |
| --- | --- | --- |
| `frida-ps` | Yes (Lab) | Flags `-a`, `-j`, optional name filter; PID/Name table; JSON output |
| `frida-ls-devices` | Yes (Lab) | Lists local Browser Lab device |
| `frida-kill PID\|NAME` | Yes (Lab) | Kills simulated target (respawns on demand for lab targets) |
| `frida-trace` | Partial (Lab) | `-i PATTERN`, `-x PATTERN`, `-f PROGRAM`, PID/name target, glob matching on module exports, prints `%6d ms  name()` with `/* TID 0x… */` header, Ctrl+C stops. Not implemented: full frida-trace `-a/-A/-I/-X/-O/-c/-C/-s/-S/-J` options and generated handler scripts |
| `frida` REPL | Yes (Lab) | Attach by PID/name, `-f PROGRAM` spawn, `--version`-style info is not a CLI process; prompt `[Local::PID::<pid>]->`, Frida 17.32.1 banner, expression/statement evaluation, `var/let/const` persistent vars, `object?` help, `exit`/`quit`, Ctrl+C detaches, magic `%help`, `%time`, `%env`, `%reset`, `%attach`, `%kill`, `%exit` |
| `frida-ps`/`frida` against **real** remote servers | No (terminal) | Use the IDE connection dialog with a real `frida-server`; the CLI here is a browser-side emulation for the lab |

## 5. IDE features (reFrida shell)

| Panel / feature | Works with Browser Lab | Notes |
| --- | --- | --- |
| Script editor (Monaco, JS/TS), Run, tabs, library, import `.js`, save | Yes | Starter script hooks `license_check` and replaces return with 1 |
| Console (filters, search, export txt/json/csv, clear, repl eval box) | Yes | Live hook events every ~1.2 s |
| Modules panel, exports/imports | Yes | |
| Memory hex viewer / editor | Yes | Virtual memory backing |
| Search (string/pattern memory scan) | Yes | |
| Disassembler tab | Yes | Real x86-64 code for lab main module |
| Process info, file scanner tabs | Yes | |
| Stalker, Interceptor, Monitors, Bookmarks, Crashes panels | Yes | Against lab |
| Templates / utility scripts / command palette | Yes | |
| Connection dialog | Yes | Browser Lab card + remote frida-server form |
| Terminal mode (new) | Yes | Toggle in title bar / View menu; light/dark themes |
| Welcome screen / About dialog | Yes | Frida Web copy, license links, honest limits |
| Light theme and dark theme | Yes | Frida coral accent; dark is the default |

## 6. Not ported / not available in browser

- Native Frida daemon/agent execution inside the browser (impossible under browser security
  model) — delegated to real `frida-server` for true instrumentation.
- `frida-server` management, USB/ADB device discovery, remote frida-server CLI binaries.
- ObjC/Swift/.NET bridges, CModule native code compilation, DWARF debug symbols, full
  Stalker JIT rewriting, full Java/ART runtime, native thread scheduling.
- Upstream GUI apps (none in core Frida; Frida is CLI/daemon/library) and Python bindings.
