# Porting strategy and tool research

## 1. Why this is a Java desktop port, not a game engine port

Ghidra 12.2 is a large Java Swing application:

- Java: ~98% of the code (46 modules in the web profile; 158 module JARs in the full release).
- C++: the native decompiler, demangler, PDB helper, 7-Zip and SLEIGH compiler helpers.
- SLEIGH: processor language specifications (`.slaspec`, `.sinc`) compiled to `.sla`.
- Python: PyGhidra integration and example scripts.
- Gradle: build system; Java 25 is the minimum runtime for Ghidra 12.2.

The suggested game/engine tools (Unity, Unreal, Blender, Assimp, FFmpeg, Noesis, etc.) do
not apply: Ghidra has no 3D models, audio, video or engine scenes.

## 2. Options compared

| Option | How it works | Result for Ghidra |
|---|---|---|
| A. Direct compilation with TeaVM / J2CL / JWebAssembly / GWT | Compile Java bytecode to JS/WASM | No complete Swing/AWT/JavaHelp/Jar filesystem stack; Ghidra relies on custom class loaders and reflection. Not feasible without rewriting the UI. |
| B. Compatibility layer | Reimplement missing OS APIs | Needed anyway for files and processes; CheerpJ already provides a browser JVM and Swing window manager. |
| C. Existing runtime: **CheerpJ 5.0** | Runs real Java bytecode (Java 25 preview) with Swing/AWT, a window manager, `/app` HTTP filesystem and `/files` IndexedDB storage | **Chosen.** Runs the unmodified Ghidra 12.2 classes. Its Swing UI, theme and behaviour are the real application. |
| D. Hybrid port | CheerpJ for Ghidra + JS/HTTP `/app` + native WASM bridge for missing native parts | Chosen direction. The Java side is done; the native decompiler bridge is not yet implemented (see limitations). |
| E. Partial rewrite | Rewrite only non-portable parts | Only the native executables would need this (decompiler, GNU demangler, PDB helper). Rewriting the UI would violate the "port the actual application" rule. |
| F. Engine recovery | Recover Unity/Unreal project | Not applicable. |

## 3. Existing web ports studied

### 3.1 `roman01la/ghism`

- Compiles Ghidra's C++ decompiler to WebAssembly with Emscripten (`ghidra_wasm.cc`,
  `ghidra_decomp.cc`).
- Minimal frontend parses ELF/PE/Mach-O sections and decompiles selected functions.
- Architectures: x86 32/64, ARM v8, AArch64, MIPS LE/BE.
- Optional Modal cloud worker for large binaries.
- **License: none** (checked repository files and GitHub metadata: `license: None`).
  Therefore no code, specs or assets were copied. It was only studied.

### 3.2 `ant4g0nist/pyre`

- MIT-licensed project that builds the Ghidra C++ decompiler to WASM
  (`pyre_decompiler.js` + `.wasm`) and serves a React + Monaco frontend.
- Parses ELF, Mach-O, PE and `.wasm`; supports x86, x86-64, AArch64 and WASM modules.
- **Fallback plan** (not implemented here): if the CheerpJ route had failed, a web-native
  shell built on Pyre + original Ghidra assets would be the next step. It would lose the
  Ghidra project model, database, importers, scripting and plugin system, so it is strictly
  a fallback.

### 3.3 Ghidra's own single-JAR distribution builder

`ghidra.util.GhidraJarBuilder` in Ghidra Base builds a runnable single JAR with
`EXTENSION_POINT_CLASSES` and `classModuleTree` lookup files. This port reuses the same
single-JAR lookup design in `scripts/build_singlejar_index.py`, because CheerpJ's HTTP
filesystem makes `java.util.jar.JarFile` scanning of a 76 MB JAR very slow.

## 4. Chosen architecture

```
Browser tab
 ├─ web/index.html, app.js, styles.css   - launcher page, boot overlay, log viewer
 ├─ CheerpJ 5.0 loader (CDN)             - Java 25 preview JVM + Swing window manager
 ├─ /app/ghidra-web.jar                  - fat JAR: unmodified Ghidra 12.2 classes +
 │                                          web.GhidraWebLauncher
 ├─ /app/Ghidra/...                      - trimmed Ghidra runtime tree: themes, languages,
 │                                          help, icons, data, single-JAR lookup files
 ├─ /app/docs, /app/licenses, /app/LICENSE - help pages and license texts
 └─ /files/                              - IndexedDB persistent storage for preferences,
                                            projects, uploads and downloads
```

### Why a custom launcher

Ghidra's normal launcher sets `java.system.class.loader=ghidra.GhidraClassLoader`. CheerpJ
cannot replace the JVM system class loader (`FATAL: ghidra.GhidraClassLoader`). The small
launcher `launcher/src/web/GhidraWebLauncher.java` repeats `GhidraRun`'s public startup
steps without that class loader:

1. Create `GhidraApplicationLayout(new File("/app"))` with `inSingleJarMode() = true`.
2. `Application.initializeApplication(layout, new GhidraApplicationConfiguration())`.
3. Write `lastrun`, set tooltip delay.
4. `GhidraHelpService.install()`, `ExtensionUtils.initializeExtensions()`.
5. Create `DefaultProjectManager` and `FrontEndTool`, call `setVisible(true)` on the Swing EDT.

