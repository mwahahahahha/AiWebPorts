#!/usr/bin/env bash
# Bundle the pure-JS WASI shim (@bjorn3/browser_wasi_shim) into a single ESM
# file at web/vendor/wasi-shim.js, using esbuild in a temporary directory.
# Nothing is added to the repository's dependency graph; the bundle is vendored.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

cd "${TMP}"
npm init -y >/dev/null
npm install --no-audit --no-fund esbuild@0.28.2 @bjorn3/browser_wasi_shim@0.4.2 >/dev/null

cat > entry.js <<'EOF'
export * from "@bjorn3/browser_wasi_shim";
EOF

mkdir -p "${ROOT}/web/vendor"
./node_modules/.bin/esbuild entry.js \
  --bundle --format=esm --minify --target=es2022 \
  --outfile="${ROOT}/web/vendor/wasi-shim.js"

echo "Built ${ROOT}/web/vendor/wasi-shim.js"
ls -l "${ROOT}/web/vendor/wasi-shim.js"
