# Testing results

Date: 2026-12-16.

## 1. Test environment

- **Application:** Ghidra 12.2 PUBLIC (release build 2026-Oct-16).
- **Browser JVM:** CheerpJ 5.0 Community Edition, Java 25 preview, loaded from
  `https://cjrtnc.leaningtech.com/5.0/loader.js`.
- **Browser:** cloud Chromium browser (Playwright/CDP automation), 1440 x 900 viewport
  unless noted; preview proxy in front of `server.mjs` on port 3001.
- **Build host:** Linux x86-64, JDK 25 (`javac` 25.0.5), Python 3, Node.js.
- **Build check:** `scripts/build.sh` with `OUT=/tmp/web-build-test` completed in about
  14 seconds: 96 module JARs, 39,357 fat-JAR entries (75.7 MiB), 1,470 runtime files,
  201 directories, 1,874 asset files; output size about 220 MiB. The fat-JAR entry count
  includes the two later drop-in shim classes.
- **Test program:** `testdata/crackme.elf`, an x86-64 ELF PIE executable (17,680 bytes)
  built with `gcc -O0 -g -fno-stack-protector` from `testdata/crackme.c`. It contains
  `checksum()`, `verify()` and `main()`.

Tests were run against the real Ghidra application in the browser through the CheerpJ
window manager. Screenshots are in `docs/screenshots/`.

## 2. Results

| # | Test | Result | Evidence / notes |
|---|---|---|---|
| 1 | Cold startup, splash, User Agreement | **Pass** | Original splash and Swing User Agreement dialog shown; clicking "I Agree" continues startup. Cold startup takes about 5-8 minutes in the cloud preview browser (many small HTTP requests and JIT warm-up). |
| 2 | Tip of the Day, Help window | **Pass** | Original Tip of the Day shown and closed. JavaHelp window opens with topic tree and content (`/docs/WhatsNew.html` served with HTTP 206). Initially failed with 404 because release `docs/` was not copied; fixed in `scripts/build.sh`. |
| 3 | Front-end main window | **Pass** | Title `Ghidra: NO ACTIVE PROJECT`, original menus, toolbar and Tool Chest. Screenshot: `docs/screenshots/ghidra-frontend.png`. |
| 4 | New Project wizard and project creation | **Pass after fix** | First attempt failed on Finish: `Failed to create new project 'DemoProject': null`, `NullPointerException` in `sun.nio.ch.FileLockTable.add` via `FileChannelImpl.tryLock` / `generic.util.LockFactory.supportsChannelLocking`. Fix: launcher sets `LockFactory.supportsChannelLocking=false` so Ghidra uses its pure-Java `FileLocker`. Retest created `/files/TestProj` and window `Ghidra: TestProj` with project tree. |
| 5 | Upload local file | **Pass** | CheerpJ upload control on the window title bar placed the file in `/files/uploads/crackme.elf` (17,680 bytes, checked with `cjFileBlob`). |
| 6 | Import x86-64 ELF | **Pass after fix** | First attempt to confirm import failed during program database creation: `Task Error - Import File - Uncaught Exception: java.lang.UnsatisfiedLinkError: Java_sun_nio_ch_UnixDispatcher_init` from `ServerSocket` in `ghidra.framework.store.FileIDFactory.createFileID`. Fix: drop-in `launcher/src/ghidra/framework/store/FileIDFactory.java` (no sockets). Retest: import dialog detected `Executable and Linking Format (ELF)`, language `x86:LE:64:default:gcc`; Import Results Summary reported 8,441 bytes, 39 memory blocks, 8 instructions, 117 defined data, 16 functions, 50 symbols, 38 data types, ELF shared object. Screenshots: `ghidra-import-options.png`, `ghidra-import-results.png`. |
| 7 | Open program in CodeBrowser | **Pass with error dialog** | Program opens as `CodeBrowser: TestProj:/crackme.elf`. An `Error Restoring Plugins` dialog appears because `GhidraScriptMgrPlugin` construction calls `OSGiParallelLock`, which calls `FileChannel.lock()` and hits the same CheerpJ NPE. After closing the dialog the tool starts; scripting manager is not available. |
| 8 | Auto analysis and disassembly | **Partial** | Default auto analysis on the `-g` binary aborted with `Command Failure (2 Errors)` in the DWARF analyzer (`ClassNotFoundException` during `DWARFImporter` line-info import). Running Auto Analyze again with the `DWARF` analyzer unchecked completed instruction disassembly: `checksum` and `main` are shown with x86-64 instructions (`ENDBR64`, `PUSH RBP`, `MOV`, `CMP EAX,0x1a2b3c4d`, `SETZ`, `RET`, ...), function/variable info, Program Tree, Symbol Tree and Data Type Manager. Analysis reported `Decompiler Not Found (3 Errors)`: `os/null/decompile does not exist` plus lock-file write errors in `/app` from decompiler parameter analysis. Screenshot: `ghidra-disassembly.png`. |
| 9 | Decompiler window | **Not available (expected)** | The Decompiler dock is present but empty. Auto-analysis shows `Decompiler Not Found`: `os/null/decompile does not exist (see GettingStarted.md, 'Building Native Components')`. Screenshot: `ghidra-decompiler-not-found.png`. CheerpJ cannot run the native decompiler executable. |
| 10 | Upload-and-import from `/files` vs `/app` | **Pass via `/files/uploads`** | Browsing `/app` in Ghidra's file chooser showed an empty list in the browser test; `/files/uploads` works. Files in `/files` are IndexedDB-backed and persist with the browser profile. |
| 11 | Viewport resize | **Pass** | `web/app.js` `fitDisplay()` resizes the CheerpJ virtual screen with the browser viewport (500x631 to 1440x900 tested). |
| 12 | Persistent storage | **Partial** | Project and program files are written under `/files` (log: `/crackme.elf: file created (user) (LocalFileSystem)`; project files visible in chooser). Reopening the project after a full browser restart was not exercised to completion within the test window. |
| 13 | Static build reproducibility | **Pass** | Clean build into a separate output directory passed with exit status 0; checksums/Range responses checked with `curl` (206 partial responses, 301 directory redirects, dynamic `index.list`). |

