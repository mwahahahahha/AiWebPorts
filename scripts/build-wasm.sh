#!/usr/bin/env bash
# Build the patched binwalk 3.1.1 Rust source to wasm32-wasip1 and install
# the gzip-compressed module at web/wasm/binwalk.wasm.gz.
#
# Requirements:
#   - Rust toolchain with the wasm32-wasip1 target (rustup target add wasm32-wasip1)
#   - WASI SDK 35 (clang/ar for wasm32-wasip1). Set WASI_SDK_PATH to the
#     extracted wasi-sdk directory, or have clang/ar for wasm32-wasip1 on PATH.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -n "${WASI_SDK_PATH:-}" ]; then
  export PATH="${WASI_SDK_PATH}/bin:${PATH}"
  export CC_wasm32_wasip1="${CC_wasm32_wasip1:-${WASI_SDK_PATH}/bin/clang}"
  export AR_wasm32_wasip1="${AR_wasm32_wasip1:-${WASI_SDK_PATH}/bin/ar}"
else
  export CC_wasm32_wasip1="${CC_wasm32_wasip1:-clang}"
  export AR_wasm32_wasip1="${AR_wasm32_wasip1:-ar}"
fi

cd "${ROOT}/rust"
cargo build --release --target wasm32-wasip1 --locked

mkdir -p "${ROOT}/web/wasm"
gzip -9 -n -c target/wasm32-wasip1/release/binwalk.wasm > "${ROOT}/web/wasm/binwalk.wasm.gz"

echo "Built ${ROOT}/web/wasm/binwalk.wasm.gz"
ls -l "${ROOT}/web/wasm/binwalk.wasm.gz"
sha256sum "${ROOT}/web/wasm/binwalk.wasm.gz"
