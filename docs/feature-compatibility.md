# Feature compatibility report

Legend: **Yes** = verified in the browser or by the regression test; **Partial** = works with stated limits; **No** = not available.

## 1. angr engine features exposed by the web workbench

| Feature | Status | Notes / evidence |
| --- | --- | --- |
| Load ELF binaries (via cle) | Yes | `crackme` (ELF64 PIE, 17,600 bytes) and stripped `/usr/bin/true` (26,936 bytes) loaded in the browser. Entry, base, sections, imports, symbols, SHA-256 reported. |
| Load PE / Mach-O / firmware / other cle formats | Partial | cle supports them and the file picker accepts any file, but only ELF binaries were tested in the browser. The string-section whitelist also recognises PE/Mach-O section names with a fallback to all readable data sections. |
| Function discovery (CFGFast, normalize=True) | Yes | `crackme`: 24 functions, 17 call edges, 49 basic blocks. `true.elf`: 215 functions, 221 call edges, 867 blocks in 2.17 s. |
| Normalised functions for the decompiler | Yes | CFGFast is always run with `normalize=True`; decompiler requires it. |
| Disassembly (Capstone 5.0 via wasm side module) | Yes | 25 instructions / 7 blocks for `main`; architecture backends compiled in: x86, ARM, AArch64, MIPS, PowerPC, SystemZ, RISC-V (only x86-64 exercised at runtime). |
| Instruction operand detail | Yes | Capstone `detail = True`; immediate and RIP-relative targets decoded into function/string/local-block references. |
| String extraction | Yes | Scans string-bearing sections (`.rodata`, `.rdata`, `.data`, `.data.rel.ro`, `.dynstr`, `.strtab`, `.interp`, `.comment`, `__cstring`, `__const`, `__data`, `__oslogstring`, fallback to all readable sections). Keeps runs of 4+ characters (containing a letter) plus 2-3 uppercase letters such as `OK`. `crackme`: 13 clean strings. |
| Hex view | Yes | 16-byte aligned rows, address navigation, previous/next, byte highlight when jumping from a string. |
| Call graph | Yes | Layered layout from `cfg.kb.functions.callgraph` (MultiDiGraph), 24 nodes / 17 edges for `crackme`, 215 nodes / 221 edges for `true.elf`. Interactive (pan, zoom, fit, centre, select, double-click to disassemble). |
| AIL decompiler | Yes | `angr.analyses.Decompiler(func, cfg=cfg)` output; `main` matches native angr 9.2.99 (15 lines, 274 characters). Decompiles the selected function on demand. |
| Symbolic execution (SimulationManager) | Partial | The UI form sets up `call_state(func, BUF, ret_addr=RET)` for x86/x86-64 functions with one symbolic argument buffer (1-64 bytes), optional printable-ASCII and non-zero per-byte constraints, steps until return, and solves for `eax != 0`. Verified on `verify` (solution found in ~2.3 s). Other architectures or complex signatures need the Python console. |
| z3 SMT solving | Yes | Official `z3-solver 5.3.3.0` wasm32 wheel. Constraint check `x + 5 == 42` solved in the console. |
| Python console (real angr API) | Yes | Shared globals `angr`, `claripy`, `p`, `proj`, `cfg`; arbitrary Python snippets; stdout/stderr captured; multi-line snippets; history. |
| Job log and progress | Yes | Boot steps, cle, CFG, decompile, symbolic execution and error messages are logged with timestamps. |
| Unicorn engine / concrete execution | No | `angr_native.so` and `unicorn` are omitted. angr's `state.options` using Unicorn silently falls back or raises if forced; `UNICORN` is not available. |
| Unconstrained symbolic execution helpers / Veritesting | Partial | Code exists in angr, but anything requiring Unicorn is unavailable; plain SimulationManager stepping works. |
| Other analyses (data dependency graph, VFG, ReachingDefinitions, …) | Partial | Available from the Python console because the full angr 9.2.99 package is installed; not all are wired into the workbench UI and none beyond CFGFast/Decompiler/SimulationManager were tested. |
| angr-management plugin ecosystem | No | angr-management plugins and its Qt plugin loader are not part of angr core. |

## 2. UI comparison with angr-management

| angr-management desktop feature | Web port |
| --- | --- |
| Dark multi-panel workbench look | Recreated in HTML/CSS using angr-management's original logo, splash image, icons and Source Code Pro fonts. Layout is inspired by angr-management, not a pixel copy. |
| Functions list | Yes, with filter and library tags. |
| Disassembly view | Yes, with block annotations, bytes, mnemonic colouring, references. |
| Decompiler view | Yes, AIL output with lightweight C highlighting. |
| Hex view | Yes. |
| Strings view | Yes. |
| Call graph | Yes, canvas-based. |
| Symbolic execution | Yes, a focused "solve this function" form plus full Python console. |
| Python console | Yes. |
| Log / job output | Yes. |
| Qt main window, menus, dockable panels, themes | No (browser workbench instead). |
| Debugger (GDB, traces, breakpoints) | No - requires native process control. |
| Project save/restore, patches applied back to binaries | No - no persistent storage or binary export was implemented. |
| Binary patching / assembler | No. |
| Data dependency graph, proximity graph, trace viewer, source view | No UI; some analyses remain reachable via the console. |

## 3. Browser and platform compatibility

| Item | Status |
| --- | --- |
| Chromium (cloud preview browser, desktop 1440×900) | Tested; all features above work. |
| Narrow viewport (500×631, preview panel size) | Tested; responsive layout keeps function chips, tabs, views, dock and console usable. |
| Firefox, Safari/WebKit | Not tested. Requires module Workers, WebAssembly side-module support through Pyodide (broadly available in current Firefox/Safari), `BigInt`, `fetch`, `WebAssembly.Exception`. Expect it to work in recent versions but this is unverified. |
| Mobile browsers | Not tested on real devices; only a narrow viewport was exercised. Performance and memory on phones are unknown. |
| Offline use | No - Pyodide runtime is loaded from jsDelivr CDN. Local wheels are served by the site. Self-hosting Pyodide is documented in `build-and-deploy.md`. |
| Browsers with strict CSP blocking `cdn.jsdelivr.net` or `'wasm-unsafe-eval'` | Will fail to boot; a CSP allowing wasm evaluation and the CDN (or a self-hosted Pyodide copy) is needed. |
