# Technical report - source investigation

## 1. Application under study

- **Application:** Ghidra 12.2 PUBLIC (release tag `Ghidra_12.2_build`, asset
  `ghidra_12.2_PUBLIC_20261016.zip`, 569,712,708 bytes).
- **Source:** https://github.com/NationalSecurityAgency/ghidra (master branch is 12.3 DEV;
  the port uses the 12.2 release because it is the current stable release and matches the
  prebuilt JARs).
- **Purpose:** software reverse engineering suite: project manager, binary importers,
  disassembly, decompiler, data types, graphs, version tracking, scripting and plugins.
- **License:** Apache-2.0 with per-module third-party notices (see
  `docs/asset-license-report.md`).

## 2. Languages and code size

| Language | Where | Role |
|---|---|---|
| Java | 46 modules in the web profile (158 module JARs in the full release) | Application, Swing UI, project model, importers, analyzers, plugins, scripting API |
| C++ | `Features/Decompiler/src/decompile/` | Native decompiler (SLEIGH-driven), compiled to `decompile` executables |
| C | Decompiler zlib, PDB/7-Zip helpers, processor test utilities | Native helpers |
| SLEIGH | `Processors/*/data/languages/*.slaspec`, `.sinc` | Processor instruction semantics; compiled to `.sla` |
| Python | `Features/PyGhidra`, `ghidra_scripts/*.py` | Python scripting bridge and example scripts |
| Gradle / Groovy | Build files in the source repository | Build system (not needed for the release-based web build) |
| JavaScript / HTML / CSS | `web/` in this port | Browser launcher page and CheerpJ integration |

## 3. Engine and frameworks

- **UI toolkit:** Java Swing and AWT, with Ghidra's own docking framework
  (`Framework/Docking`): `PluginTool`, dockable components, actions, menus, key bindings,
  themes (`ApplicationThemeManager`), icons and drag-and-drop.
- **Help:** JavaHelp (`javax.help`) with per-module help sets and HTML topics.
- **Data storage:** Ghidra's own database (`Framework/DB`, `FileSystem`, `Project`) using
  its local file system and a custom object serialization layer.
- **Logging:** Log4j 2 (`log4j-core-2.26.1.jar`).
- **Libraries bundled in module JARs:** Guava, Apache Commons (IO, Compress, Lang, Collections),
  Bouncy Castle, JNA, ASM, Jython, JFlex, RSyntaxTextArea, FlatLaf, and others listed in
  each module's `LICENSE.txt`.
- **Build system:** Gradle in the source repository; the web port consumes the official
  release JARs and runtime tree instead of rebuilding Ghidra from source.

## 4. Platform-specific APIs found

| Area | Desktop implementation | Browser port handling |
|---|---|---|
| Windowing / rendering | AWT/Swing on X11/Win32/macOS | CheerpJ 5 Swing/AWT window manager (HTML `.cjWindow` elements with canvases) |
| File system | `java.io.File`, `FileChannel`, random access files | CheerpJ `/app` read-only HTTP filesystem (Range requests, `index.list` listings) and `/files` IndexedDB read-write storage. CheerpJ 5.0 `FileChannel.tryLock()` throws `NullPointerException` in `sun.nio.ch.FileLockTable.add()`; the launcher sets `generic.util.LockFactory.supportsChannelLocking=false` by reflection so Ghidra uses its pure-Java `FileLocker` for project locks. CheerpJ 5.0 also lacks the native `sun.nio.ch.UnixDispatcher.init`, so `new ServerSocket()` throws `UnsatisfiedLinkError`; a compatibility `ghidra.framework.store.FileIDFactory` (same API, clock + counter IDs instead of a temporary `ServerSocket`) replaces the original class in the fat JAR. The scripting plugin lock `ghidra.app.plugin.core.osgi.OSGiParallelLock` also calls `FileChannel.lock()`; a no-op drop-in replacement is linked first. A drop-in `ghidra.framework.GModule` reads the generated `web-data-index.txt` instead of probing every file under module `data/` folders with one HTTP request each |
| Preferences / settings | `~/.config/ghidra`, `~/.ghidra` | `/files/ghidra_settings/ghidra/ghidra_12.2_PUBLIC` (persistent IndexedDB) |
| Native processes | `ProcessBuilder` for `decompile`, `demangler_gnu`, `pdb.exe`, `7z` | **Not supported** by CheerpJ; native `os/` binaries are excluded |
| Class loading | `java.system.class.loader=ghidra.GhidraClassLoader` | Cannot replace system class loader in CheerpJ; custom launcher + single-JAR lookup files |
| Network | Java sockets, HTTP, Ghidra Server RMI | Browser fetch works for HTTP resources; Ghidra Server and BSim are excluded |
| Clipboard / drag-and-drop | AWT clipboard, Swing transfer handlers | CheerpJ window manager provides basic clipboard and upload/download buttons |
| Printing / desktop open | `java.awt.print`, `Desktop.open` | Not supported / limited in browser |
| Scripting | Java (built-in), Python via PyGhidra/Jython | Java scripting is not usable in this browser build (`GhidraScriptMgrPlugin` fails on `FileChannel.lock`); Python scripting is not available (PyGhidra excluded) |
| Audio | None (Ghidra has no audio) | Not applicable |

