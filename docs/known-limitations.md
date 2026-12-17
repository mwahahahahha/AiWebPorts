# Known limitations

## Functional limitations

1. **Native decompiler is not available.** Ghidra's decompiler is a native executable
   (`Features/Decompiler/os/linux_x86_64/decompile`). CheerpJ cannot start native processes,
   so the Decompiler window cannot get a decompiler process. Disassembly, listing, patching
   and the rest of the Java application are unaffected. A hybrid WASM bridge (Pyre / ghism
   approach) or a decompiler service is the path to add decompilation later.
2. **Other native helpers are not available:** GNU demangler, PDB executable helper and
   7-Zip helper. Java demanglers (MicrosoftDemangler, MicrosoftDmang) and the PDB Java
   module are shipped.
3. **Excluded modules:** Function ID, BSim, Ghidra Server, PyGhidra, Debugger agents,
   SystemEmulation, SourceCodeLookup, GhidraGo. See `docs/feature-compatibility.md`.
4. **Processor coverage is trimmed** to x86, ARM, AARCH64, MIPS, PowerPC, RISCV, JVM and
   Dalvik. Set `PROFILE=full` when building to ship all processors (slower startup, larger
   tree).
5. **Optional data removed:** Go type archives (`typeinfo/golang`, 103 MiB) and Windows
   symbol lists (`Base/data/symbols`, 28 MiB) are not shipped. Generic, Win32 and macOS
   data type archives are kept.
6. **Python scripting is not available.** In the browser test, Java scripting was not
   usable either: `GhidraScriptMgrPlugin` failed to construct because its
   `OSGiParallelLock` calls `FileChannel.lock()`, which throws `NullPointerException`
   under CheerpJ, and closing the `Error Restoring Plugins` dialog let CodeBrowser open.
   A no-op drop-in `OSGiParallelLock` was added to the launcher classes after that test;
   the browser flow and script execution with this shim were not re-tested. Python
   scripting needs PyGhidra/native CPython (excluded).
7. **Shared projects / Ghidra Server are not available.** Use Non-Shared projects stored in
   `/files`.
8. **No restore of last opened project by the launcher.** The browser launcher opens the
   front-end main window; use `File > Open Project...` to open a project from `/files`.
9. **File access is virtual.** Ghidra reads `/app` (read-only web files) and `/files`
   (IndexedDB). Local files enter through CheerpJ's upload button on a Java window title bar
   (`Add files to: '/files/uploads'`). Files saved to `/files/downloads` download to the
   computer. Direct `JFileChooser` browsing of the host disk is not possible in a browser.

10. **DWARF debug-info analysis fails.** On an ELF built with `-g`, Ghidra 12.2's DWARF
    analyzer throws a `ClassNotFoundException` during line-information import and aborts
    the default Auto Analysis run. Disable the `DWARF` analyzer in Analysis Options and
    run Auto Analyze again; disassembly then completes. Binaries without DWARF debug
    data do not trigger this analyzer.
11. **Decompiler-dependent analyzers report errors.** `Decompiler Parameter ID` and
    related analyzers look for `os/null/decompile`, then report `Decompiler Not Found`
    and lock-file write errors under read-only `/app`. Disassembly is not affected.
12. **CheerpJ Java 25 preview rendering/JIT issues.** The console logs `JIT failure` for
    `javax.swing.text.html.CSS.mergeTextDecoration` and
    `NullPointerException`/`NoClassDefFoundError` from `sun.font.HBShaper` while painting
    some dialogs. Windows still work, but at a 500x631 initial screen some file chooser
    bottom controls were clipped; resize the browser window to 1440x900 or larger.
13. **Cold startup is slow.** A cold start must load the CheerpJ runtime, the 75.8 MiB fat
    JAR and the Ghidra runtime tree. The longest silent pause (after `Using log file`) was
    Ghidra's `GModule` checking every file under module `data/` folders with one HTTP
    request per file; the generated data-file index removes that walk. In the cloud test
    browser the User Agreement then appeared about 30-50 seconds after page load and the
    front end about 40 seconds after accepting. A slow network or machine can take longer.
    If startup stops responding, clear the site data (IndexedDB `cjFS_/files/`) and reopen
    the page: this restored startup in earlier tests, and the root cause of those earlier
    stalls was not isolated.
14. **Front-end Log panel stays empty.** Log4j logs two harmless errors at startup
    (`Error processing element LogPanelAppender ... CLASS_NOT_FOUND` and `Unable to locate
    appender "logPanel"`): it cannot load Ghidra's custom `LogPanelAppender` class from the
    fat JAR. Ghidra's Front-end Log panel therefore receives no messages. Use the **Log**
    button on the web page to see the startup and runtime console output.

## Performance limitations

1. **Cold startup is slow in the cloud browser.** Every resource is a separate HTTP request and
   the preview proxy adds latency per request. The generated data-file index
   (`web/Ghidra/web-data-index.txt`) removes per-file probes for extension lookups. Observed
   after that change: User Agreement about 30-50 seconds after page load, front end about
   40 seconds after accepting (earlier builds: 4-6 minutes; 5-8 minutes in the first tests).
   Warm browser cache reduces this on later starts.
2. **CheerpJ executes Java through interpretation/JIT-in-JS.** CPU-heavy analysis (auto
   analysis of large binaries, large graphs) is much slower than a desktop JVM. Memory use
   is limited by the browser tab and WASM memory limits.
3. **Download size:** about 76 MiB for `ghidra-web.jar` plus about 134 MiB of runtime tree
   (including 80 MiB of module JARs that are only needed to build the fat JAR and source
   assets). The hosted site is large for a static site; trimming module JARs from the
   runtime tree is possible in a future build.
4. **No streaming compression of the fat JAR during Range requests.** Hosting must support
   HTTP Range requests and should not apply on-the-fly compression to partial JAR responses
   (the CheerpJ server guide warns about this for Firefox).

## Hosting limitations

1. **Directory redirects are required.** CheerpJ detects directories through a redirect to
   a URL ending in `/`. Every directory in `web/Ghidra/` contains an empty `index.html`
   marker so GitHub Pages / Netlify / Vercel redirect `/dir` to `/dir/`. On hosts that do
   not redirect when `index.html` exists, directory detection fails; test your host or use
   `server.mjs` (which answers `301` itself).
2. **`index.list` files are required.** They are generated as real files by
   `scripts/generate_indexes.py`; do not delete them.
3. **HTTPS and Range support are required** for CheerpJ. `python -m http.server` does not
   support Range requests.
4. **CDN dependency:** CheerpJ 5 loads from `https://cjrtnc.leaningtech.com/5.0/loader.js`.
   Self-hosting the CheerpJ runtime requires a commercial license from Leaning Technologies.

## Licensing limitations

1. CheerpJ Community Edition is for personal / non-business use only and shows a banner.
   Commercial use needs a CheerpJ license.
2. Third-party icons/assets inside Ghidra JARs have their own licenses (LGPL, CC-BY, etc.);
   see `docs/asset-license-report.md`.

## Browser / device limitations

1. Desktop browser with mouse and keyboard is required; mobile/touch is not supported.
2. Only modern browsers with WebAssembly and IndexedDB are supported (current Chrome, Edge,
   Firefox, Safari). CheerpJ Java 25 support is marked preview.
3. Clearing site data deletes `/files` (Ghidra preferences and projects).
