# Asset licensing and inventory report

## 1. License findings

### 1.1 Main repository license

- **Mindustry** (`Anuken/Mindustry`) is licensed under **GNU GPL v3.0**. The repository has one top-level `LICENSE` file (GPL-3.0) and no separate asset license file.
- The upstream README does not carve out assets from the GPL. The F-Droid metadata lists the whole application as GPL-3.0-or-later, and Libregamewiki records both the code license and media license as GPLv3.
- In upstream issue **Anuken/Mindustry#137, “About assets' license”**, the author Anuken wrote (2019):
  > “The assets are going to be staying as GPL … all the assets are now made by me (with the exception of the fonts, which I obtained from Google Fonts and whose authors I have lost at this point).”
- **Conclusion:** the original game assets may be reused and redistributed under GPL-3.0 with the port, provided the GPL notice, license text and corresponding source are supplied. This port does that: `LICENSE`, `NOTICE.md`, this report and the full source are included.

### 1.2 Third-party assets and components

| Item | Where | License / status | Action taken |
| --- | --- | --- | --- |
| Sprites, textures, cubemaps, shaders, cursors, UI images | `core/assets/sprites`, `cubemaps`, `shaders`, `bloomshaders`, `cursors`, `icons`; raw sources in `core/assets-raw` | GPL-3.0 (made by Anuken per #137) | Reused unchanged in the core data pack. |
| Music (16 tracks) | `core/assets/music/*.ogg` | GPL-3.0 (made by Anuken per #137) | Reused unchanged in the music data pack. |
| Sound effects (205 files) | `core/assets/sounds/**/*.ogg` | GPL-3.0 | Reused unchanged in the core data pack. |
| Maps (114 `.msav`) and map headers (210 `.msch`) | `core/assets/maps`, `core/assets/baseparts` | GPL-3.0 | Reused unchanged in the core data pack. |
| Localization bundles (36 `.properties` files) | `core/assets/bundles` | GPL-3.0; contributed translations are part of the upstream repository | Reused unchanged in the core data pack. |
| Fonts (`font.woff`, `font_jp.woff`, `monospace.woff`, `icon.ttf`, `logic.ttf`, `tech.ttf`) | `core/assets/fonts` | Bundled by upstream Mindustry; Anuken states they came from Google Fonts and their authors were lost. They are redistributed as part of the GPL-3.0 upstream repository. | Reused unchanged; no separate font license file exists upstream. |
| Arc visual-effects shaders (`vfxshaders/*`) | `Arc/extensions/fx` jar | GPL-3.0 | Added to the core data pack, matching the upstream build script. |
| Mindustry logo and icon | `core/assets-raw/sprites/ui/logo.png`, `core/assets/icons/icon.png` | GPL-3.0 | Used on the page host and as the app icon. |
| Rhino, SoLoud, FreeType, TeaVM, Emscripten, lz4-java | Build/runtime dependencies | MPL-2.0, zlib, FTL/GPLv2, Apache-2.0, MIT/NCSA, Apache-2.0 | See `NOTICE.md`. |

No asset was replaced with a newly generated approximation. The host page uses the original logo and icon; the game uses the original data pack.

### 1.3 Attribution requirements

- GPL-3.0 requires notices and license text to be preserved. `LICENSE` is the upstream file, unchanged.
- The upstream `core/assets/contributors` file lists community contributors and is included in the core data pack.
- The about page (`site/about.html`) credits Anuken, Mindustry contributors, Arc, the wasmga port, TeaVM, Emscripten, FreeType, SoLoud, Rhino and lz4-java.
- No commercial-use restriction applies beyond GPL-3.0. Any redistribution of the port must remain GPL-3.0 and include corresponding source.

## 2. Asset inventory

Inventory of `core/assets` in the pinned Mindustry v160.7 checkout (665 files, 62,243,953 bytes before packing). The packed core pack has 698 entries because it also includes Arc's 33 `vfxshaders` files and excludes `scripts/` and `sprites/fallback/`:

| Directory | Files | Size | Type | Used by | Web target |
| --- | ---: | ---: | --- | --- | --- |
| `music/` | 16 | 27.17 MB | OGG Vorbis music | `Music` / `WebMusic` | `mindustry-music.pak` (lazy, streamed) |
| `maps/` | 114 | 7.70 MB | `.msav` save/map data | Campaign, map loader | `mindustry-core.pak` |
| `bundles/` | 36 | 7.68 MB | `.properties` localization | UI strings | `mindustry-core.pak` |
| `sounds/` | 205 | 6.77 MB | OGG Vorbis sound effects | `Sounds` / SoLoud | `mindustry-core.pak` |
| `fonts/` | 6 | 6.70 MB | WOFF / TTF fonts | FreeType / UI | `mindustry-core.pak` |
| `sprites/` | 13 | 1.63 MB | Packed atlas + PNGs | Sprite batch | `mindustry-core.pak` |
| `cubemaps/` | 6 | 1.03 MB | PNG cubemap faces | Planet skybox | `mindustry-core.pak` |
| `icons/` | 3 | 0.54 MB | PNG / ICNS icons | UI, app icon | `mindustry-core.pak` |
| `baseparts/` | 210 | 0.10 MB | `.msch` map headers | Map generation | `mindustry-core.pak` |
| `shaders/` | 33 | 0.02 MB | GLSL `.vert` / `.frag` | Rendering | `mindustry-core.pak` |
| `bloomshaders/` | 8 | <0.01 MB | GLSL | Bloom | `mindustry-core.pak` |
| `cursors/` | 7 | <0.01 MB | PNG cursors | Input | `mindustry-core.pak` |
| `planets/` | 1 | <0.01 MB | JSON | Planet definitions | `mindustry-core.pak` |
| `scripts/` | 2 | 0.01 MB | JS | Logic scripts | Excluded by `pack.py` (not needed at runtime) |
| root files | 5 | 0.01 MB | version, contributors, locales, basepartnames | Game metadata | `mindustry-core.pak` |

By extension: 221 `.ogg`, 210 `.msch`, 114 `.msav`, 38 `.properties`, 29 `.frag`, 27 `.png`, 12 `.vert`, 3 `.woff`, 3 `.ttf`, 2 `.js`, 1 `.json`, 1 `.icns`, 1 `.dat`, plus 3 extensionless files.

Raw sources in `core/assets-raw` (2,315 files, about 10 MB) are kept in the source tree for rebuilding sprites and icons. They are not shipped to the browser.

## 3. Conversion pipeline

No lossy conversion was needed. The browser build uses the original files directly:

1. **Sprites** — upstream's `tools:pack` step produces the packed atlas (`sprites.aatls` + atlas PNGs) from `core/assets-raw/sprites`. The atlas was regenerated locally with `./gradlew tools:pack -Pbuildversion=160.7 -PlocalRhino`.
2. **Core pack** — `scripts/pack-assets.py` (a copy of `port/host/pack.py`) walks `core/assets` and Arc's `vfxshaders/` directory, skips `sprites/fallback/` (WebGL 2 guarantees 4096 px textures) and `scripts/`, and writes `mindustry-core.pak`: a 4-byte little-endian header length, a JSON header of `[path, size, lazy]`, then file bytes back to back. Music entries are listed with `lazy=1` and zero bytes.
3. **Music pack** — the same script writes `mindustry-music.pak` with the music files in a chosen order (menu, land, launch, game1–3 first), so the first tracks arrive early while the rest stream in.
4. **Engine** — TeaVM compiles the Java classes to `mindustry.js`; Emscripten compiles FreeType and SoLoud plus Arc's JNI bodies to `arc-natives.js` / `arc-natives.wasm`; `jni2wasm.py` generates the Java/JS bridge.
5. **Host** — `mindustry-host.js` reads the packs into memory, passes files to the Java file system, records input events, and handles downloads, file picking and music streaming.

The packs shipped in `site/assets/paks/` were built locally from the original assets and have these checksums:

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `mindustry-core.pak` | 41,995,534 | `c1957ec5f25dbd4cc38d018b83c3ed3875476a9df487b978e3c94152503a12f5` |
| `mindustry-music.pak` | 28,494,181 | `aa4b839e1b64c43ee7283e8b6745922af5a507c6b1ac5fe4663be5e0334d17d4` |

The local music pack is byte-identical to the wasmga prebuilt music pack. The local core pack differs from the wasmga prebuilt core pack (`42,002,823` bytes, `c043334653075fe20d335c7929071e47d6e7aba3f6075fe05362bdd48fa58fa0`) only in the atlas page order (`sprites3`/`sprites4`) and `version.properties`; the file list is the same (698 entries). The wasmga prebuilt packs are used only by `scripts/fetch-runtime.sh` as a fallback.

## 4. Assets that cannot legally be redistributed

None were found in the upstream repository. The only uncertainty is the provenance of the six font files: upstream says they came from Google Fonts but does not record their authors or licenses. They remain under the repository's GPL-3.0 terms as part of the original game distribution. If a stricter jurisdiction requires per-font licenses, replace those files with fonts that have explicit OFL/Apache licenses and rebuild the packs.
