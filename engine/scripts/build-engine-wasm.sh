#!/usr/bin/env bash
# Build the RetDec v5.0 decompiler engine as WebAssembly and assemble the
# static web engine directory (web/engine).
#
# Requirements: dependencies built by engine/scripts/build-deps-wasm.sh,
# Emscripten 7.0.5, cmake, ninja, git, python3.
#
# Environment:
#   EMSDK_DIR     default /tmp/emsdk
#   DEPS_PREFIX   default /tmp/wasm-deps
#   RETDEC_SRC    default /tmp/retdec-wasm-src
#   BUILD_DIR     default /tmp/retdec-wasm-build
#   OUT_DIR       default <repo>/web/engine
#   JOBS          default nproc
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
EMSDK_DIR="${EMSDK_DIR:-/tmp/emsdk}"
DEPS_PREFIX="${DEPS_PREFIX:-/tmp/wasm-deps}"
RETDEC_SRC="${RETDEC_SRC:-/tmp/retdec-wasm-src}"
BUILD_DIR="${BUILD_DIR:-/tmp/retdec-wasm-build}"
OUT_DIR="${OUT_DIR:-$ROOT/web/engine}"
JOBS="${JOBS:-$(nproc)}"
PYTHON="${PYTHON:-python3}"
RETDEC_TAG="v5.0"
RETDEC_COMMIT="53e55b4b26e9b843787f0e06d867441e32b1604e"

if [ -d /tmp/pytools/bin ]; then
  export PATH="/tmp/pytools/bin:$PATH"
  export PYTHONPATH="/tmp/pytools${PYTHONPATH:+:$PYTHONPATH}"
fi

if [ ! -f "$EMSDK_DIR/emsdk_env.sh" ]; then
  echo "error: emsdk not found at $EMSDK_DIR; run engine/scripts/build-deps-wasm.sh first" >&2
  exit 1
fi
# shellcheck disable=SC1091
source "$EMSDK_DIR/emsdk_env.sh" >/dev/null 2>&1
EM_CONFIG_FILE="$EMSDK_DIR/upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake"

for f in "$DEPS_PREFIX/lib/libcapstone.a" "$DEPS_PREFIX/lib/libyara.a" \
         "$DEPS_PREFIX/lib/libLLVMCore.a" "$DEPS_PREFIX/bin/yarac"; do
  if [ ! -f "$f" ]; then
    echo "error: missing dependency $f; run engine/scripts/build-deps-wasm.sh first" >&2
    exit 1
  fi
done

if [ ! -d "$RETDEC_SRC" ]; then
  echo "== Cloning RetDec $RETDEC_TAG =="
  git clone --depth 1 --branch "$RETDEC_TAG" https://github.com/avast/retdec.git "$RETDEC_SRC"
fi
if [ -d "$RETDEC_SRC/.git" ]; then
  ACTUAL_COMMIT="$(git -C "$RETDEC_SRC" rev-parse HEAD)"
  if [ "$ACTUAL_COMMIT" != "$RETDEC_COMMIT" ]; then
    echo "error: $RETDEC_SRC is at $ACTUAL_COMMIT, expected $RETDEC_COMMIT" >&2
    exit 1
  fi
fi

echo "== Applying RetDec patches =="
"$PYTHON" "$ROOT/engine/patches/apply_patches.py" "$RETDEC_SRC"

echo "== Configuring RetDec (wasm) =="
export RETDEC_WASM_DEPS="$DEPS_PREFIX"
emcmake cmake -G Ninja -S "$RETDEC_SRC" -B "$BUILD_DIR" \
  -DCMAKE_TOOLCHAIN_FILE="$EM_CONFIG_FILE" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_CXX_FLAGS="-fexceptions -frtti -DRETDEC_WASM=1 -include cstdint -include type_traits -include exception -include limits -include cstring -include cstdio -include cstdlib -include algorithm -include memory -Wno-deprecated-declarations" \
  -DCMAKE_C_FLAGS="-DRETDEC_WASM=1" \
  -DCMAKE_EXE_LINKER_FLAGS="-O2 -fexceptions -sDISABLE_EXCEPTION_CATCHING=0 -sMODULARIZE=1 -sEXPORT_NAME=createRetDec -sINVOKE_RUN=0 -sFORCE_FILESYSTEM=1 -sEXPORTED_RUNTIME_METHODS=FS,callMain -sENVIRONMENT=worker,node -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=268435456 -sMAXIMUM_MEMORY=4294967296 -sSTACK_SIZE=16777216 -sEXIT_RUNTIME=0 -sASSERTIONS=0" \
  -DRETDEC_WASM=ON \
  -DRETDEC_WASM_DIR="$ROOT/engine/wasm" \
  -DRETDEC_WASM_DEPS="$DEPS_PREFIX" \
  -DRETDEC_ENABLE=retdec-decompiler \
  -DRETDEC_COMPILE_YARA=OFF \
  -DRETDEC_DEV_TOOLS=OFF \
  -DRETDEC_DOC=OFF \
  -DRETDEC_TESTS=OFF \
  -DCMAKE_SKIP_INSTALL_RULES=ON

echo "== Building retdec-decompiler (wasm) =="
cmake --build "$BUILD_DIR" -j"$JOBS" --target retdec-decompiler

BUILT_JS="$BUILD_DIR/src/retdec-decompiler/retdec.js"
BUILT_WASM="$BUILD_DIR/src/retdec-decompiler/retdec.wasm"
for f in "$BUILT_JS" "$BUILT_WASM"; do
  if [ ! -f "$f" ]; then
    echo "error: build did not produce $f" >&2
    exit 1
  fi
done

mkdir -p "$OUT_DIR"
cp "$BUILT_JS" "$OUT_DIR/retdec.js"
cp "$BUILT_WASM" "$OUT_DIR/retdec.wasm"

echo "== Building support pack =="
"$PYTHON" "$ROOT/engine/scripts/build_support_pack.py" \
  --retdec-source "$RETDEC_SRC" \
  --yarac "$DEPS_PREFIX/bin/yarac" \
  --out "$OUT_DIR"

echo "== Engine artifacts =="
ls -lh "$OUT_DIR/retdec.js" "$OUT_DIR/retdec.wasm" "$OUT_DIR/support.tar.gz" "$OUT_DIR/support-manifest.json"
