#!/usr/bin/env bash
# Rebuilds the HelloDecompiler.dll sample used by the web app and by project-export tests.
# Usage: scripts/build-sample.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT="$ROOT/samples/HelloDecompiler/HelloDecompiler.csproj"
OUT="$ROOT/.build/sample"
DEST="$ROOT/src/web/samples/HelloDecompiler.dll"

if ! command -v dotnet >/dev/null 2>&1; then
  echo "error: dotnet SDK not found. Install .NET 11 SDK." >&2
  exit 1
fi

rm -rf "$OUT"
dotnet publish "$PROJECT" -c Release -o "$OUT" --nologo
mkdir -p "$(dirname "$DEST")"
cp "$OUT/HelloDecompiler.dll" "$DEST"
echo "[build-sample] wrote $(basename "$DEST") ($(wc -c < "$DEST") bytes)"
