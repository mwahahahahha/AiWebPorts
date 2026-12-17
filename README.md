# Ghidra 12.2 - Web Port

Run the real **Ghidra 12.2** software reverse engineering suite in a modern web browser.

This port runs the unmodified Ghidra 12.2 Java/Swing application on
[CheerpJ 5.0](https://cheerpj.com/) (browser JVM, Java 25 preview). Ghidra's original
classes, Swing UI, themes, icons, fonts, help, processor languages and data type archives
are reused. Only a small launcher and static web shell were added.

![Ghidra 12.2 running in the browser](docs/screenshots/ghidra-frontend.png)

![Ghidra CodeBrowser disassembling an x86-64 ELF in the browser](docs/screenshots/ghidra-disassembly.png)

**Live site (Freebuff Sites):** https://ghidra-12-2-web-port-c2vnup.freebuff.site

## Status

Verified in the browser test (details and errors in
[`docs/testing-results.md`](docs/testing-results.md)):

- Real Ghidra 12.2 front-end window, splash screen, User Agreement, Tip of the Day and
  JavaHelp open in the browser with the original theme, icons and menus.
- Non-Shared project creation in `/files/TestProj` works.
- File upload to `/files/uploads`, import of an x86-64 ELF (`crackme.elf`: 8,441 bytes,
  39 memory blocks, 16 functions, 50 symbols) and CodeBrowser disassembly work. For a
  binary with DWARF debug data, uncheck the `DWARF` analyzer in Analysis Options; the
  default run otherwise aborts in Ghidra's DWARF analyzer.
- **Not available:** native decompiler (verified `Decompiler Not Found`), GNU demangler,
  PDB helper, Ghidra Server, BSim, debugger agents, Function ID, Python scripting. Java
  scripting failed in the browser test (`GhidraScriptMgrPlugin` hit CheerpJ
  `FileChannel.lock()`); a no-op `OSGiParallelLock` shim was added afterwards and was not
  re-tested. See [`docs/known-limitations.md`](docs/known-limitations.md).

## Quick start (use the built site)

```bash
cd web
node ../server.mjs
# open http://127.0.0.1:3001/
```

The first start downloads the CheerpJ runtime, `ghidra-web.jar` (75.8 MiB) and the Ghidra
runtime tree. The boot screen lists the current step and the latest log line. In the cloud
test browser the Ghidra User Agreement appeared about 30-50 seconds after page load and the
front end was ready about 40 seconds after accepting. Accept the Ghidra User Agreement
dialog when it appears.

The live site runs on **Freebuff Sites**. It uses a small Worker (`site/worker.js`) that
serves the static build, adds HTTP Range responses for CheerpJ and rebuilds
`ghidra-web.jar` from 20 MiB parts (static asset files must be under 25 MiB). See
[`docs/build-and-deploy.md`](docs/build-and-deploy.md) for the Sites deployment steps and
other static hosts.

## Rebuild from upstream

```bash
scripts/fetch-deps.sh /tmp/ghidra-web-deps
GHIDRA_RELEASE=/tmp/ghidra-web-deps/ghidra_12.2_PUBLIC \
JDK_HOME=/tmp/ghidra-web-deps/jdk \
scripts/build.sh
```

`PROFILE=full scripts/build.sh` includes all Ghidra processors instead of the 8-processor
web profile.

## How it works

1. `launcher/src/web/GhidraWebLauncher.java` starts Ghidra without its custom JVM system
   class loader (CheerpJ cannot replace it), enables Ghidra's single-JAR lookup mode and
   selects Ghidra's pure-Java `FileLocker` (`LockFactory.supportsChannelLocking=false`)
   because CheerpJ `FileChannel.tryLock()` throws `NullPointerException`.
   `launcher/src/ghidra/framework/store/FileIDFactory.java` is a drop-in replacement for
   the original class: it generates file IDs without `ServerSocket` (CheerpJ lacks the
   native `UnixDispatcher.init`). `launcher/src/ghidra/app/plugin/core/osgi/OSGiParallelLock.java`
   is a no-op drop-in for the scripting plugin lock that calls `FileChannel.lock()`.
   `launcher/src/ghidra/framework/GModule.java` is a drop-in that reads the generated
   `web-data-index.txt` for file-by-extension lookups instead of probing every file in
   every module `data/` directory over HTTP. All launcher classes are linked first in the
   fat JAR.
2. `scripts/build_fatjar.py` merges the 96 selected Ghidra module JARs and the launcher
   into `web/ghidra-web.jar`.
3. `scripts/build_singlejar_index.py` generates `EXTENSION_POINT_CLASSES` and
   `classModuleTree` so Ghidra's class search does not re-download the fat JAR with
   `JarFile` (which stalled under CheerpJ).
4. `scripts/generate_data_index.py` writes `web/Ghidra/web-data-index.txt` (46 modules,
   557 data files) for the `GModule` drop-in.
5. `scripts/generate_indexes.py` writes CheerpJ `index.list` files and empty `index.html`
   markers so Java `File.listFiles()` and `File.isDirectory()` work on static hosting.
6. `web/index.html`, `web/app.js` and `web/styles.css` provide the boot screen, log viewer
   and CheerpJ display integration.

## Repository layout

```text
launcher/       browser launcher source and compiled launcher JAR
scripts/        fetch, build, staging, indexing and asset-inventory scripts
web/            deployable static site (index.html, app.js, styles.css, assets/, docs/)
site/           Freebuff Sites worker and site id; site/assets/ is generated
sites-manifest.json  Freebuff Sites deploy manifest
scripts/package_site.py  copy web/ to site/assets and split the JAR into parts
docs/           technical report, strategy, compatibility, testing, limitations, licenses
server.mjs      local static server with Range requests and CheerpJ directory listings
```

## Documentation

- [Technical report](docs/technical-report.md) - source investigation
- [Porting strategy and tool research](docs/porting-strategy.md)
- [Feature compatibility report](docs/feature-compatibility.md)
- [Testing results](docs/testing-results.md)
- [Known limitations](docs/known-limitations.md)
- [Asset license and attribution report](docs/asset-license-report.md)
- [Asset inventory](docs/asset-inventory.md)
- [Build and deployment guide](docs/build-and-deploy.md)

## Licensing

- Ghidra 12.2 is Apache-2.0. Third-party components keep their own licenses; see
  `web/licenses/`, each module's `LICENSE.txt` and
  [`docs/asset-license-report.md`](docs/asset-license-report.md).
- CheerpJ Community Edition is free for personal and non-business use only and shows its
  banner. Commercial use and self-hosting the runtime require a license from Leaning
  Technologies. The runtime is loaded from the Leaning Technologies CDN; no CheerpJ files
  are included here.
- `roman01la/ghism` has no license and was studied only; no code or assets were copied.