## 3. Issues found during testing and their status

1. **Missing help documents (fixed):** `web/docs/` was empty, so Help links 404ed. The
   build now copies the official release `docs/` (minus the large Javadoc zip/stubs).
2. **Project lock failure (fixed in launcher):** CheerpJ `FileChannel.tryLock()` throws
   `NullPointerException`. Ghidra's `LockFactory` probe does not catch it. The launcher
   presets `supportsChannelLocking=false`, selecting Ghidra's pure-Java `FileLocker`.
3. **Program file ID failure (fixed by drop-in class):** CheerpJ lacks the native
   `UnixDispatcher.init`, so `new ServerSocket()` throws `UnsatisfiedLinkError` and
   program import fails when Ghidra creates the program database file. A drop-in
   `ghidra.framework.store.FileIDFactory` with the same public API generates IDs from
   time/counter values without sockets and is placed first in the fat JAR.
4. **Scripting plugin failure (shimmed, not re-tested):** `GhidraScriptMgrPlugin` could
   not construct because `OSGiParallelLock` calls `FileChannel.lock()` directly (CheerpJ
   NPE), so the plugin was skipped with an error dialog. After the test run, a no-op
   drop-in `OSGiParallelLock` was added to the launcher classes. The browser flow with
   this shim and actual Java script execution were not re-tested.
5. **DWARF debug-info analyzer failure (limitation):** On the ELF built with `-g`, the
   DWARF analyzer throws `ClassNotFoundException` during line-information import and
   aborts the default Auto Analysis run. Disabling the `DWARF` analyzer allows the rest of
   Auto Analysis and disassembly to complete. Binaries without DWARF debug data do not
   hit this analyzer.
6. **Decompiler analyzers report errors (expected):** `Decompiler Parameter ID` and
   related analyzers query `os/null/decompile`, then report `Decompiler Not Found` and
   lock-file write errors under read-only `/app`. Disassembly still completes; the
   Decompiler pane stays empty.
7. **Rendering / JIT messages (limitation):** CheerpJ logs repeated `JIT failure` for
   `javax.swing.text.html.CSS.mergeTextDecoration` and throws
   `NullPointerException`/`NoClassDefFoundError` from `sun.font.HBShaper` while painting
   some dialogs (`DropDownTextField`). The UI remains usable but some dialogs had missing
   bottom controls when the virtual screen started at 500x631; running at 1440x900 and
   resizing the virtual screen works.
