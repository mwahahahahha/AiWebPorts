# Asset license and attribution report

## 1. Application license

- **Ghidra 12.2 PUBLIC** is released by the National Security Agency under the
  **Apache License 2.0** (`web/LICENSE`, repository root `LICENSE`).
- The release archive contains 158 module JARs and one `LICENSE` file; every module also has
  its own `LICENSE.txt` with notices for bundled third-party components.
- The top-level `web/licenses/` directory is copied unchanged from the release `licenses/`
  directory.

## 2. What this port ships

- The unmodified Ghidra 12.2 module JAR contents for 46 selected modules (96 module JARs),
  merged into `web/ghidra-web.jar` (75.7 MiB). JAR signatures and `module-info.class` are
  removed; class files are unchanged.
- Three drop-in launcher classes with the same package/API as Ghidra classes or a new
  launcher entry point:
  - `launcher/src/ghidra/framework/store/FileIDFactory.java` replaces Ghidra's class of the
    same name (socket-free file ID generation); the original release JAR still contains the
    original class, but the launcher class precedes it in `ghidra-web.jar`.
  - `launcher/src/ghidra/app/plugin/core/osgi/OSGiParallelLock.java` is a no-op drop-in for
    the original lock class, linked first in `ghidra-web.jar`.
  - `launcher/src/web/GhidraWebLauncher.java` is new launcher code and `GhidraWebLauncher`
    manifest entry point.
- The trimmed Ghidra runtime tree in `web/Ghidra/`, `web/docs/` and `web/assets/`: original
  processor languages, data type archives, help HTML, themes, license files, and generated
  CheerpJ directory files (`index.list`, empty `index.html`). No original Ghidra asset is
  modified.
- Six original PNG images extracted unchanged to `web/assets/` for the web page chrome.

## 3. Excluded upstream assets and third-party notices

### 3.1 Excluded modules

FunctionID, BSim, BSimFeatureVisualizer, VersionTrackingBSim, GhidraServer, PyGhidra,
GnuDemangler, SystemEmulation, SourceCodeLookup, GhidraGo, all `Debug/*` modules, and the
non-web processors. Excluding a module also excludes its `LICENSE.txt`; the full release
`licenses/` directory is still included.

### 3.2 Native binaries

All `**/os/*` files (decompiler, GNU demangler, PDB helper, 7-Zip and processor test
helpers) are excluded. They cannot run in CheerpJ.

### 3.3 Optional data

`Features/Base/data/typeinfo/golang` and `Features/Base/data/symbols` are excluded.

### 3.4 Files removed inside kept JARs

`META-INF/*.SF`, `*.DSA`, `*.RSA`, `module-info.class`, and `* -src.zip` files are skipped
during JAR merging.

### 3.5 Documentation

The release `docs/` HTML/API pages are copied to `web/docs/`; third-party notices inside
them are unchanged.

### 3.6 Fonts and icons

Fonts and icons stay inside the original module JARs with their original license files.
CheerpJ provides the browser font rendering.

### 3.7 CheerpJ runtime

CheerpJ is **not** included in this repository. It is loaded from the Leaning Technologies
CDN (`https://cjrtnc.leaningtech.com/5.0/loader.js`). CheerpJ Community Edition is free for
personal and non-business use and displays a banner; commercial use and self-hosting require
a license from Leaning Technologies.

### 3.8 Project references

- **`roman01la/ghism`**: no license file or license metadata was found. No code, data or
  assets from that repository are included in this port. It was studied for architecture
  only.
- **`ant4g0nist/pyre`**: MIT license. It is not included in this port; it is listed in the
  docs only as a possible future fallback for decompilation.

### 3.9 Ghidra NOTICE files

The original Ghidra release archive contains no top-level `NOTICE` file; third-party
notices are in each module's `LICENSE.txt`, which remain inside the kept module JARs and in
the release `licenses/` directory.

## 4. Attribution

- Ghidra: National Security Agency, Apache-2.0. See `web/LICENSE` and
  `web/licenses/`.
- Android, Apple, Microsoft and other bundled specifications/assets: their notices are in
  each module's `LICENSE.txt` inside the respective JAR.
- CheerpJ: Leaning Technologies, loaded at runtime only.
