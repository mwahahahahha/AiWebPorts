# binwalk 3.1.1 — patched Rust source (Wasm port)

This directory is the complete Rust source of the web port. It is based on
[ReFirmLabs/binwalk](https://github.com/ReFirmLabs/binwalk) at commit
`26713972e3f9f52dc37d4a421c4554b0bd9e82ef` (Cargo version `3.1.1`, MIT license).

## What changed relative to upstream

A unified patch against the pristine upstream tree is in
`patches/binwalk-wasm-3.1.1.patch` (74 files: `Cargo.toml`, `Cargo.lock`,
`src/main.rs`, `src/binwalk.rs`, `src/entropy.rs`, `src/extractors/common.rs`,
`src/signatures/mod.rs` and 66 structure parsers under `src/structures/`). It
applies cleanly with `patch -p1` from an upstream checkout.

Summary of the porting changes:

- **Wasm single-threaded execution** (`src/main.rs`): under
  `#[cfg(target_family = "wasm")]` a small `ThreadPool` shim runs jobs on the
  calling thread instead of spawning OS threads.
- **32-bit portability** (`src/structures/common.rs`, structure parsers):
  `parse()` returns `HashMap<String, u64>` and roughly 75 parser/signature files
  use explicit integer casts so `usize` is 32-bit on `wasm32-wasip1`.
- **Filesystem portability** (`src/binwalk.rs`, `src/extractors/common.rs`):
  `make_executable` is a no-op that returns `true` on Wasm; symlinks are
  emulated by copying their target on platforms without symlink support. The
  Android sparse extractor caps its allocation at 16 MiB on 32-bit targets.
- **Entropy renderer** (`src/entropy.rs`): the upstream plotly/kaleido PNG path
  is replaced by a self-contained renderer that computes the same Shannon
  entropy blocks, writes the same JSON structure and draws a 1024×512 RGB PNG
  with a built-in 5×7 bitmap font (axes, labels, vertical title). It uses
  `miniz_oxide` + `crc32-v2` only, so it works natively and in Wasm without a
  headless browser.
- **Dependencies** (`Cargo.toml`, `Cargo.lock`): `plotly` is removed; `delink`
  is vendored at `vendor/delink` (MIT, same author) with `sha256`
  `default-features = false` to avoid a Tokio dependency in Wasm.
- **External extractors** (7zz, sasquatch, unyaffs, etc.) are still compiled in
  but cannot be spawned in the browser. Signatures are detected normally;
  extraction records a failure and the UI marks those signatures with a
  `Needs <tool>` badge.

## Build

```bash
# Native (used for parity tests)
cargo build --release --locked

# Wasm (wasi-sdk 35 + Rust wasm32-wasip1 target)
WASI_SDK_PATH=/path/to/wasi-sdk-35.0-x86_64-linux ../scripts/build-wasm.sh
```

The build scripts are in `../scripts/`, documentation in `../docs/`.
