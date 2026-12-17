# Port source

This folder holds the browser-port source that sits on top of the pinned upstream Mindustry and Arc revisions.

## Contents

- `patches/mindustry.diff` — changes to Mindustry v160.7 for the browser build (launcher, UI hooks, block lookup, settings).
- `patches/arc.diff` — changes to Arc (music streaming, mesh/sprite batch paths, OS detection).
- `patches/backend.diff` — adds the browser backend (`port/web`), native bridge (`port/natives`), host protocol (`port/host`) and build tools (`port/tools`) to the Mindustry tree.
- `port/` — the browser backend source as used for the shipped build:
  - `port/web/` — TeaVM Java backend: WebGL 2 graphics, input, files, storage, audio, offline network provider, shims and TeaVM classlib substitutions. `build.gradle` and `gradle.properties` are the low-memory settings used for the shipped engine.
  - `port/natives/` — `jni2wasm.py` bridge generator, JNI shims, FreeType/SoLoud WebAudio C++ and `build-natives.sh`.
  - `port/host/` — `mindustry-host.js` (page protocol: input, files, music, downloads) and `pack.py` (data pack writer).
  - `port/tools/GenBuildTypes.java` — generates the block-to-building factory lookup.
- `wasmga-build.sh` — the original wasmga build script, kept for reference.

## How to build

The top-level `scripts/build.sh` fetches the pinned upstream commits, applies `patches/*.diff`, copies `port/` into the Mindustry tree (via `backend.diff`), builds the native modules and jars, runs `tools:pack`, compiles with TeaVM and packs the assets. See `docs/BUILD.md` for exact commands, revisions, checksums and memory notes.

## Upstream base

- Mindustry `17012d61d9e4c3cbd9820d87e81c24495486ac53` (v160.7)
- Arc `7445105cd2683daf5b9ac7033ebb07265d3e814d`
- wasmga-me/mindustry-wasm `4e4497e5ebbd50ee2b9b7a5a1a874836335c0c3c` (branch `wasmgame`)

All code here is GPL-3.0, matching Mindustry and the wasmga fork.
