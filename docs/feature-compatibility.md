# Feature compatibility report

Status values: **Works** = observed in the browser test; **Present, not verified** = the
original code is shipped and starts, but the full workflow was not exercised; **Not
available** = cannot work in this port.

| Feature | Status | Notes |
|---|---|---|
| Startup and splash screen | Works | Real Ghidra 12.2 splash with original artwork, version and Java 25 runtime text |
| User Agreement dialog | Works | Original Swing dialog; "I Agree" accepted in the browser test |
| Front-end main window | Works | Title `Ghidra: NO ACTIVE PROJECT`, original menus (File, Edit, Project, Tools, Help), toolbar icons, Tool Chest |
| Original theme, fonts, icons | Works | Loaded from original `*.theme.properties` and module JARs; no theme errors after module discovery was fixed |
| Help system | Works | JavaHelp window opens with the original topic tree and content. `docs/WhatsNew.html` and the release help documents are shipped in `web/docs/` |
| Tip of the Day dialog | Works | Original dialog shown and dismissed in the browser test |
| New Project wizard | Works | "File > New Project..." opens the original wizard; Non-Shared project created in `/files/TestProj` |
| Project creation and storage | Works (reopen not tested) | Uses `/files` IndexedDB storage. Project files are created and shown in the project tree; a full browser restart + reopen was not completed in testing. Requires the launcher `FileLocker` setting |
| Import binary (x86-64 ELF verified) | Works | Imported `crackme.elf`: 8,441 bytes, 39 memory blocks, 16 functions, 50 symbols, 38 data types. Requires the drop-in socket-free `FileIDFactory`. Other formats and processors are shipped but not individually tested |
| Disassembly / Listing / Byte Viewer | Works | CodeBrowser shows disassembled `checksum` and `main` (x86-64), Program Tree, Symbol Tree and Data Type Manager. Default analysis on a `-g` binary hits the DWARF analyzer error; disable the `DWARF` analyzer to complete analysis |
| Auto analysis | Partial | Disassembly, symbols and functions complete with `DWARF` unchecked. Decompiler analyzers report `Decompiler Not Found` and read-only `/app` lock-file errors because the native decompiler is absent |
| DWARF debug-info analyzer | **Not available** | Ghidra 12.2 DWARF line-info import throws `ClassNotFoundException` in the browser test and aborts default analysis; binaries without DWARF are unaffected |
| Data type manager | Present, not verified | Generic, win32 and mac_10.9 `.gdt` archives are shipped; tree and built-in types open; applying an archive was not tested. Go type archives are excluded |
| Decompiler (C) | **Not available** | Verified: the Decompiler dock is empty and analysis reports `Decompiler Not Found - os/null/decompile does not exist`. The native `decompile` executable cannot run under CheerpJ |
| GNU demangler | **Not available** | Native executable; module excluded |
| Microsoft demangler | Present, not verified | Java-based modules `MicrosoftDemangler` and `MicrosoftDmang` are shipped |
| PDB symbol server / PDB helper | Partial | Java PDB module is shipped; native PDB helper executable is not |
| Function ID / FID databases | **Not available** | FunctionID module (196 MB) excluded to keep the download small |
| BSim / BSim visualizer | **Not available** | Needs PostgreSQL server and large model data; excluded |
| Version Tracking | Present, not verified | Module shipped; BSim-specific parts excluded |
| Ghidra Server / shared projects | **Not available** | Server module excluded; use Non-Shared projects |
| Debugger (dbgeng, x64dbg, DAP, RMI trace) | **Not available** | Debug modules depend on native agents; excluded |
| Python scripting (PyGhidra) | **Not available** | Needs native CPython; PyGhidra excluded |
| Java scripting / Scripting console | Previously failed; shim not re-tested | In the browser test `GhidraScriptMgrPlugin` failed to construct (`Error Restoring Plugins`) because `OSGiParallelLock` calls `FileChannel.lock()`, which throws `NullPointerException` in CheerpJ. A no-op drop-in `OSGiParallelLock` was added after the test; the browser flow and actual Java script execution were not re-tested |
| Processor coverage | Partial by design | x86, ARM, AARCH64, MIPS, PowerPC, RISCV, JVM, Dalvik. Other processors can be added with `PROFILE=full` |
| File upload / download | Upload works; download not tested | CheerpJ adds an upload button to Java window title bars; uploaded `crackme.elf` to `/files/uploads` and imported it. Downloads from `/files/downloads` were not tested |
| Clipboard | Present, not verified | Provided by CheerpJ window manager |
| Window resizing | Works | `app.js` keeps the CheerpJ virtual screen equal to the browser viewport |
| Static hosting | Supported | `web/` contains only static files; `index.list` and empty `index.html` markers are generated for every directory |
| Mobile / touch | Not supported | Ghidra is a desktop Swing application; a mouse and keyboard are required |

## Removed modules and why

| Module / data | Reason |
|---|---|
| `Features/FunctionID` | 196 MB of FID databases; too large for a static site and not needed for core disassembly |
| `Features/BSim`, `BSimFeatureVisualizer`, `VersionTrackingBSim` | Server-backed similarity features; no server in a static deployment |
| `Features/GhidraServer` | Server component |
| `Features/PyGhidra` | Native CPython bridge |
| `Features/GnuDemangler` | Native executable |
| `Features/SystemEmulation`, `SourceCodeLookup`, `GhidraGo` | Optional features with native/desktop dependencies |
| `Debug/*` | Native debugger agents |
| `Base/data/typeinfo/golang`, `Base/data/symbols` | 103 MB + 28 MB optional data |
| Other processors | Startup request count; use `PROFILE=full` to include all 30+ |
| `**/os/*` native binaries | Cannot execute in CheerpJ |
