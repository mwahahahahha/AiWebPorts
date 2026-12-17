#!/usr/bin/env bash
# Build the browser edition of Ghidra 12.2 into web/.
#
# Inputs (override with environment variables):
#   GHIDRA_RELEASE  path to ghidra_12.2_PUBLIC (default: /tmp/cheerpj/ghidra-release/ghidra_12.2_PUBLIC)
#   JDK_HOME        JDK 25 (default: /tmp/jdk/jdk-25.0.5.1+2)
#   OUT             output directory (default: <repo>/web)
#   PROFILE         "web" (trimmed, default) or "full" (all processors)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GHIDRA_RELEASE="${GHIDRA_RELEASE:-/tmp/cheerpj/ghidra-release/ghidra_12.2_PUBLIC}"
JDK_HOME="${JDK_HOME:-/tmp/jdk/jdk-25.0.5.1+2}"
OUT="${OUT:-$ROOT/web}"
PROFILE="${PROFILE:-web}"

if [ ! -d "$GHIDRA_RELEASE/Ghidra" ]; then
  echo "error: Ghidra release not found at $GHIDRA_RELEASE (run scripts/fetch-deps.sh first)" >&2
  exit 1
fi
if [ ! -x "$JDK_HOME/bin/javac" ]; then
  echo "error: JDK 25 not found at $JDK_HOME (run scripts/fetch-deps.sh first)" >&2
  exit 1
fi

mkdir -p "$OUT"
echo "== 1/9 compile browser launcher =="
CP="$(find "$GHIDRA_RELEASE/Ghidra" -path '*/lib/*.jar' -print | tr '\n' ':')"
rm -rf "$ROOT/launcher/classes"
mkdir -p "$ROOT/launcher/classes"
find "$ROOT/launcher/src" -name '*.java' -print0 | xargs -0 "$JDK_HOME/bin/javac" -cp "$CP" -d "$ROOT/launcher/classes"
"$JDK_HOME/bin/jar" --create --file "$ROOT/launcher/web-launcher.jar" -C "$ROOT/launcher/classes" .

echo "== 2/9 stage trimmed Ghidra runtime ($PROFILE) =="
python3 "$ROOT/scripts/stage_runtime.py" "$GHIDRA_RELEASE/Ghidra" "$OUT/Ghidra" --profile "$PROFILE" --clean

echo "== 3/9 extract original Ghidra images (PNG, unchanged) =="
python3 "$ROOT/scripts/extract_assets.py" "$OUT/Ghidra" "$OUT/assets"

echo "== 4/9 build single fat JAR =="
python3 "$ROOT/scripts/build_fatjar.py" "$OUT/Ghidra" "$ROOT/launcher/web-launcher.jar" "$OUT/ghidra-web.jar"

echo "== 5/9 generate single-JAR class lookup files =="
python3 "$ROOT/scripts/build_singlejar_index.py" "$OUT/Ghidra" "$OUT/ghidra-web.jar"

echo "== 6/9 generate browser data-file index =="
python3 "$ROOT/scripts/generate_data_index.py" "$OUT/Ghidra"

echo "== 7/9 generate CheerpJ directory indexes (includes lookup files) =="
python3 "$ROOT/scripts/generate_indexes.py" "$OUT/Ghidra"

echo "== 8/9 write asset inventory =="
mkdir -p "$ROOT/docs"
python3 "$ROOT/scripts/asset_inventory.py" "$OUT/Ghidra" \
  --out-json "$OUT/assets/asset-manifest.json" \
  --out-md "$ROOT/docs/asset-inventory.md"

echo "== 9/9 copy Ghidra help documents, licenses and port reports =="
mkdir -p "$OUT/docs" "$OUT/licenses"
# HTML help documents loaded by Ghidra's JavaHelp (e.g. docs/WhatsNew.html).
# The large API Javadoc zip and C header stubs are not needed at runtime.
cp -r "$GHIDRA_RELEASE/docs/." "$OUT/docs/"
rm -rf "$OUT/docs/GhidraAPI_javadoc.zip" "$OUT/docs/ghidra_stubs"
cp -r "$GHIDRA_RELEASE/licenses/." "$OUT/licenses/"
cp "$GHIDRA_RELEASE/LICENSE" "$OUT/LICENSE"
if [ -d "$ROOT/docs" ]; then
  for f in "$ROOT"/docs/*.md; do
    [ -e "$f" ] && cp "$f" "$OUT/docs/"
  done
  if [ -d "$ROOT/docs/screenshots" ]; then
    mkdir -p "$OUT/docs/screenshots"
    cp "$ROOT"/docs/screenshots/*.png "$OUT/docs/screenshots/" 2>/dev/null || true
  fi
fi
# Do not publish test helpers.
rm -rf "$OUT/_test"

echo "Build complete: $OUT"
du -sh "$OUT" "$OUT/Ghidra" "$OUT/ghidra-web.jar" 2>/dev/null || true
