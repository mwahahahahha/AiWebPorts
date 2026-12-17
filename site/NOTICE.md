# Notices and third-party components

Mindustry Web is an unofficial browser port of **Mindustry v160.7**. It is distributed under the **GNU General Public License v3.0** (see `LICENSE`). It is not affiliated with or endorsed by Anuken or the Mindustry contributors.

## Upstream game and engine

| Component | Revision / version | License | Source |
| --- | --- | --- | --- |
| Mindustry | v160.7, commit `17012d61d9e4c3cbd9820d87e81c24495486ac53` | GPL-3.0 | https://github.com/Anuken/Mindustry |
| Arc (game framework) | commit `7445105cd2683daf5b9ac7033ebb07265d3e814d` | GPL-3.0 | https://github.com/Anuken/Arc |
| Rhino (JavaScript engine used by Mindustry logic) | commit `32395f942976a6d1d21ec9877664554cd5762306` | MPL-2.0 | https://github.com/Anuken/rhino |
| SoLoud (audio engine) | commit `eb83070e62e9edd3acc46cebbe345803c842620b` | zlib | https://github.com/Anuken/soloud |
| FreeType | commit `0a0221a1347e2f1e07c395263540026e9a0aa7c7` | FreeType License (FTL) / GPLv2 | https://github.com/freetype/freetype |

Mindustry and Arc are copyright Anuken and their contributors. The original Mindustry `LICENSE` file is included unchanged as `LICENSE`.

## Browser port base

| Component | Revision | License | Source |
| --- | --- | --- | --- |
| wasmga-me/mindustry-wasm | commit `4e4497e5ebbd50ee2b9b7a5a1a874836335c0c3c` (branch `wasmgame`) | GPL-3.0 | https://github.com/wasmga-me/mindustry-wasm |

The browser backend (`port/web`), native bridge generator (`port/natives`), host protocol (`port/host`) and build patches (`source/patches/`) come from this fork. Its changes are on top of Mindustry commit `17012d61d9e4c3cbd9820d87e81c24495486ac53`. The shipped `mindustry.js` engine and both data packs were built locally from the patched sources; `arc-natives.js`, `arc-natives.wasm` and `mindustry-host.js` are the verified prebuilt files from this fork.

## Build and runtime tools

| Tool | Version used | License | Source |
| --- | --- | --- | --- |
| TeaVM | 0.16.0 | Apache-2.0 | https://github.com/konsoletyper/teavm |
| Emscripten / emsdk | 4.0.7 | MIT / University of Illinois NCSA | https://emscripten.org |
| Gradle | 9.3.1 (wrapper) | Apache-2.0 | https://gradle.org |
| Eclipse Temurin JDK | 17 | GPLv2 with Classpath Exception | https://adoptium.net |
| lz4-java | 1.10.2 | Apache-2.0 | https://github.com/lz4/lz4-java |
| Kotlin Gradle plugin | 2.3.20 | Apache-2.0 | https://kotlinlang.org |
| Kotlin kapt | bundled with Kotlin plugin | Apache-2.0 | https://kotlinlang.org |

The runtime files in `site/assets/` were produced with TeaVM 0.16.0 and Emscripten 4.0.7. Their SHA-256 checksums are recorded in `docs/BUILD.md` and checked by `scripts/verify-runtime.sh`; `scripts/fetch-runtime.sh` checks the prebuilt fallback files.

## Assets

Mindustry's sprites, textures, maps, sounds, music, bundles, shaders, fonts and other game data are part of the Mindustry repository and are distributed under **GPL-3.0**. See `ASSET-LICENSES.md` for the inventory, the upstream licensing statement, and notes about fonts.

## Host page additions

The page host in `site/` (`index.html`, `about.html`, `styles.css`, `app.js`, `sw.js`, `manifest.webmanifest`) and the scripts in `scripts/` and `tests/` were written for this port. They are distributed under GPL-3.0 with the rest of the project. The Mindustry logo and icon in `site/assets/brand/` are original Mindustry assets.

## No warranty

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.
