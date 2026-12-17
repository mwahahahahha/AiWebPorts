#!/usr/bin/env bash
# Low-memory TeaVM engine rebuild. This is the path used for the engine shipped in site/.
#
# It expects a prepared work tree (default .build/Mindustry) with:
#   - the pinned sources and patches applied (scripts/build.sh does this)
#   - core:jar, the Arc/Rhino jars and tools:pack already built
#   - port/web copied into the tree (scripts/build.sh does this)
#
# Usage:
#   ./scripts/build-engine-local.sh
#   WORK=/path/to/work TEAVM_OPT=NONE TEAVM_MEM=3100 ./scripts/build-engine-local.sh
#
# Defaults fit a 4 GB RAM VM: TeaVM processMemory 3100 MB, Gradle heap 2200 MB,
# 300 MB metaspace, 48 MB code cache, serial GC.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${WORK:-$ROOT/.build}"
TEAVM_OPT="${TEAVM_OPT:-BALANCED}"
TEAVM_MEM="${TEAVM_MEM:-3100}"
GRADLE_JVMARGS="${GRADLE_JVMARGS:--Xmx2200m -XX:MaxMetaspaceSize=300m -XX:ReservedCodeCacheSize=48m -XX:+UseSerialGC}"
WEB="$WORK/Mindustry/port/web"

[ -d "$WORK/Mindustry" ] || { echo "Missing $WORK/Mindustry. Run scripts/build.sh first or set WORK." >&2; exit 1; }
[ -f "$WORK/Mindustry/core/build/libs/core-release.jar" ] || { echo "Missing core-release.jar. Build the jars first (scripts/build.sh)." >&2; exit 1; }
[ -f "$WEB/build.gradle" ] || { echo "Missing $WEB/build.gradle. Copy port/web into the work tree first." >&2; exit 1; }

cp -r "$WORK/Mindustry/gradlew" "$WORK/Mindustry/gradle" "$WEB/"
sed -i "s/processMemory = [0-9]*/processMemory = $TEAVM_MEM/" "$WEB/build.gradle"
sed -i "s/OptimizationLevel\\.[A-Z]*/OptimizationLevel.$TEAVM_OPT/" "$WEB/build.gradle"
printf 'org.gradle.jvmargs=%s\norg.gradle.daemon=false\n' "$GRADLE_JVMARGS" > "$WEB/gradle.properties"

echo "==> TeaVM generateJavaScript (optimization=$TEAVM_OPT, processMemory=${TEAVM_MEM}m)"
(
  cd "$WEB"
  SRC="$WORK" ./gradlew generateJavaScript --no-daemon --console=plain
)

OUT="$WEB/build/generated/teavm/js/mindustry.js"
[ -f "$OUT" ] || { echo "TeaVM output missing: $OUT" >&2; exit 1; }
mkdir -p "$ROOT/site/assets/engine"
cp "$OUT" "$ROOT/site/assets/engine/mindustry.js"
echo "==> Installed site/assets/engine/mindustry.js"
ls -l "$ROOT/site/assets/engine/mindustry.js"
sha256sum "$ROOT/site/assets/engine/mindustry.js"
echo "If the engine changed, bump CACHE_NAME in site/sw.js and site/app.js and update scripts/verify-runtime.sh."
