#!/usr/bin/env bash
# Rebuild every WebAssembly / Python artifact used by the angr web port.
#
# Requirements:
#   - Python 3.10+ with network access (downloads pinned wheels and sources)
#   - Emscripten SDK 5.0.x providing emcc (on PATH, via EMCC=/path/to/emcc, or
#     installed at /tmp/tools/emsdk or ~/emsdk)
#
# Steps:
#   1. scripts/build_pyvex_wasm.py     -> build/wasm/libpyvex.so   (wasm side module)
#   2. scripts/build_capstone_wasm.py  -> build/wasm/libcapstone.so (wasm side module)
#   3. scripts/build_python_wheels.py  -> web/wheels/*.whl + packages.json
#
# The Emscripten build of pyvex and capstone uses the same flags as Pyodide's
# own CPython build (-sSIDE_MODULE=2, -fwasm-exceptions, wasm longjmp).
set -euo pipefail
cd "$(dirname "$0")/.."

PY="${PYTHON:-python3}"
if ! command -v emcc >/dev/null 2>&1 && [ -z "${EMCC:-}" ]; then
  for cand in /tmp/tools/emsdk/upstream/emscripten/emcc "$HOME/emsdk/upstream/emscripten/emcc"; do
    if [ -x "$cand" ]; then
      export EMCC="$cand"
      break
    fi
  done
fi

echo "== [1/3] pyvex -> build/wasm/libpyvex.so"
"$PY" scripts/build_pyvex_wasm.py
echo "== [2/3] capstone -> build/wasm/libcapstone.so"
"$PY" scripts/build_capstone_wasm.py
echo "== [3/3] Python wheels -> web/wheels/"
"$PY" scripts/build_python_wheels.py
echo "== Packaging check"
"$PY" scripts/package_site.py >/dev/null
echo "Done. Next: cd tests && npm install && npm test"
