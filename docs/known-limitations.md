# Known limitations

This port runs the real angr 9.2.99 engine in the browser, but some things do not carry over from a native installation or from angr-management. They are listed here honestly.

## Engine and runtime

1. **Unicorn is not available.** `angr/lib/angr_native.so` is removed from the angr wheel and no `unicorn` package is shipped. Any workflow that requires Unicorn (concrete execution with `UNICORN` state options, Unicorn-assisted unconstrained symbolic execution, some tracing helpers) fails or falls back. Pure VEX-based symbolic execution and static analyses work.
2. **angr version is pinned to 9.2.99.** Newer angr releases depend on Rust-based native components (`rustylib`) that were not built for wasm32 here. Features and bug fixes from newer angr versions are not present.
3. **Single-threaded worker only.** Pyodide runs in one Web Worker; multiprocessing, subprocesses and native threads are unavailable. Very large CFG/decompiler jobs will block the worker (the UI stays responsive, but progress messages only arrive between steps).
4. **Memory limit.** WebAssembly memory is bounded by the browser tab (commonly up to ~4 GB with memory64/browser settings, often less on mobile). Large binaries or heavy symbolic execution can exhaust it; only sample-sized binaries were tested.
5. **File system is in-memory (MEMFS).** Uploaded binaries live in the worker's `/work` filesystem until the tab is closed. Nothing is persisted; opening a new binary drops the previous project.
6. **Network needed for boot.** The Pyodide 314.0.8 runtime is fetched from jsDelivr CDN. Without network access (or a self-hosted Pyodide copy) the app cannot start. Local wheels are served by the site.
7. **Only one project at a time.** There is no multi-project workspace, project save/load, undo/redo or binary export.

## Analyses and UI scope

8. **Not angr-management.** The Qt/PySide6 angr-management application is not ported. The web UI is a custom workbench inspired by it, reusing its logo, icons and fonts. Qt-only features are absent: debugger integration (GDB, live traces, breakpoints), plugin manager, project manager, patching/assembler, data-dependency/proximity/trace/source views, knowledge-base browser, themes, saved layouts.
9. **Interactive views cover a focused subset.** Disassembly, decompiler, hex, strings, call graph, symbolic execution and console are wired. Other angr analyses are reachable only through the Python console; some may require APIs that are awkward in wasm or were not exercised.
10. **Symbolic execution form is x86/x86-64 only and single-argument.** It models `func(arg_buffer_ptr)` with `call_state`, a NUL-terminated symbolic buffer, return address `0x40000000` and buffer address `0x50000000`, and solves for `eax != 0` after the first return. Functions with other calling conventions, more arguments, or no reachable return address need custom scripts in the console.
11. **Symbolic execution step limit.** The form stops after 80 SimulationManager steps; complex functions may hit the limit before reaching the return address.
12. **Call graph size cap and readability.** The interactive graph keeps at most 350 functions for large binaries (preferring well-connected non-PLT functions) and marks the graph as truncated. Wide layers are wrapped into rows, but graphs with hundreds of nodes are still dense and require zoom/pan or "Center on selection".
13. **Decompiler output quality follows angr 9.2.99 AIL.** It is not angr-management's latest decompiler; structs, names and C syntax are angr's raw output (e.g. generic `struct_0`, `sub_401020` names for stripped binaries).
14. **Disassembly bytes column truncates at 8 bytes.** Longer x86 instructions show `…`; the complete hex bytes are available in the element tooltip. Only the architectures compiled into the wasm Capstone module are supported; x86-64 was exercised in the browser.
15. **Strings view is heuristic.** It scans selected data sections for printable ASCII runs. UTF-16/wide strings and encodings other than ASCII are not decoded, and string runs inside executable sections are skipped. For PE/Mach-O the section whitelist falls back to all readable non-executable sections if no name matches.
16. **Reference decoding is partial.** x86-64 RIP-relative and immediate targets are decoded to strings, functions and local blocks; indirect calls/jumps and other architectures' addressing modes do not get rich references.
17. **No editing.** The port is read-only: no binary patching, no writable project, no renaming, no comments saved.

## Browser / deployment

18. **Not tested on Firefox, Safari or real mobile devices.** Only Chromium (cloud preview browser) at 1440×900 and a 500×631 responsive viewport was tested.
19. **CSP requirements.** Hosting pages must allow loading scripts/workers/wasm from `cdn.jsdelivr.net` and WebAssembly execution (`wasm-unsafe-eval` in CSP). Strict CSP environments will need a self-hosted Pyodide copy and adjusted policy.
20. **Preview deployment.** The public Freebuff Sites preview URL is available; the production site is not published until the owner approves publishing. The GitHub branch gets its binary artifacts (wheels, images, screenshots) from the preview deployment through the `Sync sources and prebuilt artifacts` workflow, so the preview must stay reachable for that workflow to succeed.
21. **CDN reliability.** Boot depends on the third-party jsDelivr CDN for Pyodide packages. The pinned wheels themselves are hosted with the site.

## Known cosmetic issues

- On the narrow 500 px layout, the log dock and view area are compact; long decompiler output requires scrolling inside the view.
- The `len(cfg.kb.functions)` console value is 26 while the UI shows 24 functions, because angr's knowledge base also contains two `Unresolvable*` stub functions that the UI hides.
