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
13. **Startup flakiness in the cloud preview.** Cold startup can take 5-8 minutes and
    sometimes stopped responding after module scanning. Clearing the site data
    (IndexedDB `cjFS_/files/`) and reopening the page restored startup. The exact cause
    was not isolated; it may involve stale virtual filesystem state after a failed import
    and CheerpJ JIT behavior.

## Performance limitations

1. **Cold startup is slow in the preview cloud browser** (about 5-8 minutes observed). Every module
   `data/` directory and processor language file is checked with one or more HTTP requests,
   and the preview proxy adds latency per request. Warm browser cache reduces this on normal
   hosting, but CheerpJ issues many small requests during discovery.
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
