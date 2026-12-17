#!/usr/bin/env bash
# Build the WebAssembly dependencies for the RetDec browser port:
#   * Capstone 5.0-rc2 (static wasm library)
#   * YARA 4.2.0-rc1 (static wasm library + native yarac for rule compilation)
#   * LLVM 8.0.0 fork (20 static wasm libraries + headers)
#
# Requirements: git, curl, unzip, gcc/g++, make, python3, cmake >= 3.13, ninja.
# Emscripten 7.0.5 is installed into EMSDK_DIR automatically when missing.
#
# Environment:
#   EMSDK_DIR    default /tmp/emsdk
#   WORK_DIR     default /tmp/retdec-wasm-deps
#   DEPS_PREFIX  default /tmp/wasm-deps
#   JOBS         default nproc
#   FORCE_REBUILD=1  rebuild even when DEPS_PREFIX/.complete exists
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
EMSDK_VERSION="${EMSDK_VERSION:-7.0.5}"
EMSDK_DIR="${EMSDK_DIR:-/tmp/emsdk}"
WORK_DIR="${WORK_DIR:-/tmp/retdec-wasm-deps}"
DEPS_PREFIX="${DEPS_PREFIX:-/tmp/wasm-deps}"
JOBS="${JOBS:-$(nproc)}"
PYTHON="${PYTHON:-python3}"

CAPSTONE_URL="https://github.com/capstone-engine/capstone/archive/refs/tags/5.0-rc2.zip"
CAPSTONE_SHA256="c47acdabb9ba4922a6d68b96eb7e14a431bfef7d7c57cea1e5881f87776228b2"
YARA_URL="https://github.com/VirusTotal/yara/archive/v4.2.0-rc1.zip"
YARA_SHA256="ae1adad2ae33106f4c296cef32ddba2c93867010ef853028d30cad42548d0474"
LLVM_URL="https://github.com/avast/llvm/archive/a776c2a976ef64d9cd84d7ee71d0e4a04aa117a1.zip"
LLVM_SHA256="b5879b30768135e5fce84ccd8be356d2c55c940ab32ceb22d278b228e88c4c60"
LLVM_DIR_NAME="llvm-a776c2a976ef64d9cd84d7ee71d0e4a04aa117a1"

if [ -d /tmp/pytools/bin ]; then
  export PATH="/tmp/pytools/bin:$PATH"
  export PYTHONPATH="/tmp/pytools${PYTHONPATH:+:$PYTHONPATH}"
fi
for tool in git curl unzip gcc g++ make "$PYTHON"; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "error: required tool not found: $tool" >&2
    exit 1
  fi
done

if [ -f "$DEPS_PREFIX/.complete" ] && [ "${FORCE_REBUILD:-0}" != "1" ]; then
  echo "Dependencies already built in $DEPS_PREFIX (set FORCE_REBUILD=1 to rebuild)."
  exit 0
fi

# --- Emscripten -------------------------------------------------------------
if [ ! -f "$EMSDK_DIR/emsdk_env.sh" ]; then
  echo "== Installing emsdk into $EMSDK_DIR =="
  git clone --depth 1 https://github.com/emscripten-core/emsdk.git "$EMSDK_DIR"
fi
CURRENT_EMCC=""
if [ -f "$EMSDK_DIR/upstream/emscripten/emscripten-version.txt" ]; then
  CURRENT_EMCC="$(tr -d '[:space:]' < "$EMSDK_DIR/upstream/emscripten/emscripten-version.txt")"
fi
if [ "$CURRENT_EMCC" != "$EMSDK_VERSION" ]; then
  echo "== Installing Emscripten $EMSDK_VERSION =="
  (cd "$EMSDK_DIR" && ./emsdk install "$EMSDK_VERSION" && ./emsdk activate "$EMSDK_VERSION")
fi
# shellcheck disable=SC1091
source "$EMSDK_DIR/emsdk_env.sh" >/dev/null 2>&1
EMCMAKE="$EMSDK_DIR/upstream/emscripten/emcmake"
EM_CONFIG_FILE="$EMSDK_DIR/upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake"
if ! command -v cmake >/dev/null 2>&1 || ! command -v ninja >/dev/null 2>&1; then
  echo "error: cmake and ninja must be on PATH (pip install cmake==3.30.9 ninja)" >&2
  exit 1
fi
echo "== Emscripten: $(emcc --version | head -n 1) =="

mkdir -p "$WORK_DIR" "$DEPS_PREFIX/include" "$DEPS_PREFIX/lib" "$DEPS_PREFIX/bin"

