# Asset license and attribution report

This report covers every asset that the Ghidra web port uses or ships. It is based on the
official Ghidra 12.2 PUBLIC release (`ghidra_12.2_PUBLIC_20261016.zip`).

## 1. Summary

| Item | License / terms | Redistributed in this port? | Notes |
|---|---|---|---|
| Ghidra 12.2 source and binaries | Apache License 2.0 (NSA / Ghidra project) | Yes, unmodified | `web/LICENSE`, `web/licenses/Apache_License_2.0.txt` |
| Ghidra per-module third-party assets | Individual licenses listed in each module `LICENSE.txt` | Yes, inside the original module JARs | See section 3 and `web/licenses/` |
| Ghidra icons and splash extracted to `web/assets/` | Apache-2.0 (part of Ghidra) | Yes, byte-identical PNGs | Manifest: `web/assets/manifest.json` |
| CheerpJ 5.0 runtime | Leaning Technologies commercial / Community Edition terms | No files are redistributed | Loaded from `https://cjrtnc.leaningtech.com/5.0/loader.js`; see section 4 |
| `roman01la/ghism` | **No license** | No | Studied only; no code or assets copied |
| `ant4g0nist/pyre` | MIT (plus Apache-2.0 Ghidra decompiler sources) | No | Evaluated fallback; no code copied |
| Our launcher, page, scripts, docs | Apache-2.0 (same as Ghidra) | Yes | `launcher/`, `web/index.html`, `web/app.js`, `web/styles.css`, `scripts/`, `docs/`, root `LICENSE` |

## 2. Ghidra main license

Ghidra is released under the Apache License, Version 2.0. The release contains:

- `LICENSE` - top-level Apache-2.0 text, copied to `web/LICENSE`.
- `licenses/` - 30+ third-party license texts, copied unchanged to `web/licenses/`.
  Examples: `Apache_License_2.0.txt`, `Apache_License_2.0_with_LLVM_Exceptions.txt`,
  `Bouncy_Castle_License.txt`, `BSD-2-ORACLE.txt`, `BSD-3-CAPSTONE.txt`,
  `Creative_Commons_Attribution_2.5.html`, `Crystal_Clear_Icons_-_LGPL_2.1.txt`,
  `Eclipse_Public_License_2.0.txt`, `FAMFAMFAM_Icons_-_CC_2.5.txt`,
  `FAMFAMFAM_Mini_Icons_-_Public_Domain.txt`, `GPL_2_With_Classpath_Exception.txt`,
  `LGPL_2.1.txt`, `LGPL_3.0.html`, `MIT.txt`, `Modified_Nuvola_Icons_-_LGPL_2.1.txt`,
  `Nuvola_Icons_-_LGPL_2.1.txt`, `zlib.txt` and others.
- A `LICENSE.txt` inside every module directory (46 modules in the staged runtime). Each
  module license starts with "Ghidra software is released under the Apache 2.0 license. In
  addition, there are numerous 3rd party components that each have their own license" and
  then lists the third-party files and the license that covers each one.

Ghidra is a US Government work in part; the Apache-2.0 grant and the license files in the
release govern redistribution. Module JARs are merged into `ghidra-web.jar` without
changing their class or resource bytes, except two compatibility classes linked first
from `launcher/`: `ghidra.framework.store.FileIDFactory` and
`ghidra.app.plugin.core.osgi.OSGiParallelLock` replace the original classes of the same
name (same packages and public APIs) to avoid CheerpJ socket and file-lock failures. All
other entries stay byte-identical. The port's own source is Apache-2.0; the root
`LICENSE` file holds the same Apache-2.0 text as `web/LICENSE`.

## 3. Per-asset-class review

### 3.1 UI themes, colours and defaults

- Files: `Ghidra/*/data/*.theme.properties`, `Ghidra/Framework/Docking/data/*.theme.properties`,
  theme images and icon mappings.
- License: Apache-2.0, with icon files covered by the module `LICENSE.txt` entries.
- Reuse: loaded unchanged by `ApplicationThemeManager`. This is why the web port has the
  original Ghidra look and not an approximation.

