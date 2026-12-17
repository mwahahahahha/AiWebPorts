#!/usr/bin/env bash
# Builds the real ILSpy decompiler engine for the browser (.NET WebAssembly).
#
# It clones upstream ILSpy at the pinned commit into .build/ILSpy, drops the
# ILSpy.WebEngine JSExport project into that tree, and publishes a browser-wasm
# app to .build/publish. Requires the .NET 11 SDK and the wasm-tools workload:
#   dotnet workload install wasm-tools
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ILSPY_REPO_URL="${ILSPY_REPO_URL:-https://github.com/icsharpcode/ILSpy.git}"
ILSPY_COMMIT="${ILSPY_COMMIT:-fd8145aba2898f53241ee4551a0f557bc4ce6b70}"
BUILD_DIR="$ROOT/.build"
ILSPY_DIR="$BUILD_DIR/ILSpy"
PUBLISH_DIR="$BUILD_DIR/publish"
ENGINE_SRC="$ROOT/src/ILSpy.WebEngine"

if ! command -v dotnet >/dev/null 2>&1; then
  echo "error: dotnet SDK not found. Install .NET 11 SDK and run: dotnet workload install wasm-tools" >&2
  exit 1
fi

if [ ! -e "$ILSPY_DIR/.git" ]; then
  echo "[build-engine] cloning ILSpy $ILSPY_COMMIT into .build/ILSpy"
  mkdir -p "$BUILD_DIR"
  git clone --filter=blob:none --no-checkout "$ILSPY_REPO_URL" "$ILSPY_DIR"
  git -C "$ILSPY_DIR" fetch --depth 1 origin "$ILSPY_COMMIT" || true
  git -C "$ILSPY_DIR" checkout --detach "$ILSPY_COMMIT"
else
  ACTUAL="$(git -C "$ILSPY_DIR" rev-parse HEAD)"
  if [ "$ACTUAL" != "$ILSPY_COMMIT" ]; then
    echo "[build-engine] checking out pinned ILSpy commit $ILSPY_COMMIT"
    git -C "$ILSPY_DIR" fetch --depth 1 origin "$ILSPY_COMMIT" || true
    git -C "$ILSPY_DIR" checkout --detach "$ILSPY_COMMIT"
  fi
fi

echo "[build-engine] copying ILSpy.WebEngine into upstream tree"
rm -rf "$ILSPY_DIR/ILSpy.WebEngine"
mkdir -p "$ILSPY_DIR/ILSpy.WebEngine"
cp -R "$ENGINE_SRC/." "$ILSPY_DIR/ILSpy.WebEngine/"

echo "[build-engine] publishing browser-wasm engine (Release)"
rm -rf "$PUBLISH_DIR"
dotnet publish "$ILSPY_DIR/ILSpy.WebEngine/ILSpy.WebEngine.csproj" \
  -c Release \
  -o "$PUBLISH_DIR" \
  -p:DebugType=none \
  -p:DebugSymbols=false

if [ ! -d "$PUBLISH_DIR/wwwroot/_framework" ]; then
  echo "error: publish did not produce wwwroot/_framework" >&2
  exit 1
fi
COUNT=$(find "$PUBLISH_DIR/wwwroot/_framework" -maxdepth 1 -type f ! -name '*.br' ! -name '*.gz' | wc -l)
echo "[build-engine] done: $COUNT framework files -> $PUBLISH_DIR/wwwroot/_framework"
