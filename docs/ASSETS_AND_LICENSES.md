# Assets, Attribution and Licenses

## 1. Upstream project license

**JADX — Dex to Java decompiler** (https://github.com/skylot/jadx) is Copyright 2015 Skylot and contributors and is licensed under the **Apache License, Version 2.0**. Copies of the upstream `LICENSE` and `NOTICE` are included at the root of this branch. The upstream NOTICE also records licenses for portions taken from the Android Open Source Project (Apache-2.0) and for bundled libraries (JCommander, SLF4J, Logback, ASM, JFontChooser, and icon sets including Eclipse JDT UI icons under EPL-1.0 and famfamfam Silk icons under CC BY 2.5).

The port-specific source in this branch (web shell, `WebBridge`, scripts, workflow, documentation) is released under the same **Apache-2.0** license.

## 2. Original JADX assets reused

| Asset | Original location | Format | Port location | Changes | License / notes |
| --- | --- | --- | --- | --- | --- |
| JADX logo | `jadx-gui/src/main/resources/logos/jadx-logo.png` | PNG 252×252 RGBA | `web/assets/jadx-logo.png`; boot overlay | None (byte-for-byte copy staged into `web/` by the build workflow) | Part of the JADX project; no separate logo license file was found in the repository. Credited to JADX/Skylot; if redistributing separately, treat as JADX project branding. |
| JADX logo (small) | `jadx-gui/src/main/resources/logos/jadx-logo-48px.png` | PNG 48×48 RGBA | `web/assets/jadx-logo-48.png`; header/favicon | None (byte-for-byte copy staged into `web/` by the build workflow) | Same as above. |
| Main-site app icon | downscaled copy of `jadx-logo.png` | WebP 80×80 (3,656 bytes) | `assets/icons/app-jadx.webp` in the AiWebPorts `main` branch | Resized from the 252×252 original for the Start-menu tile; colours and transparency preserved. Converted with Chromium canvas/WebP encoding. | Same as above. |
| Sample APK | `jadx-cli/src/test/resources/samples/small.apk` | APK (9,886 bytes) | `web/sample/small.apk` | None (staged into `web/` by the build workflow) | Upstream JADX test fixture, covered by JADX's Apache-2.0 repository license. |
| JADX UI icons and resources | Inside upstream source/dependencies, packed into `jadx-gui-all.jar` | SVG, PNG, properties, XML, `.ser`, etc. | Unchanged inside `web/jadx-gui-all.jar` | None | JADX APACHE-2.0 and upstream dependency licenses (see NOTICE). |

No original JADX texture, icon, font or UI asset was replaced with a generated approximation. The web toolbar's small inline icons (upload arrow, drop arrow) are simple SVG glyphs added only for the browser wrapper; they do not replace any JADX interface asset.

## 3. Full asset inventory by category

JADX is a developer tool, not a game. The repository contains no 3D models, meshes, materials, shaders, animations, skeletons, audio, music, video, particle effects, terrain or level data.

| Category | Found? | Details |
| --- | --- | --- |
| 2D images / UI images | Yes | JADX logos (PNG), ~127 SVG icons in upstream sources and dependencies, application icons, APK signature/UI icons. All stay inside the JAR or are copied above. |
| Fonts | Yes | Inter (OTF, `flatlaf-fonts-inter` 4.1) and JetBrains Mono (TTF, `flatlaf-fonts-jetbrains-mono` 2.304) bundled by FlatLaf; Inter license text (`com/formdev/flatlaf/fonts/inter/LICENSE.txt`, SIL OFL 1.1) remains inside the JAR. JetBrains Mono is also SIL OFL 1.1 via its upstream package. |
| Localization | Yes | Upstream i18n message bundles inside the JAR, unchanged. |
| Configuration / data | Yes | Android API database (`resources/api_database.ser`, hash lookup), `.jcst` cache data, resource mappings, Gradle configs. Packed unchanged in the JAR. |
| Test fixtures | Yes | Upstream `.apk`, `.dex`, `.aar`, `.raung` samples; only `small.apk` is shipped as the demo. |
| Audio / video | No | None. |
| 3D / engine assets | No | None. |

### Conversion requirements

The JADX logos, SVG/PNG icons, fonts and data files are already browser-compatible and are rendered either by the browser shell or by Swing through CheerpJ. The only converted asset is the main-site app tile icon, which is an 80×80 WebP downscale of the original JADX logo generated with Chromium canvas.

## 4. Third-party runtime and libraries

### CheerpJ 5.0 (not redistributed)

- The page loads CheerpJ from `https://cjrtnc.leaningtech.com/5.0/loader.js`. CheerpJ runtime files are **not** stored in this repository; they are fetched by the browser from Leaning Technologies' CDN.
- CheerpJ is proprietary software by Leaning Technologies. Its Community Edition is free for personal and non-commercial use only. Commercial use requires a license from Leaning Technologies; a valid key can be passed as `licenseKey` in `cheerpjInit` in `web/app.js`.
- CheerpJ's edition notice was printed to the browser console during testing ("CHEERPJ COMMUNITY EDITION - FOR PERSONAL AND NON-BUSINESS USE ONLY"). No CheerpJ files were modified or redistributed.

### Libraries inside `jadx-gui-all.jar` (built from upstream JADX)

JADX's fat JAR includes JADX and many third-party components. License files and Maven metadata that upstream ships remain inside the JAR. Key components:

| Component | Version | License (as documented upstream / in bundled files) |
| --- | --- | --- |
| JADX | `63356dd` | Apache-2.0 |
| Android Open Source Project portions (dx, apksig) | apksig 9.5.3 | Apache-2.0 |
| ModernDocking | 1.4.9 | MIT (patched class recompiled from upstream source; upstream MIT license text applies) |
| FlatLaf + extras/themes | 3.8 | Apache-2.0 |
| Inter font | 4.1 | SIL Open Font License 1.1 (license file inside JAR) |
| JetBrains Mono | 2.304 | SIL Open Font License 1.1 |
| RSyntaxTextArea / AutoComplete | 4.0.2 / 4.0.0 | BSD-style license (`META-INF/LICENSE` inside the RSyntaxTextArea JAR, Copyright Robert Futrell) |
| Gson | 2.15.0 | Apache-2.0 |
| RxJava / rxjava3-swing | 3.1.12 / 3.1.1 | Apache-2.0 |
| Smali / baksmali | 3.0.10 | BSD-style (see upstream) |
| graphviz-java / viz.js webjar | 0.18.1 / 2.1.3 | See upstream graphviz-java and viz.js licenses (viz.js license file remains in JAR) |
| J2V8 native libraries | 4.6.0 | **Removed from the port JAR**; Java API classes remain. Native V8 binaries are not redistributed by this port. |
| JCommander, SLF4J, Logback, ASM, commons-lang3/text/io, JFontChooser, bined, fontchooser, image-viewer, imageio-webp, jdwp, JDI | various | See upstream NOTICE and `META-INF/maven/...` metadata inside the JAR |

The complete upstream NOTICE is included as `NOTICE`; the Apache-2.0 license text is in `LICENSE`. For any weak-copyleft dependency (for example Logback EPL-1.0/LGPL-2.1 or J2V8's Java API), the upstream artifacts and license notices remain the authoritative source; redistribution of the JAR should retain those notices (they remain embedded in `META-INF`).

### Browser shell dependencies

- No JavaScript libraries or frameworks are bundled into `web/`. `app.js` is plain ES2017+ and uses only browser APIs plus CheerpJ globals.
- The font stack uses locally installed system fonts (`Segoe UI`, system UI), not embedded web fonts.

## 5. Test-only third-party APKs (not redistributed)

Two third-party GPL-3.0 FOSS APKs were downloaded only as local test fixtures and are **not** included in this branch or the web app:

- `Simple-Flashlight 3.1.0` (SimpleMobileTools, GPL-3.0) — 2.39 MB test APK.
- `Privacy-Friendly-Notes 2.2.2` (SecUSo / KIT, GPL-3.0) — 8.10 MB test APK.
- `small.apk` and `resources-only.apk` / `hello.dex` from upstream JADX tests are Apache-2.0 repository fixtures; only `small.apk` is shipped.

Decompiled output generated from test APKs stays in local test folders and is not committed. The test scripts in `tests/` accept a user-provided APK path; no third-party APK binaries are distributed.

## 6. Attribution text shown in the app

The web shell footer displays:

> JADX (Apache-2.0) · CheerpJ 5.0 browser JVM by Leaning Technologies · Decompilation runs locally in this tab

The Source link points to `https://github.com/mwahahahahha/AiWebPorts/tree/Jadx`; JADX's own About dialog and upstream license notices remain accessible inside the running application.
