# Build notes

This page records exactly how the shipped browser build was produced, the pinned revisions, the checksums of every runtime file, and how to rebuild it.

## 1. Pinned sources

| Component | Repository | Commit / version |
| --- | --- | --- |
| Mindustry | https://github.com/Anuken/Mindustry | `17012d61d9e4c3cbd9820d87e81c24495486ac53` (v160.7) |
| Arc | https://github.com/Anuken/Arc | `7445105cd2683daf5b9ac7033ebb07265d3e814d` |
| Rhino | https://github.com/Anuken/rhino | `32395f942976a6d1d21ec9877664554cd5762306` |
| SoLoud | https://github.com/Anuken/soloud | `eb83070e62e9edd3acc46cebbe345803c842620b` |
| FreeType | https://github.com/freetype/freetype | `0a0221a1347e2f1e07c395263540026e9a0aa7c7` |
| wasmga-me/mindustry-wasm | https://github.com/wasmga-me/mindustry-wasm | `4e4497e5ebbd50ee2b9b7a5a1a874836335c0c3c` (branch `wasmgame`) |
| TeaVM | Maven Central | 0.16.0 |
| Emscripten SDK | https://github.com/emscripten-core/emsdk | 4.0.7 |
| JDK | Eclipse Temurin | 17 |
| Gradle | wrapper in Mindustry | 9.3.1 |

The browser backend, native bridge, host protocol and patches are from the wasmga fork. `source/patches/` contains the three patches (`mindustry.diff`, `arc.diff`, `backend.diff`) and `source/port/` contains the backend source as used for this build.

## 2. Shipped runtime files

All files are in `site/assets/`. Check them with `./scripts/verify-runtime.sh`.

| File | Bytes | SHA-256 | Origin |
| --- | ---: | --- | --- |
| `engine/mindustry.js` | 12,870,228 | `8109d0772827368c83fe8b933fd180499d62f9f881e6a69b2834e8b44a040b90` | **Built locally** from the patched Mindustry + Arc sources, TeaVM 0.16.0, `BALANCED` |
| `engine/arc-natives.js` | 82,119 | `d00f2075d28b4ec06381605d552a7acce6c18f444aa950a942aa606c61712a73` | wasmga prebuilt (Emscripten 4.0.7) |
| `engine/arc-natives.wasm` | 639,382 | `8a7e55c70cf20297e1e2fe3ac0a4e32a82957f9a655d7237af9997c871aa7646` | wasmga prebuilt (Emscripten 4.0.7) |
| `engine/mindustry-host.js` | 12,008 | `5b06844c396e1488a3eb341d118b76c3bb7e08d8a6e22d75a7416a99f3c7e4b9` | wasmga source (unchanged) |
| `paks/mindustry-core.pak` | 41,995,534 | `c1957ec5f25dbd4cc38d018b83c3ed3875476a9df487b978e3c94152503a12f5` | **Built locally** with `scripts/pack-assets.py` from original assets |
| `paks/mindustry-music.pak` | 28,494,181 | `aa4b839e1b64c43ee7283e8b6745922af5a507c6b1ac5fe4663be5e0334d17d4` | **Built locally**; byte-identical to the wasmga prebuilt music pack |

The local core pack differs from the wasmga prebuilt pack only in the atlas page order (`sprites3`/`sprites4`) and `version.properties`; the file list is the same (698 entries). The local engine is 3,304 bytes larger than the wasmga prebuilt engine (12,866,924 bytes, SHA-256 `4fac7369…`), consistent with the local `version.properties` and build metadata.

## 3. How the shipped build was made

The build ran in a 4 GB RAM VM (2 CPUs, no swap) using the wasmga checkout with the patches already applied. The stages were:

1. **Jars** — `core:jar` with local Arc and Rhino:
   ```bash
   cd work/mindustry-wasm
   ./gradlew core:jar -Pbuildversion=160.7 -PlocalRhino --no-daemon \
     -Dorg.gradle.jvmargs='-Xms256m -Xmx2000m -XX:MaxMetaspaceSize=700m -XX:+UseSerialGC ...add-opens...'
   ```
   This also builds `Arc/arc-core`, the Arc extensions (`freetype`, `flabel`, `g3d`, `fx`, `arcnet`) and `rhino`.
2. **Sprite atlas** — `./gradlew tools:pack -Pbuildversion=160.7 -PlocalRhino --no-daemon` (1m04s). This regenerates `core/assets/sprites/sprites.aatls`, `sprites.png`, `sprites2-4.png` and `block_colors.png` from `core/assets-raw/sprites`.
3. **Native modules** — Emscripten 4.0.7 builds FreeType + SoLoud + Arc JNI shims into `arc-natives.js` / `arc-natives.wasm`. The shipped files are the verified wasmga prebuilt output; the same `port/natives/build-natives.sh` script is included in `source/port/natives/`.
4. **TeaVM engine** — `generateJavaScript` with `BALANCED` optimization, `processMemory = 3100`, Gradle heap 2200 MB, metaspace 300 MB, code cache 48 MB, Serial GC (1m10s):
   ```bash
   cd work/mindustry-wasm/port/web
   SRC=/path/to/work/buildsrc ./gradlew generateJavaScript --no-daemon --console=plain
   ```
   `work/buildsrc` contains symlinks `Mindustry -> ../mindustry-wasm`, `Arc -> ../Arc`, `rhino -> ../rhino`.
