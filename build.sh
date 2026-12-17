#!/usr/bin/env bash
# Full reproducible build of the ILSpy web port.
#
#   ./build.sh              build the WASM engine, bundle the UI, produce site/
#   ./build.sh --skip-engine reuse .build/publish from an earlier engine build
#   ./build.sh --with-sample rebuild HelloDecompiler.dll before bundling
#
# Requirements: .NET 11 SDK + wasm-tools workload, Node.js 20+, npm, git.
# The generated site/ directory is fully static and can be served by any web server.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"
SKIP_ENGINE=0
WITH_SAMPLE=0
for arg in "$@"; do
  case "$arg" in
    --skip-engine) SKIP_ENGINE=1 ;;
    --with-sample) WITH_SAMPLE=1 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

if [ "$WITH_SAMPLE" = "1" ]; then
  bash scripts/build-sample.sh
fi

if [ "$SKIP_ENGINE" = "0" ]; then
  bash scripts/build-engine.sh
else
  echo "[build] reusing .build/publish/wwwroot/_framework"
fi

FRAMEWORK="$ROOT/.build/publish/wwwroot/_framework"
if [ ! -d "$FRAMEWORK" ]; then
  echo "error: $FRAMEWORK not found. Run ./build.sh without --skip-engine first." >&2
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "[build] installing npm dependencies (npm ci)"
  npm ci
fi

node scripts/make-js-notices.mjs
node scripts/bundle-web.mjs --out site --framework "$FRAMEWORK"

echo "[build] site size: $(du -sh site | cut -f1)"
echo "[build] open site/index.html through any static HTTP server, for example:"
echo "        python3 -m http.server 8080 --directory site"
