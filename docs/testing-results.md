# Testing results

## 1. Environment

| Item | Value |
|---|---|
| Ghidra | 12.2 PUBLIC (`Ghidra_12.2_build`, release archive `ghidra_12.2_PUBLIC_20261016.zip`) |
| Browser JVM | CheerpJ 5.0 (Java 25 preview), loaded from `https://cjrtnc.leaningtech.com/5.0/loader.js` |
| Build JDK | Eclipse Temurin 25 (`jdk-25.0.5.1+2`) |
| Web server | `node server.mjs` on port 3001 (Range requests + CheerpJ `index.list`) |
| Preview browser | Chromium-class browser, 1440x900 viewport after resize |
| Test binary | `testdata/crackme.elf` (x86-64 Linux ELF, 17,680 bytes, built with `gcc -O0 -g`) |

## 2. Build verification

- Full rebuild `GHIDRA_RELEASE=... JDK_HOME=... scripts/build.sh` finishes in
  about 14 seconds: 96 module JARs, 39,357 fat-JAR entries (75.7 MiB), 1,470 runtime files,
  201 directories, 1,874 asset files; output size about 220 MiB. The fat-JAR entry count
  includes the two drop-in shim classes.
- `web/ghidra-web.jar` contains `OSGiParallelLock.class` (entry index 1),
  `FileIDFactory.class` (index 2) and `GhidraWebLauncher.class` (index 5), so the drop-ins
  precede the original Ghidra classes.
- Static server smoke test: `GET /` -> 200, `GET /ghidra-web.jar` -> 200,
  `Range: bytes=0-99` -> 206.
- The local machine has no display; Ghidra's desktop UI cannot be launched outside the
  browser here. The original 12.2 release was also checked headless (see section 5).

## 3. Browser test performed

1. Page loaded, CheerpJ runtime loaded, launcher classpath and `/app` filesystem appeared.
   Cold startup took about 5-8 minutes in the preview browser.
2. Ghidra splash screen appeared, followed by the User Agreement dialog.
   Clicked "I Agree".
3. Tip of the Day dialog appeared. Dismissed it.
4. Front-end window appeared: title `Ghidra: NO ACTIVE PROJECT`, menus File, Edit, Project,
   Tools, Help, original toolbar icons, Tool Chest.
5. Opened Help. The JavaHelp window displayed the original topic tree and help content.
6. `File > New Project...`: the original New Project wizard opened. Created a Non-Shared
   project at `/files/TestProj`. Project tree appeared in the front-end.
7. Uploaded `testdata/crackme.elf` via CheerpJ window upload button to `/files/uploads`.
8. `File > Import File...`: selected the ELF. Import dialog showed x86-64 ELF format.
   Import result: 8,441 bytes, 39 memory blocks, 16 functions, 50 symbols, 38 data types.
9. Opened the program in CodeBrowser. The Listing showed disassembled `checksum` and `main`
   with x86-64 instructions, Program Tree, Symbol Tree and Data Type Manager. DWARF was
   unchecked in Analysis Options; default Auto Analysis aborted in the DWARF analyzer.
10. Opened the Decompiler window: empty dock. Analysis reported
    `Decompiler Not Found - os/null/decompile does not exist`.
11. An `Error Restoring Plugins` dialog appeared during program open/plugin restoration.
    Closing it let CodeBrowser continue. The log showed `GhidraScriptMgrPlugin` failed to
    construct because `OSGiParallelLock` calls `FileChannel.lock()`, which throws
    `NullPointerException` under CheerpJ.
12. Resized the viewport to 1440x900; the CheerpJ virtual screen followed the browser
    viewport.

### Errors observed in the browser console

- `sun.nio.ch.FileLockTable.add` NullPointerException from `FileChannel.tryLock()` (project
  locking) - fixed by the launcher `LockFactory.supportsChannelLocking=false` setting.
- `UnsatisfiedLinkError` for `sun.nio.ch.UnixDispatcher.init` from `new ServerSocket()` in
  `FileIDFactory.createFileID()` - fixed by the socket-free drop-in.
- `NullPointerException` from `FileChannel.lock()` in `OSGiParallelLock` - a no-op drop-in
  was added after the test.
- `ClassNotFoundException` during DWARF line-info import; the missing class name was not
  captured in the browser log. The original release handled the same ELF headless (see
  section 5), so this is web/CheerpJ-specific and remains open.