### CheerpJ `/app` filesystem requirements discovered and solved

- Every JAR/resource is fetched with HTTP Range requests, so the server must support `206`.
- Directory listing is not HTML autoindex: CheerpJ fetches `<dir>/index.list`, one entry per
  line. Solved in `server.mjs` (dynamic) and `scripts/generate_indexes.py` (static files).
- Java `File.isDirectory()` is true only when the final URL ends with `/`. Static hosts
  redirect `/dir` to `/dir/` only when `index.html` exists, so every directory gets an
  empty `index.html` marker. `server.mjs` also answers `301` to `/dir`.
- Ghidra's `GModule.accumulateDataFilesByExtension()` walks every module `data/` directory
  and calls `isDirectory()` on every entry, which is one HTTP request per file under
  CheerpJ. The first build therefore paused for minutes after `Using log file` while
  looking for `.theme.properties` files, and again for `.serial.filter` after the User
  Agreement. `scripts/generate_data_index.py` now writes `web/Ghidra/web-data-index.txt`
  (46 modules, 557 files) and the drop-in `launcher/src/ghidra/framework/GModule.java`
  reads it once per JVM (see "Performance technique: data-file index" below). Closing
  unused modules/processors cut the tree from 201 JARs / 1000+ directories to 96 JARs /
  200 directories and startup from "never finished" to about 5-8 minutes in the preview
  browser (first load, cold HTTP connection; measured before the data-file index).

### Browser compatibility shims

Three platform gaps in CheerpJ 5.0 (Java 25 preview) were found with the real application
and handled without editing the original Ghidra release:

- **File locking:** `FileChannel.tryLock()` throws `NullPointerException` in
  `sun.nio.ch.FileLockTable.add()`. Ghidra's `LockFactory` probes channel locking without
  catching it, which broke project creation. The launcher presets
  `LockFactory.supportsChannelLocking=false` by reflection, so Ghidra uses its pure-Java
  `FileLocker` (lock files) instead.
- **File IDs:** `ghidra.framework.store.FileIDFactory.createFileID()` creates a temporary
  `java.net.ServerSocket` to obtain a unique value. CheerpJ lacks the native
  `sun.nio.ch.UnixDispatcher.init`, so `new ServerSocket()` throws `UnsatisfiedLinkError`
  (not caught by Ghidra's `IOException` handler), and importing a program failed when Ghidra
  tried to create the program database file. `launcher/src/ghidra/framework/store/FileIDFactory.java`
  is a drop-in replacement with the same package, class and method; it builds unique IDs from
  a per-session value, `System.nanoTime()` and an atomic counter, with no socket. The launcher
  JAR is added first to `ghidra-web.jar`, so the JVM loads this class instead of the original.
- **Scripting plugin lock:** `ghidra.app.plugin.core.osgi.OSGiParallelLock` calls
  `FileChannel.lock()` while `GhidraScriptMgrPlugin` constructs, which throws
  `NullPointerException` under CheerpJ and showed an `Error Restoring Plugins` dialog.
  `launcher/src/ghidra/app/plugin/core/osgi/OSGiParallelLock.java` is a no-op drop-in with
  the same package, name and public API, also linked first in the fat JAR. The browser flow
  with this shim was not re-tested.

### Performance technique: single-JAR class lookup

Without the fix, `ClassSearcher.search()` opened `/app/ghidra-web.jar` with
`java.util.jar.JarFile`, which under CheerpJ downloaded the complete 76 MB JAR again and
stalled. Single-JAR mode reads generated `EXTENSION_POINT_CLASSES` and `classModuleTree`
files instead (class search completed in ~17.5 s in the test).

### Performance technique: data-file index

Ghidra's `GModule.accumulateDataFilesByExtension()` finds files by extension by walking
every module's `data/` directory and checking `isDirectory()` on every entry. Under CheerpJ
that is one HTTP request per file, so the first startup spent minutes after `Using log
file` looking for 25 `.theme.properties` files, and
`GhidraObjectInputFilter.configureClientSerialFilter()` did the same walk again for one
`.serial.filter` file. `scripts/generate_data_index.py` writes
`web/Ghidra/web-data-index.txt` at build time and the drop-in
`launcher/src/ghidra/framework/GModule.java` reads that index once. Without the index file
the drop-in runs the original directory walk. On a local JVM, the indexed lookup returned
the same files as the walk for `.theme.properties`, `.ldefs`, `.serial.filter`, `.gdt`,
`.opinion` and `.pdburl` (53 files in total).

## 5. Native components

CheerpJ cannot start native processes (`ProcessBuilder`/`exec` is limited to a JS callback).
Therefore the Linux `os/linux_x86_64/decompile`, GNU demangler, PDB helper and 7-Zip
binaries are not shipped. The Java decompiler plugin is present, so Ghidra will try to start
the native decompiler when the user opens the Decompiler window; this fails and is documented
as a known limitation. The next step for full decompilation support would be a hybrid bridge
from `DecompileProcess` to a WASM build of the Ghidra decompiler (Pyre/ghism approach) or a
remote decompiler service.
