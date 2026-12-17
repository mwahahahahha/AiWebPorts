# Asset inventory

All assets used by the web port are listed below. There are no 3D models, audio, video, shaders, animations or level data in angr; the only visual assets come from the angr and angr-management projects and the bundled open-source fonts.

## 1. Images and icons (copied unchanged from angr-management)

| Original filename | Format | Repo location | Size | Type / component | Source | License | Conversion | Target |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `angr.png` | PNG | `web/assets/angr.png` | 79,574 B | Logo — empty states, brand | angr-management resources | BSD-2-Clause | None (native browser format) | used directly |
| `angr-splash.png` | PNG | `web/assets/angr-splash.png` | 143,434 B | Splash artwork — boot screen background | angr-management resources | BSD-2-Clause | None | used directly (CSS background) |
| `angr_512x512.png` | PNG | `web/assets/angr_512x512.png` | 82,203 B | App icon | angr-management resources | BSD-2-Clause | None | boot/favicon fallback |
| `angr_256x256.png` | PNG | `web/assets/angr_256x256.png` | 34,110 B | App icon | angr-management resources | BSD-2-Clause | None | favicon |
| `angr_64x64.png` | PNG | `web/assets/angr_64x64.png` | 5,598 B | App icon | angr-management resources | BSD-2-Clause | None | header/empty states |
| `angr_48x48.png` | PNG | `web/assets/angr_48x48.png` | 3,742 B | App icon | angr-management resources | BSD-2-Clause | None | available icon size |
| `angr_32x32.png` | PNG | `web/assets/angr_32x32.png` | 2,148 B | App icon | angr-management resources | BSD-2-Clause | None | available icon size |
| `angr_16x16.png` | PNG | `web/assets/angr_16x16.png` | 890 B | App icon | angr-management resources | BSD-2-Clause | None | available icon size |
| `angr.ico` | ICO (multi-size PNG-in-ICO) | `web/assets/angr.ico` | 165,662 B | Windows icon | angr-management resources | BSD-2-Clause | None | available icon asset |
| `run-icon.svg` | SVG | `web/assets/run-icon.svg` | 950 B | Toolbar icon | angr-management resources | BSD-2-Clause | None (native browser format) | available icon asset |

## 2. Fonts

| Original filename | Format | Repo location | Size | Type / component | Source | License | Conversion | Target |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `SourceCodePro-Regular.ttf` | TrueType | `web/assets/fonts/SourceCodePro-Regular.ttf` | 120,456 B | UI monospace font | angr-management / Adobe Source Code Pro | SIL OFL 1.1 | None (`@font-face` loads TTF directly) | used directly |
| `SourceCodePro-Medium.ttf` | TrueType | `web/assets/fonts/SourceCodePro-Medium.ttf` | 120,240 B | UI monospace font (medium) | angr-management / Adobe Source Code Pro | SIL OFL 1.1 | None | used directly |
| `SourceCodePro-Bold.ttf` | TrueType | `web/assets/fonts/SourceCodePro-Bold.ttf` | 120,316 B | UI monospace font (bold) | angr-management / Adobe Source Code Pro | SIL OFL 1.1 | None | used directly |
| `SourceCodePro-Italic.ttf` | TrueType | `web/assets/fonts/SourceCodePro-Italic.ttf` | 102,004 B | UI monospace font (italic, comments) | angr-management / Adobe Source Code Pro | SIL OFL 1.1 | None | used directly |

## 3. License texts

| Filename | Repo location | Purpose |
| --- | --- | --- |
| `LICENSE-angr.txt` | `web/assets/licenses/LICENSE-angr.txt` | BSD 2-Clause license of angr |
| `LICENSE-angr-management.txt` | `web/assets/licenses/LICENSE-angr-management.txt` | BSD 2-Clause license of angr-management (images/icons/fonts bundle origin) |
| `LICENSE-SourceCodePro.txt` | `web/assets/licenses/LICENSE-SourceCodePro.txt` | SIL Open Font License 1.1 for Source Code Pro |

## 4. Generated / test assets

| Filename | Format | Repo location | Size | Type | Source | License | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `crackme` | ELF64 PIE x86-64 executable | `web/samples/crackme` | 17,600 B (file), 17.2 KiB | Bundled sample binary | Compiled in this workspace with `gcc -O0 -g -fno-stack-protector` from `testdata/crackme.c` | Test fixture written for this port | SHA-256 `5bf473ff8d8cc7231367093e52377d4d8bb30b92bb9a2e40f1304f03d12e9188`. Contains a djb2-xor checksum routine (`verify`) and prints `OK` / `Nope`. |
| `crackme.c` | C source | `testdata/crackme.c` | 337 B | Sample source | Written for this port | Test fixture | 30 lines, standard C library only. |
| `docs/screenshots/*.png` | PNG | `docs/screenshots/` | 13 files, 4,025,340 B (~3.8 MiB) | Browser test screenshots | Captured from the web port in Chromium | Same license as the port | Used in README/docs and copied to the deployed site under `/docs/screenshots/`. |

## 5. Python wheels and WebAssembly side modules

| Artifact | Location | Size | Notes |
| --- | --- | --- | --- |
| 37 pinned wheels | `web/wheels/*.whl` + `packages.json` | 24,715,653 B total | angr 9.2.99 family, capstone 5.0.0.post1 (repacked), pyvex 9.2.99 (repacked, GPL-2.0), z3-solver 5.3.3.0 wasm wheel, dependencies (nampa is LGPL), psutil shim. See `docs/asset-license-report.md`. |
| `libpyvex.so` (wasm side module) | embedded in `web/wheels/pyvex-9.2.99-py3-none-any.whl`; intermediate `build/wasm/libpyvex.so` | 3,278,137 B | Built from pyvex 9.2.99 sources |
| `libcapstone.so` (wasm side module) | embedded in `web/wheels/capstone-5.0.0.post1-py3-none-any.whl`; intermediate `build/wasm/libcapstone.so` | 5,279,608 B | Built from Capstone 5.0.0.post1 sources |

## 6. Not present (checked and intentionally not included)

- No audio, music, video, 3D models, textures, animations, particle effects or level data exist in angr, so none were extracted or converted.
- The angr-management Qt resource set (`.qrc`, Qt theme files, additional toolbar icons) is not shipped beyond the images/icons listed above, because the Qt UI is not ported.
- No assets from other AiWebPorts projects (Ghidra, Rizin, etc.) are used.