5. **Data packs** — `scripts/pack-assets.py` packs `core/assets` plus `vfxshaders/` extracted from `Arc/extensions/fx/build/libs/fx-1.0.jar`:
   ```bash
   python3 scripts/pack-assets.py out core/assets out/fx
   ```
6. **Install** — copy `mindustry.js`, `arc-natives.js`, `arc-natives.wasm`, `mindustry-host.js`, `mindustry-core.pak`, `mindustry-music.pak` into `site/assets/`.

## 4. Scripts

### `scripts/build.sh` — full pipeline from pinned upstream sources

Fetches the five pinned repositories into `.build/`, applies the three patches, generates the JNI bridge, builds the native modules with Emscripten, builds the jars, runs `tools:pack`, generates `WebBuildTypes.java`, compiles with TeaVM, packs the assets and copies everything into `site/assets/`.

```bash
EMSDK=/path/to/emsdk ./scripts/build.sh
```

Low-memory invocation (the settings used for this port):

```bash
EMSDK=/path/to/emsdk TEAVM_OPT=BALANCED TEAVM_MEM=3100 \
GRADLE_JVMARGS='-Xmx2200m -XX:MaxMetaspaceSize=300m -XX:ReservedCodeCacheSize=48m -XX:+UseSerialGC' \
ROOT_JVMARGS='-Xms256m -Xmx2000m -XX:MaxMetaspaceSize=700m -XX:ReservedCodeCacheSize=48m -XX:+UseSerialGC' \
./scripts/build.sh
```

`GRADLE_JVMARGS` sets the heap for the TeaVM `port/web` build. `ROOT_JVMARGS` sets the heap for the two root Gradle calls (`core:jar` and `tools:pack`); the `--add-opens` flags Mindustry's kapt build needs are appended automatically.

> **Verification note:** the individual stages above were run in the wasmga checkout in this VM. The from-scratch `scripts/build.sh` wrapper (fresh fetch + patch + native build + jars + TeaVM + packs) was not run end-to-end here because the VM has only 4 GB RAM and no swap. The wrapper is assembled from the wasmga build script and the commands that were run; expect to adjust `GRADLE_JVMARGS` or use a machine with 8 GB+ for the full pipeline.

### `scripts/build-engine-local.sh` — low-memory engine rebuild

Rebuilds only `mindustry.js` from an already prepared work tree (`.build/Mindustry` with jars and `port/web`), using the exact low-memory TeaVM settings above. This is the path that produced the shipped engine.

```bash
WORK=/path/to/work ./scripts/build-engine-local.sh
```

### `scripts/fetch-runtime.sh` — prebuilt fallback

Downloads the verified wasmga prebuilt runtime (engine, natives, host, both packs) into `site/assets/` and checks each SHA-256. Use it if you do not want to compile. **It replaces the locally built engine and core pack with the prebuilt versions**; `scripts/verify-runtime.sh` will then report a mismatch until its checksums are updated (or use `git checkout site/assets` to restore the local build).

### `scripts/verify-runtime.sh`

Checks the shipped runtime files, page files and documentation copies in `site/` against the checksums in section 2.

### `scripts/pack-assets.py`

Packs original assets into the two `.pak` files. Usage:

```bash
python3 scripts/pack-assets.py <out-dir> <core/assets> <dir-with-vfxshaders>
```

## 5. Memory notes

- TeaVM `BALANCED` with `processMemory = 3100` and Gradle `-Xmx2200m -XX:MaxMetaspaceSize=300m -XX:ReservedCodeCacheSize=48m -XX:+UseSerialGC` succeeded in 1m10s in the 4 GB VM. A `NONE` build also succeeded (15,920,298 bytes, 1m53s) and is a slower fallback.
- `core:jar` needs about 2 GB heap plus metaspace; `tools:pack` about 2 GB.
- The full `scripts/build.sh` defaults (`TEAVM_MEM=6000`, `GRADLE_MEM=6g`) are for machines with 8 GB+ RAM.
- Emscripten native build is small and fast; the shipped `arc-natives.*` are the wasmga prebuilt files.

## 6. After changing runtime files

1. Bump `CACHE_NAME` in **both** `site/sw.js` and `site/app.js` (currently `mindustry-web-v160.7-4`).
2. Update `CORE_BYTES` in `site/app.js` if `mindustry-core.pak` changed (currently `41995534`).
3. Update the checksums in `scripts/verify-runtime.sh` and the tables in this file, `NOTICE.md` and `ASSET-LICENSES.md`.
4. Run `./scripts/verify-runtime.sh` and `node --check site/app.js site/sw.js`.
5. Re-run the browser smoke test (`node tests/smoke.mjs`).