fetch_zip() {
  local name="$1" url="$2" sha="$3" dest="$4"
  if [ -f "$dest" ] && echo "$sha  $dest" | sha256sum -c --status 2>/dev/null; then
    echo "Using cached $name archive"
    return 0
  fi
  echo "Downloading $name ..."
  curl -fL --retry 3 -o "$dest.part" "$url"
  echo "$sha  $dest.part" | sha256sum -c -
  mv "$dest.part" "$dest"
}

unzip_fresh() {
  local zip="$1" dest="$2"
  rm -rf "$dest"
  mkdir -p "$dest"
  unzip -q "$zip" -d "$dest"
}

# --- Capstone ---------------------------------------------------------------
fetch_zip "Capstone 5.0-rc2" "$CAPSTONE_URL" "$CAPSTONE_SHA256" "$WORK_DIR/capstone.zip"
if [ ! -d "$WORK_DIR/capstone-src/capstone-5.0-rc2" ]; then
  unzip_fresh "$WORK_DIR/capstone.zip" "$WORK_DIR/capstone-src"
fi
echo "== Building Capstone (wasm) =="
rm -rf "$WORK_DIR/capstone-build"
"$EMCMAKE" cmake -G Ninja \
  -S "$WORK_DIR/capstone-src/capstone-5.0-rc2" \
  -B "$WORK_DIR/capstone-build" \
  -DCMAKE_TOOLCHAIN_FILE="$EM_CONFIG_FILE" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_INSTALL_PREFIX="$DEPS_PREFIX" \
  -DCAPSTONE_BUILD_STATIC=ON -DCAPSTONE_BUILD_SHARED=OFF \
  -DCAPSTONE_BUILD_TESTS=OFF -DCAPSTONE_BUILD_CSTOOL=OFF \
  -DCAPSTONE_ARM_SUPPORT=ON -DCAPSTONE_AARCH64_SUPPORT=ON \
  -DCAPSTONE_MIPS_SUPPORT=ON -DCAPSTONE_PPC_SUPPORT=ON \
  -DCAPSTONE_X86_SUPPORT=ON \
  -DCAPSTONE_M68K_SUPPORT=OFF -DCAPSTONE_SPARC_SUPPORT=OFF \
  -DCAPSTONE_SYSZ_SUPPORT=OFF -DCAPSTONE_XCORE_SUPPORT=OFF \
  -DCAPSTONE_TMS320C64X_SUPPORT=OFF -DCAPSTONE_M680X_SUPPORT=OFF \
  -DCAPSTONE_MOS65XX_SUPPORT=OFF -DCAPSTONE_WASM_SUPPORT=OFF \
  -DCAPSTONE_BPF_SUPPORT=OFF -DCAPSTONE_RISCV_SUPPORT=OFF \
  -DCAPSTONE_SH_SUPPORT=OFF -DCAPSTONE_TRICORE_SUPPORT=OFF \
  -DCAPSTONE_MAX_SUPPORT=OFF -DCAPSTONE_EVM_SUPPORT=OFF \
  -DCMAKE_POSITION_INDEPENDENT_CODE=ON
cmake --build "$WORK_DIR/capstone-build" -j"$JOBS"
cmake --install "$WORK_DIR/capstone-build"

# --- YARA -------------------------------------------------------------------
fetch_zip "YARA 4.2.0-rc1" "$YARA_URL" "$YARA_SHA256" "$WORK_DIR/yara.zip"
if [ ! -d "$WORK_DIR/yara-src/yara-4.2.0-rc1" ]; then
  unzip_fresh "$WORK_DIR/yara.zip" "$WORK_DIR/yara-src"
fi
YARA_SRC="$WORK_DIR/yara-src/yara-4.2.0-rc1"
YARA_SRCS="
libyara/modules/tests/tests.c
libyara/modules/elf/elf.c
libyara/modules/math/math.c
libyara/modules/time/time.c
libyara/modules/pe/pe.c
libyara/modules/pe/pe_utils.c
libyara/modules/console/console.c
libyara/modules/dotnet/dotnet.c
libyara/modules/macho/macho.c
libyara/grammar.c
libyara/ahocorasick.c
libyara/arena.c
libyara/atoms.c
libyara/base64.c
libyara/bitmask.c
libyara/compiler.c
libyara/endian.c
libyara/exec.c
libyara/exefiles.c
libyara/filemap.c
libyara/hash.c
libyara/hex_grammar.c
libyara/hex_lexer.c
libyara/lexer.c
libyara/libyara.c
libyara/mem.c
libyara/modules.c
libyara/notebook.c
libyara/object.c
libyara/parser.c
libyara/proc.c
libyara/proc/none.c
libyara/re.c
libyara/re_grammar.c
libyara/re_lexer.c
libyara/rules.c
libyara/scan.c
libyara/scanner.c
libyara/sizedstr.c
libyara/stack.c
libyara/stopwatch.c
libyara/strutils.c
libyara/stream.c
libyara/threading.c
"
YARA_DEFS="-D_GNU_SOURCE -DDOTNET_MODULE -DMACHO_MODULE -DHAVE_STDBOOL_H=1 -DUSE_NO_PROC -Wno-deprecated-declarations -Wno-unused-parameter -Wno-sign-compare -Wno-missing-field-initializers"