8. **Startup responsiveness in the cloud preview (environment):** During long
   synchronous Java phases, the browser tab can stop answering CDP automation calls until
   the phase ends. Two cold boots stalled for several minutes after module scanning.
   Clearing the site's IndexedDB (`cjFS_/files/`) and reopening the page made startup
   reliable again. This is likely related to a stale/busy virtual filesystem after a
   failed import and/or CheerpJ Java 25 preview JIT behavior; the exact cause was not
   isolated. A normal user can clear site data to reset `/files`.

## 4. Freebuff Sites deployment check

Deployed the build to Freebuff Sites after the local tests:

- Production: https://ghidra-12-2-web-port-c2vnup.freebuff.site
- Preview: https://ghidra-12-2-web-port-c2vnup-preview.freebuff.site

The packaged site (`site/assets/`) has 2,251 files (213.9 MiB): the `web/` tree without
`ghidra-web.jar` and the hidden `.cproject`, four `ghidra-web.jar.partN` files (20 MiB each,
last 15.8 MiB) and `ghidra-web.jar.parts.json`. `site/worker.js` serves Range responses
and rejoins the parts; `scripts/package_site.py` builds this tree.

HTTP checks on the deployed URLs:

- `/` -> 200, HTML title `Ghidra 12.2 — Web`.
- `HEAD /ghidra-web.jar` -> 200, `Content-Length: 79451019`, `Accept-Ranges: bytes`.
- Full `GET /ghidra-web.jar` -> SHA-256
  `5f3d21c04a3e25019d407aaee74286a55ef8146f721fd7b45edab7ff58c4bb9d`, equal to
  `web/ghidra-web.jar`.
- JAR Range: `bytes=0-99` -> 206 with length 100 and matching bytes; a 21-byte range
  crossing the 20 MiB part boundary (`20971510-20971530`) -> 206 and matching bytes; a
  128 KiB CodeBrowser block (`75366400-75628543`) -> 206 with `Content-Length: 262144`
  and matching bytes; suffix range -> 206 and matching bytes; invalid range -> 416 with
  `Content-Range: bytes */79451019`.
- Static file Range: `x86-64.sla` `0-99`, `application.properties` `0-20`,
  `generic_clib_64.gdt` `0-0`, `testing-results.md` `0-19` -> 206, correct total size in
  `Content-Range`, correct `Content-Length`, matching bytes. `env.ASSETS.fetch` ignores
  Range (returns 200), so `site/worker.js` adds Range support for all static files.
- `/Ghidra/Processors/x86/data/languages` -> 301 to the trailing-slash URL;
  `index.list` -> 200 `text/plain` and matches the local file; empty directory with
  `Range: bytes=0-0` -> 416 `bytes */0` (same as local `server.mjs`); missing path -> 404.

Full-browser check on the preview URL (the app files are the same as production; the final
production redeploy only updated docs and screenshots after this browser check):

- The page loaded, CheerpJ started, and the launcher discovered all 46 modules.
- The Ghidra User Agreement appeared (`docs/screenshots/ghidra-site-live.png`). After
  clicking "I Agree", the Ghidra 12.2 splash screen appeared
  (`ghidra-site-live-after-agree.png`).
- Ghidra Help, Tip of the Day and the front-end window (`Ghidra: NO ACTIVE PROJECT`)
  opened (`ghidra-site-live-frontend.png`); the launcher log reached `startup complete`.
- No 5xx network responses. Console 404/416 entries were expected missing or empty files,
  as in the local test. The console showed the same `CSS.mergeTextDecoration` JIT message
  as the local test.
- Project creation, ELF import and disassembly were not repeated on the deployed URL;
  the same `web/` build passed those tests locally (section 2).

## 5. What was not tested

- PE, Mach-O, raw binary, JVM/Dalvik or other processor imports.
- Applying `.gdt` data type archives, Version Tracking, graphs, function ID (excluded),
  BSim (excluded), Ghidra Server (excluded), debugger (excluded), Python scripting
  (excluded).
- Saving/closing/reopening the project after a full browser restart.
- File download to the host from `/files/downloads`.
- Deployment behind GitHub Pages, Netlify, Vercel or Cloudflare Pages (Freebuff Sites is
  tested in section 4; local `server.mjs` in section 2). Other static hosts must supply
  Range responses and directory redirects for the generated empty `index.html` markers.