### 3.2 Icons, toolbar images, splash screen, help images

- Original formats: PNG, GIF, JPEG, SVG, ICO (all browser-compatible; no conversion needed).
- Location: inside `Framework/Gui/lib/Gui.jar`, `Features/Base/lib/Base.jar` and the other
  module JARs, under `images/`, `resources/` and `help/` paths.
- Extracted subset for the web page chrome (byte-identical copies):
  - `web/assets/ghidra-icon-16.png`, `ghidra-icon-32.png`, `ghidra-icon-64.png`,
    `ghidra-icon-128.png`, `ghidra-icon-256.png` from `Framework/Gui/lib/Gui.jar!/images/GhidraIcon*.png`.
  - `web/assets/ghidra-splash.png` from `Features/Base/lib/Base.jar!/images/GHIDRA_Splash.png`.
- Third-party icon sets in the original assets (unchanged, inside JARs):
  - Oxygen Icons - LGPL-3.0 (Features/Base)
  - Nuvola Icons - LGPL-2.1 (Features/Base, Gui)
  - Modified Nuvola Icons - LGPL-2.1
  - Crystal Clear Icons - LGPL-2.1 (Docking/Gui)
  - FAMFAMFAM Mini Icons - Public Domain; FAMFAMFAM Icons - CC Attribution 2.5
  - Other icons listed in each module's `LICENSE.txt`.
- The LGPL/CC-BY obligations attach to those icon files. They are kept with their license
  texts in `web/licenses/`; this port does not claim ownership of them. If you strip or
  replace those files, keep the license notices for the ones that remain.

### 3.3 Fonts

- Lato (Regular, Semibold, Light), Liberation Mono, and other fonts are bundled inside the
  original JARs. CheerpJ maps these Java font names to browser fonts (log lines
  `CheerpJ: Font rempping for Lato Semibold`, `Lato Light`, `Liberation Mono`).
- No font files were extracted, converted or added.

### 3.4 Processor languages

- x86, ARM, AARCH64, MIPS, PowerPC, RISCV, JVM and Dalvik `.sla`, `.slaspec`, `.ldefs`,
  `.pspec`, `.cspec`, `.dwarf`, `.opinion` and manual `.idx` files are copied unchanged from
  the release. Each processor module has its own `LICENSE.txt` (Apache-2.0 + any listed
  third-party notices, e.g. processor documentation).

### 3.5 Help documentation

- JavaHelp HTML/topics are inside the module JARs and are used unchanged by Ghidra's help
  system.
- The release `docs/` HTML pages (for example `docs/WhatsNew.html`, which Ghidra opens from
  the welcome page) are copied to `web/docs/`. The large `GhidraAPI_javadoc.zip` and the
  `ghidra_stubs/` C headers are not copied.
- The port's own reports (`docs/*.md`) are copied next to them by `scripts/build.sh`.

### 3.6 Data type archives and Windows symbol data

- Original `Base/data/typeinfo/generic`, `win32` and `mac_10.9` `.gdt` archives are kept
  unchanged (about 21 MiB).
- `Base/data/typeinfo/golang` (103 MiB) and `Base/data/symbols` (28 MiB) are **not**
  shipped to keep the download small. They remain available in the official Ghidra release
  under Apache-2.0; add them back in `scripts/stage_runtime.py` if needed.

### 3.7 Decompiler C++ source (reference material)

- `Features/Decompiler` includes the original C++ decompiler sources (`.cc`, `.hh`, `.sinc`,
  zlib-licensed zlib sources, SLEIGH grammar sources). They are kept unchanged in the
  runtime tree as source assets and as material for a possible future WASM decompiler
  bridge. Their licenses are Apache-2.0 plus zlib (zlib files) and other notices in
  `Features/Decompiler/LICENSE.txt`.
- The prebuilt native `os/` executables are **not** shipped because CheerpJ cannot execute
  them.

### 3.8 Python and Java scripts