echo "== Building YARA (wasm) =="
rm -rf "$WORK_DIR/yara-wasm"
mkdir -p "$WORK_DIR/yara-wasm"
YARA_CFLAGS="-O2 -I$YARA_SRC/libyara/include -I$YARA_SRC/libyara $YARA_DEFS"
pids=()
for f in $YARA_SRCS; do
  obj="$WORK_DIR/yara-wasm/$(echo "$f" | tr '/' '_' | sed 's/\.c$/.o/')"
  emcc $YARA_CFLAGS -c "$YARA_SRC/$f" -o "$obj" &
  pids+=($!)
  if [ "${#pids[@]}" -ge 4 ]; then
    wait "${pids[0]}"
    pids=("${pids[@]:1}")
  fi
done
for p in "${pids[@]}"; do wait "$p"; done
emar rcs "$WORK_DIR/yara-wasm/libyara.a" "$WORK_DIR"/yara-wasm/*.o
cp -a "$YARA_SRC/libyara/include/." "$DEPS_PREFIX/include/"
cp "$WORK_DIR/yara-wasm/libyara.a" "$DEPS_PREFIX/lib/"

echo "== Building native yarac =="
rm -rf "$WORK_DIR/yara-native"
mkdir -p "$WORK_DIR/yara-native"
YARA_NATIVE_CFLAGS="-O2 -I$YARA_SRC/libyara/include -I$YARA_SRC/libyara -I$YARA_SRC/cli $YARA_DEFS"
objs=()
for f in $YARA_SRCS cli/yarac.c cli/args.c cli/common.c; do
  obj="$WORK_DIR/yara-native/$(echo "$f" | tr '/' '_' | sed 's/\.c$/.o/')"
  gcc $YARA_NATIVE_CFLAGS -c "$YARA_SRC/$f" -o "$obj"
  objs+=("$obj")
done
gcc -o "$WORK_DIR/yara-native/yarac" "${objs[@]}" -lm -lpthread
cp "$WORK_DIR/yara-native/yarac" "$DEPS_PREFIX/bin/yarac"
"$DEPS_PREFIX/bin/yarac" --version

# --- LLVM 8 fork ------------------------------------------------------------
fetch_zip "LLVM 8 fork" "$LLVM_URL" "$LLVM_SHA256" "$WORK_DIR/llvm.zip"
if [ ! -d "$WORK_DIR/llvm-src/$LLVM_DIR_NAME" ]; then
  unzip_fresh "$WORK_DIR/llvm.zip" "$WORK_DIR/llvm-src"
fi
LLVM_SRC="$WORK_DIR/llvm-src/$LLVM_DIR_NAME"
"$PYTHON" "$ROOT/engine/patches/apply_llvm_patches.py" "$LLVM_SRC"

echo "== Building native llvm-tblgen =="
rm -rf "$WORK_DIR/llvm-native"
cmake -G Ninja -S "$LLVM_SRC" -B "$WORK_DIR/llvm-native" \
  -DCMAKE_BUILD_TYPE=Release \
  -DLLVM_TARGETS_TO_BUILD=X86 \
  -DLLVM_INCLUDE_TOOLS=OFF -DLLVM_BUILD_TOOLS=OFF \
  -DLLVM_INCLUDE_UTILS=ON -DLLVM_BUILD_UTILS=ON \
  -DLLVM_INCLUDE_TESTS=OFF -DLLVM_INCLUDE_EXAMPLES=OFF \
  -DLLVM_INCLUDE_DOCS=OFF -DLLVM_INCLUDE_BENCHMARKS=OFF \
  -DLLVM_ENABLE_TERMINFO=OFF -DLLVM_ENABLE_ZLIB=OFF \
  -DLLVM_ENABLE_THREADS=ON -DLLVM_ENABLE_RTTI=ON -DLLVM_ENABLE_EH=ON \
  -DLLVM_ENABLE_WARNINGS=ON -DLLVM_ENABLE_BINDINGS=ON \
  -DLLVM_ENABLE_OCAMLDOC=ON -DLLVM_ENABLE_PLUGINS=OFF \
  -DLLVM_BUILD_LLVM_DYLIB=OFF
cmake --build "$WORK_DIR/llvm-native" -j"$JOBS" --target llvm-tblgen
LLVM_TABLEGEN="$WORK_DIR/llvm-native/bin/llvm-tblgen"
if [ ! -x "$LLVM_TABLEGEN" ]; then
  echo "error: llvm-tblgen was not built at $LLVM_TABLEGEN" >&2
  exit 1
fi

echo "== Configuring LLVM 8 (wasm) =="
rm -rf "$WORK_DIR/llvm-wasm"
"$EMCMAKE" cmake -G Ninja -S "$LLVM_SRC" -B "$WORK_DIR/llvm-wasm" \
  -DCMAKE_TOOLCHAIN_FILE="$EM_CONFIG_FILE" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_CROSSCOMPILING=ON \
  -DLLVM_TABLEGEN="$LLVM_TABLEGEN" \
  -DLLVM_TARGETS_TO_BUILD="" \
  -DLLVM_INCLUDE_TOOLS=OFF -DLLVM_BUILD_TOOLS=OFF \
  -DLLVM_INCLUDE_UTILS=OFF -DLLVM_BUILD_UTILS=OFF \
  -DLLVM_INCLUDE_TESTS=OFF -DLLVM_INCLUDE_EXAMPLES=OFF \
  -DLLVM_INCLUDE_DOCS=OFF -DLLVM_INCLUDE_BENCHMARKS=OFF \
  -DLLVM_INCLUDE_RUNTIMES=OFF \
  -DLLVM_ENABLE_TERMINFO=OFF -DLLVM_ENABLE_ZLIB=OFF -DLLVM_ENABLE_THREADS=OFF \
  -DLLVM_ENABLE_RTTI=ON -DLLVM_ENABLE_EH=ON -DLLVM_ENABLE_WARNINGS=OFF \
  -DLLVM_ENABLE_BINDINGS=OFF -DLLVM_ENABLE_OCAMLDOC=OFF -DLLVM_ENABLE_PLUGINS=OFF \
  -DLLVM_USE_HOST_TOOLS=OFF \
  -DLLVM_HOST_TRIPLE=wasm32-unknown-emscripten \
  -DLLVM_DEFAULT_TARGET_TRIPLE=wasm32-unknown-emscripten \
  -DCMAKE_CXX_FLAGS="-fexceptions -frtti -include cstdint -include type_traits -include exception -include limits -include cstring -include cstdio -include cstdlib -include algorithm -include memory" \
  -DCMAKE_C_FLAGS=""

LLVM_LIBS="LLVMDebugInfoDWARF LLVMBitWriter LLVMIRReader LLVMObject LLVMBinaryFormat LLVMInstCombine LLVMSupport LLVMDemangle LLVMipo LLVMAsmParser LLVMBitReader LLVMMCParser LLVMCodeGen LLVMScalarOpts LLVMTransformUtils LLVMAnalysis LLVMTarget LLVMCore LLVMMC LLVMPasses"
echo "== Building LLVM 8 wasm libraries =="
cmake --build "$WORK_DIR/llvm-wasm" -j"$JOBS" --target $LLVM_LIBS

echo "== Staging LLVM headers and libraries =="
mkdir -p "$DEPS_PREFIX/include/llvm" "$DEPS_PREFIX/include/llvm-c" "$DEPS_PREFIX/lib/IR"
cp -a "$LLVM_SRC/include/llvm/." "$DEPS_PREFIX/include/llvm/"
cp -a "$LLVM_SRC/include/llvm-c/." "$DEPS_PREFIX/include/llvm-c/"
cp -a "$WORK_DIR/llvm-wasm/include/." "$DEPS_PREFIX/include/"
cp -a "$LLVM_SRC/lib/IR/"*.h "$DEPS_PREFIX/lib/IR/"
for lib in $LLVM_LIBS; do
  cp "$WORK_DIR/llvm-wasm/lib/lib${lib}.a" "$DEPS_PREFIX/lib/"
done

touch "$DEPS_PREFIX/.complete"
echo "== Dependencies built in $DEPS_PREFIX =="
ls -lh "$DEPS_PREFIX/lib/libcapstone.a" "$DEPS_PREFIX/lib/libyara.a" "$DEPS_PREFIX/bin/yarac"
ls "$DEPS_PREFIX/lib"/libLLVM*.a | wc -l