- `Decompiler Not Found - os/null/decompile does not exist` - expected, native decompiler
  cannot run under CheerpJ.
- `JIT failure` for `javax.swing.text.html.CSS.mergeTextDecoration` and
  `NullPointerException`/`NoClassDefFoundError` from `sun.font.HBShaper` while painting
  some dialogs. Windows still worked; at 500x631 some file chooser bottom buttons were
  clipped.

## 4. Problems found and fixes applied

| Problem | Cause | Fix |
|---|---|---|
| `FATAL: ghidra.GhidraClassLoader` | CheerpJ cannot replace the JVM system class loader | Custom launcher `web.GhidraWebLauncher` repeats `GhidraRun` startup without that loader |
| Module discovery stalled / `JarFile` re-download | CheerpJ `JarFile` scans of a 76 MB JAR are slow and stalled | Single-JAR lookup files `EXTENSION_POINT_CLASSES` and `classModuleTree`; launcher overrides `inSingleJarMode()` |
| Static directory listing / `isDirectory()` failed | CheerpJ needs `index.list` and URLs ending in `/` | `scripts/generate_indexes.py`, empty `index.html` markers, server `301` redirects |
| Project creation failed with `FileLockTable.add` NPE | `FileChannel.tryLock()` throws in CheerpJ | Launcher reflectively sets `LockFactory.supportsChannelLocking=false`, uses pure-Java `FileLocker` |
| Import failed with `UnixDispatcher.init` `UnsatisfiedLinkError` | `FileIDFactory` uses `new ServerSocket()` | Drop-in `ghidra.framework.store.FileIDFactory` using clock + counter IDs |
| `Error Restoring Plugins` / `GhidraScriptMgrPlugin` constructor failure | `OSGiParallelLock` calls `FileChannel.lock()` | No-op drop-in `ghidra.app.plugin.core.osgi.OSGiParallelLock` linked first in the fat JAR; browser UI not re-tested |
| Default analysis aborted on `-g` ELF | DWARF analyzer `ClassNotFoundException` | Documented limitation; uncheck `DWARF` in Analysis Options. Not fixed |
| Decompiler dock empty | Native `decompile` executable absent | Documented limitation; no WASM bridge implemented |
| Initial UI clipping at 500x631 | Small preview viewport / CheerpJ Java 25 preview JIT issues | `app.js` keeps virtual screen equal to viewport; tested at 1440x900 |

## 5. Headless comparison with the original release

The official Ghidra 12.2 release was run with `support/analyzeHeadless` using JDK 25
against the same `crackme.elf` and the same project settings. It imported the ELF (same
39 memory blocks, 16 functions, 50 symbols) and the DWARF analyzer succeeded: 26 source
map entries and 10 data types. This confirms that the DWARF failure exists only in the
browser/CheerpJ environment. The headless run created 60 empty `*.sla.lock` files in the
release tree; `scripts/stage_runtime.py` now skips `*.lock` files so they are not staged.

## 6. Post-test changes not re-tested in the browser

After the browser test, these changes were made and verified by build/static checks only:

- No-op `OSGiParallelLock` drop-in (aims to let `GhidraScriptMgrPlugin` construct so the
  plugin error dialog disappears; Java script execution still unverified).
- Script cleanup (removed dead code), documentation sync, root `LICENSE` copy.
- Filter of stray `*.lock` files in `stage_runtime.py` and clean rebuild (1,470 files).
- The full browser flow (startup, agreement, project, import, disassembly) was **not**
  re-run after these changes; the preview environment starts slowly and was flaky.

## 7. Screenshots

Original full-resolution screenshots are in `docs/screenshots/` and served at `/docs/screenshots/`:

- `ghidra-user-agreement.png`
- `ghidra-frontend.png`
- `ghidra-new-project.png`
- `ghidra-project-created.png`
- `ghidra-import-options.png`
- `ghidra-import-results.png`
- `ghidra-analysis-options.png`
- `ghidra-disassembly.png`
- `ghidra-decompiler-not-found.png`

## 8. Test data

- `testdata/crackme.c` - small C program (`checksum` and `main`).
- `testdata/crackme.elf` - x86-64 ELF built with `gcc -O0 -g` (17,680 bytes).