## 5. Graphics, input, networking and storage

- **Graphics:** Swing components are painted by CheerpJ into per-window HTML canvases.
  Ghidra's original themes, fonts, icons, splash screen and layout are therefore preserved.
  No WebGL/3D pipeline is involved.
- **Input:** Mouse and keyboard events on the CheerpJ window elements are forwarded to Swing.
  The preview tests clicked the real Swing buttons (User Agreement, Tip of the Day, File menu,
  New Project wizard).
- **Networking:** The page loads CheerpJ from `cjrtnc.leaningtech.com` and Ghidra resources
  from the same origin as `index.html`. Ghidra's own HTTP clients (PDB symbol servers, update
  checks) use Java networking inside CheerpJ; no server-side component is required.
- **Storage:** `/files` is persisted in IndexedDB per origin. User preferences and projects
  live there. Files placed in `/files/downloads` are downloaded to the user's computer;
  files uploaded through CheerpJ's upload button land in `/files/uploads`.

## 6. Asset formats found

| Category | Formats | Count in staged runtime |
|---|---|---|
| Java code and embedded resources | `.jar` | 96 module JARs (merged into `ghidra-web.jar`) |
| Processor definitions | `.sla`, `.slaspec`, `.sinc`, `.ldefs`, `.pspec`, `.cspec`, `.dwarf`, `.opinion`, `.idx`, `.sng` | 60 `.sla`, 60 `.slaspec`, 124 `.sinc`, 11 `.ldefs`, 27 `.pspec`, 43 `.cspec` |
| Data type archives | `.gdt` | 7 (generic, win32, mac_10.9) |
| Configuration / metadata | `.properties`, `.xml`, `.json`, `.manifest`, `.prf`, `.filter`, `.txt`, `.lang`, `.map` | 155 XML, 28 properties, 5 JSON, 14 parser profiles |
| Help / docs | `.html`, `.htm`, `.md` | inside JARs + `web/docs/` |
| Images | `.png`, `.gif`, `.jpg`, `.svg`, `.ico` | inside JARs; 6 PNGs extracted to `web/assets/` |
| Fonts | `.ttf`, `.otf` | inside JARs |
| Source assets | `.cc`, `.hh`, `.c`, `.h`, `.cpp`, `.java`, `.py`, `.y`, `.l`, `.rs` | Decompiler C++ sources, Ghidra scripts |
| Native binaries (not shipped) | `os/linux_x86_64/*`, `os/win_x86_64/*`, `os/mac_*/*` | excluded |

The full per-file inventory is generated by `scripts/asset_inventory.py` into
`web/assets/asset-manifest.json` and summarized in `docs/asset-inventory.md`.

## 7. Existing web ports and conversion tools

- **`roman01la/ghism`** - Ghidra decompiler in WebAssembly + minimal web frontend + optional
  Modal cloud worker. No license, so it cannot be reused; studied only.
- **`ant4g0nist/pyre`** - MIT-licensed Ghidra decompiler WASM + React/Monaco UI. Viable
  fallback for decompilation only; does not provide Ghidra's project system or full UI.
- **CheerpJ 5.0** - browser JVM with Java 25 preview, Swing/AWT window manager and virtual
  file systems. Directly runs the real Ghidra application.
- **TeaVM / J2CL / GWT / JWebAssembly / GraalVM** - no complete Swing/AWT/JavaHelp runtime
  for Ghidra; rejected.
- **Ghidra `GhidraJarBuilder`** - upstream single-JAR builder; its lookup-file design is
  reused for fast class discovery under CheerpJ.
- **Game/engine tools** (AssetRipper, Cpp2IL, UModel, FModel, QuickBMS, Blender, FFmpeg,
  ImageMagick, Noesis, etc.) - not applicable to this Java/Swing application.

## 8. Proposed strategy (and what was implemented)

1. Run the unmodified Ghidra 12.2 classes on CheerpJ 5.0 (Java 25 preview).
2. Replace only the JVM launcher entry point with a small custom launcher that avoids the
   unsupported system class loader, enables single-JAR class lookup and selects Ghidra's
   `FileLocker` instead of `FileChannel` locking (unsupported by CheerpJ). In addition,
   three drop-in classes are linked first in the fat JAR: a socket-free
   `ghidra.framework.store.FileIDFactory`, a no-op `ghidra.app.plugin.core.osgi.OSGiParallelLock`
   and a `ghidra.framework.GModule` that uses the generated data-file index instead of
   probing every module data file over HTTP. No original class file is edited on disk; the
   incompatible or slow classes are replaced at JAR assembly time by drop-in classes with
   the same public APIs.
3. Serve a trimmed Ghidra runtime tree from static hosting with CheerpJ `index.list` files
   and empty `index.html` directory markers.
4. Merge the 96 module JARs into one fat JAR (`ghidra-web.jar`, 75.7 MiB) to avoid 96
   separate HTTP class-path resources.
5. Keep all original themes, icons, fonts, help, processor languages and data type archives.
6. Document unsupported native features honestly (decompiler, GNU demangler, PDB helper,
   Ghidra Server, BSim, Python scripting, debugger agents).
