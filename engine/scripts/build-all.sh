#!/usr/bin/env bash
# Build the WebAssembly dependencies, the RetDec engine, the support pack,
# and run the Node regression tests.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
"$ROOT/engine/scripts/build-deps-wasm.sh"
"$ROOT/engine/scripts/build-engine-wasm.sh"
node "$ROOT/tests/engine-tests.js"
