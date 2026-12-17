#!/usr/bin/env bash
# Full source build of Mindustry Web (engine + native modules + data packs).
#
# Requirements:
#   - git, curl, unzip, python3, JDK 17+ (JAVA_HOME set)
#   - Emscripten SDK 4.0.7 activated (EMSDK points at the emsdk checkout)
#   - 8 GB RAM or more (TeaVM needs about 6 GB; 12 GB is comfortable)
#
# Usage:
#   EMSDK=/path/to/emsdk ./scripts/build.sh
#   TEAVM_OPT=NONE TEAVM_MEM=3000 ./scripts/build.sh   # low-memory fallback, slower JS
#   TEAVM_OPT=BALANCED TEAVM_MEM=3100 \
#     GRADLE_JVMARGS='-Xmx2200m -XX:MaxMetaspaceSize=300m -XX:ReservedCodeCacheSize=48m -XX:+UseSerialGC' \
#     ROOT_JVMARGS='-Xms256m -Xmx2000m -XX:MaxMetaspaceSize=700m -XX:ReservedCodeCacheSize=48m -XX:+UseSerialGC' \
#     ./scripts/build.sh   # 4 GB RAM path used for the shipped build
#   (GRADLE_JVMARGS sets the TeaVM project heap; ROOT_JVMARGS sets core:jar/tools:pack;
#    the JDK add-opens flags required by Mindustry's kapt build are appended automatically.)
#
# Outputs go to site/assets/engine and site/assets/paks. The prebuilt runtime can also be
# fetched with scripts/fetch-runtime.sh when you do not want to compile.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${WORK:-$ROOT/.build}"
PATCHES="$ROOT/source/patches"
SITE="$ROOT/site"
TEAVM_OPT="${TEAVM_OPT:-BALANCED}"
TEAVM_MEM="${TEAVM_MEM:-6000}"
GRADLE_MEM="${GRADLE_MEM:-6g}"
GRADLE_JVMARGS="${GRADLE_JVMARGS:--Xmx${GRADLE_MEM} -XX:MaxMetaspaceSize=1g}"
ROOT_JVMARGS="${ROOT_JVMARGS:-$GRADLE_JVMARGS}"
ADD_OPENS="--add-opens=jdk.compiler/com.sun.tools.javac.api=ALL-UNNAMED \
--add-opens=jdk.compiler/com.sun.tools.javac.code=ALL-UNNAMED \
--add-opens=jdk.compiler/com.sun.tools.javac.model=ALL-UNNAMED \
--add-opens=jdk.compiler/com.sun.tools.javac.processing=ALL-UNNAMED \
--add-opens=jdk.compiler/com.sun.tools.javac.parser=ALL-UNNAMED \
--add-opens=jdk.compiler/com.sun.tools.javac.util=ALL-UNNAMED \
--add-opens=jdk.compiler/com.sun.tools.javac.tree=ALL-UNNAMED \
--add-opens=jdk.compiler/com.sun.tools.javac.file=ALL-UNNAMED \
--add-opens=jdk.compiler/com.sun.tools.javac.main=ALL-UNNAMED \
--add-opens=jdk.compiler/com.sun.tools.javac.jvm=ALL-UNNAMED \
--add-opens=jdk.compiler/com.sun.tools.javac.comp=ALL-UNNAMED \
--add-opens=java.base/sun.reflect.annotation=ALL-UNNAMED"
ROOT_GRADLE_ARGS=("-Dorg.gradle.jvmargs=$ROOT_JVMARGS $ADD_OPENS")

MINDUSTRY_COMMIT=17012d61d9e4c3cbd9820d87e81c24495486ac53
ARC_COMMIT=7445105cd2683daf5b9ac7033ebb07265d3e814d
RHINO_COMMIT=32395f942976a6d1d21ec9877664554cd5762306
SOLOUD_COMMIT=eb83070e62e9edd3acc46cebbe345803c842620b
FREETYPE_COMMIT=0a0221a1347e2f1e07c395263540026e9a0aa7c7

for tool in git curl unzip python3 java; do
  command -v "$tool" >/dev/null || { echo "Missing required tool: $tool" >&2; exit 1; }
done
if [ -z "${EMSDK:-}" ] || [ ! -f "$EMSDK/emsdk_env.sh" ]; then
  echo "EMSDK must point at an activated emsdk 4.0.7 checkout (missing \$EMSDK/emsdk_env.sh)." >&2
  exit 1
fi
for patch in mindustry.diff arc.diff backend.diff; do
  [ -f "$PATCHES/$patch" ] || { echo "Missing patch: $PATCHES/$patch" >&2; exit 1; }
done

mkdir -p "$WORK" "$SITE/assets/engine" "$SITE/assets/paks" "$SITE/assets/brand"

fetch_commit() { # url dir commit
  local url="$1" dir="$2" commit="$3"
  if [ ! -d "$dir/.git" ]; then
    mkdir -p "$dir"
    git -C "$dir" init -q
    git -C "$dir" remote add origin "$url"
  fi
  if ! git -C "$dir" cat-file -e "$commit^{commit}" 2>/dev/null; then
    git -C "$dir" fetch -q --depth 1 origin "$commit"
  fi
  git -C "$dir" checkout -q "$commit"
}

echo "==> Fetching pinned sources into $WORK"
fetch_commit https://github.com/Anuken/Mindustry "$WORK/Mindustry" "$MINDUSTRY_COMMIT"
fetch_commit https://github.com/Anuken/Arc "$WORK/Arc" "$ARC_COMMIT"
fetch_commit https://github.com/Anuken/rhino "$WORK/rhino" "$RHINO_COMMIT"
fetch_commit https://github.com/Anuken/soloud "$WORK/soloud" "$SOLOUD_COMMIT"
fetch_commit https://github.com/freetype/freetype "$WORK/freetype" "$FREETYPE_COMMIT"