- Ghidra ships example/automation scripts (`ghidra_scripts/*.py`, `*.java`). They stay
  unchanged. Java scripting uses Ghidra's OSGi bundle host, whose `OSGiParallelLock` fails
  on CheerpJ `FileChannel.lock()`; the port links a no-op drop-in class for it. Whether
  Java script execution fully works in the browser is recorded in
  `docs/testing-results.md` and `docs/feature-compatibility.md`. Python scripts need a
  Python interpreter (not available in this port; Ghidra's Python scripting uses
  PyGhidra/Jython, and PyGhidra is excluded).

## 4. CheerpJ runtime terms (important)

This port runs Ghidra on **CheerpJ 5.0** by Leaning Technologies, loaded from
`https://cjrtnc.leaningtech.com/5.0/loader.js`. No CheerpJ file is included in this
repository.

- The runtime prints this banner and requires it to remain visible:
  `CHEERPJ COMMUNITY EDITION - FOR PERSONAL AND NON-BUSINESS USE ONLY. Any other use requires a license: https://cheerpj.com/docs/licensing`
- CheerpJ Community Edition is free for personal, educational, hobby and evaluation use.
  Commercial or business use requires a commercial license from Leaning Technologies.
- Self-hosting the CheerpJ runtime (instead of loading it from the Leaning Technologies CDN)
  requires a license.
- Java 25 support is marked preview by CheerpJ. Check `https://cheerpj.com/docs/licensing`
  and `https://cheerpj.com/pricing` for current terms before any commercial deployment.
- Ghidra itself remains Apache-2.0; CheerpJ's license does not change Ghidra's license.

## 5. Reviewed projects and tools

| Tool / project | License | How it was used |
|---|---|---|
| `NationalSecurityAgency/ghidra` | Apache-2.0 | Source of truth; unmodified 12.2 release is run in the browser |
| `roman01la/ghism` | **None (all rights reserved)** | Checked out and studied: Ghidra C++ decompiler compiled with Emscripten, x86/ARM/AArch64/MIPS, optional Modal cloud worker. No code, specs or assets copied because there is no license grant. |
| `ant4g0nist/pyre` | MIT; vendored decompiler Apache-2.0 | Studied as fallback (decompiler WASM + React/Monaco UI). Not integrated; no code copied. |
| CheerpJ 5 | Commercial / Community Edition | Browser JVM used to run the real Ghidra Swing application |
| TeaVM, J2CL, GWT, JWebAssembly, GraalVM, LibGDX, LWJGL | Various open-source licenses | Evaluated and rejected: no complete Swing/AWT implementation that can run Ghidra unmodified |
| Emscripten / Binaryen / WABT | MIT / Apache-2.0 | Not required for the chosen runtime route; noted as the toolchain for the fallback decompiler WASM path |
| Unity/Unreal/game asset tools (AssetRipper, Cpp2IL, UModel, QuickBMS, FFmpeg, Blender, etc.) | Various | Not applicable: Ghidra is a Java/Swing application, not a game engine project; it has no 3D models, audio or video assets. |

## 6. Attribution text for deployments

Keep the following visible or in accompanying documentation when you publish this port:

```
Ghidra 12.2 - Copyright (c) 2026 National Security Agency and contributors.
Licensed under the Apache License, Version 2.0. This distribution includes third-party
components under their own licenses (see licenses/ and each module's LICENSE.txt).

Browser execution by CheerpJ 5 (Leaning Technologies). CheerpJ Community Edition is for
personal and non-business use only; other use requires a license.
```

## 7. Assets that cannot be redistributed under Apache-2.0 alone

- Icons and other files under LGPL-2.1 / LGPL-3.0 / CC-BY 2.5 / other third-party terms:
  redistribute only with their license texts (`web/licenses/`) and notices (module
  `LICENSE.txt`), and comply with any attribution/notice conditions.
- CheerpJ runtime files: not included here; governed by Leaning Technologies' terms.
- Any Ghidra Server / BSim / PyGhidra components: not included.
