# Runtime assets

This folder holds the files the browser needs at runtime:

- `engine/mindustry.js` — Mindustry + Arc compiled from Java with TeaVM 0.16.0 (`BALANCED`), built locally from the patched sources.
- `engine/arc-natives.js`, `engine/arc-natives.wasm` — FreeType and SoLoud compiled with Emscripten 4.0.7 plus Arc's JNI bridge.
- `engine/mindustry-host.js` — page protocol (input, files, music streaming, downloads).
- `paks/mindustry-core.pak` — original Mindustry v160.7 assets (sprites, maps, bundles, sounds, fonts, shaders) plus Arc's visual-effect shaders.
- `paks/mindustry-music.pak` — original music tracks, streamed after startup.
- `brand/logo.png`, `brand/icon.png` — original Mindustry logo and icon.
- `brand/hero.png` — real gameplay screenshot used on the landing page.

Run `scripts/verify-runtime.sh` from the repository root to check the runtime files; checksums and build notes are in `docs/BUILD.md`. To rebuild them from source, run `scripts/build.sh` from the repository root (or `scripts/build-engine-local.sh` for only the engine). To fetch the verified wasmga prebuilt fallback instead, run `scripts/fetch-runtime.sh`.