echo "==> Applying browser-port patches"
git -C "$WORK/Mindustry" apply "$PATCHES/mindustry.diff"
git -C "$WORK/Arc" apply "$PATCHES/arc.diff"
git -C "$WORK/Mindustry" apply "$PATCHES/backend.diff"

# shellcheck disable=SC1090
source "$EMSDK/emsdk_env.sh" >/dev/null

echo "==> Generating Java/WebAssembly bridge classes"
EMU="$WORK/Mindustry/port/web/src/main/java/mindustry/web/emu"
(
  cd "$WORK/Mindustry/port/natives"
  python3 jni2wasm.py "$WORK/Arc/arc-core/src/arc/audio/Soloud.java" \
    --package mindustry.web.emu \
    --java-out "$EMU/Soloud.java" --cpp-out soloud_jni.cpp \
    --override 'Soloud.wavLoadFile=byte[] data = WebNatives.read(path); return wavLoadBytes(data, data.length);' \
    --override 'Soloud.streamLoadFile=byte[] data = WebNatives.read(path); return streamLoadBytes(data, data.length);'
  python3 jni2wasm.py "$WORK/Arc/extensions/freetype/src/arc/freetype/FreeType.java" \
    --package mindustry.web.emu \
    --java-out "$EMU/FreeType.java" --cpp-out freetype_jni.cpp --keep Library.newMemoryFace.data
  sed -i 's#^\( *\)new SharedLibraryLoader().load("arc-freetype");#\1//natives come from arc-natives.wasm#' "$EMU/FreeType.java"
)

echo "==> Compiling FreeType and SoLoud to WebAssembly (emsdk 4.0.7)"
(
  cd "$WORK/Mindustry/port/natives"
  SOLOUD="$WORK/soloud" FREETYPE="$WORK/freetype" bash build-natives.sh
)

echo "==> Building Mindustry, Arc and Rhino jars"
(
  cd "$WORK/Mindustry"
  ./gradlew core:jar -Pbuildversion=160.7 -PlocalRhino --no-daemon "${ROOT_GRADLE_ARGS[@]}"
)

echo "==> Packing sprites (tools:pack)"
(
  cd "$WORK/Mindustry"
  ./gradlew tools:pack -Pbuildversion=160.7 -PlocalRhino --no-daemon "${ROOT_GRADLE_ARGS[@]}"
)

echo "==> Generating block-to-building factories"
java "$WORK/Mindustry/port/tools/GenBuildTypes.java" \
  "$WORK/Mindustry/port/web/src/main/java/mindustry/web/WebBuildTypes.java" \
  "$WORK/Mindustry/core/build/libs/core-release.jar" \
  "$WORK/Mindustry/core/build/libs/core-release.jar" \
  "$WORK/Arc/arc-core/build/libs/arc-core-1.0.jar" \
  "$WORK"/Arc/extensions/*/build/libs/*.jar \
  "$WORK/rhino/build/libs/rhino-1.7.13-SNAPSHOT.jar"

echo "==> Compiling Java to JavaScript with TeaVM (optimization=$TEAVM_OPT, heap=${TEAVM_MEM}m)"
cp -r "$WORK/Mindustry/gradlew" "$WORK/Mindustry/gradle" "$WORK/Mindustry/port/web/"
sed -i "s/processMemory = [0-9]*/processMemory = $TEAVM_MEM/" "$WORK/Mindustry/port/web/build.gradle"
sed -i "s/OptimizationLevel\\.[A-Z]*/OptimizationLevel.$TEAVM_OPT/" "$WORK/Mindustry/port/web/build.gradle"
printf 'org.gradle.jvmargs=%s\norg.gradle.daemon=false\n' "$GRADLE_JVMARGS" > "$WORK/Mindustry/port/web/gradle.properties"
(
  cd "$WORK/Mindustry/port/web"
  SRC="$WORK" ./gradlew generateJavaScript --no-daemon --console=plain
)

echo "==> Packing original assets"
mkdir -p "$WORK/out/fx"
unzip -q "$WORK/Arc/extensions/fx/build/libs/fx-1.0.jar" 'vfxshaders/*' -d "$WORK/out/fx"
python3 "$ROOT/scripts/pack-assets.py" "$WORK/out" "$WORK/Mindustry/core/assets" "$WORK/out/fx"
rm -rf "$WORK/out/fx"

echo "==> Copying build into site/assets"
cp "$WORK/Mindustry/port/web/build/generated/teavm/js/mindustry.js" "$SITE/assets/engine/mindustry.js"
cp "$WORK/Mindustry/port/natives/out/arc-natives.js" "$SITE/assets/engine/arc-natives.js"
cp "$WORK/Mindustry/port/natives/out/arc-natives.wasm" "$SITE/assets/engine/arc-natives.wasm"
cp "$WORK/Mindustry/port/host/mindustry-host.js" "$SITE/assets/engine/mindustry-host.js"
cp "$WORK/out/mindustry-core.pak" "$SITE/assets/paks/mindustry-core.pak"
cp "$WORK/out/mindustry-music.pak" "$SITE/assets/paks/mindustry-music.pak"
cp "$WORK/Mindustry/core/assets-raw/sprites/ui/logo.png" "$SITE/assets/brand/logo.png"
cp "$WORK/Mindustry/core/assets/icons/icon.png" "$SITE/assets/brand/icon.png"

echo "==> Done"
ls -lh "$SITE/assets/engine" "$SITE/assets/paks"
echo "If the engine or data packs changed, bump CACHE_NAME in site/sw.js and site/app.js."
