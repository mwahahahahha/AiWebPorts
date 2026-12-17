#!/usr/bin/env bash
# Rebuild web/jadx-gui-all.jar locally from upstream JADX + this branch's patches.
# Requirements: git, network access, zip, and a JDK 17+ (JDK 21 recommended).
# Usage: scripts/build-local.sh [work-dir]
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${1:-$HERE/.build}"
UPSTREAM_COMMIT="63356dd4742b4703e991d12e261ce2eb35bd5a77"
JAVA_HOME="${JAVA_HOME:-}"
if [ -z "$JAVA_HOME" ] || [ ! -x "$JAVA_HOME/bin/javac" ]; then
  echo "JAVA_HOME must point to a JDK 17+ (for example Temurin 21)" >&2
  exit 1
fi

mkdir -p "$WORK"
if [ ! -d "$WORK/jadx/.git" ]; then
  git clone https://github.com/skylot/jadx.git "$WORK/jadx"
fi
git -C "$WORK/jadx" fetch --depth 1 origin "$UPSTREAM_COMMIT" || true
git -C "$WORK/jadx" checkout --force "$UPSTREAM_COMMIT"
git -C "$WORK/jadx" reset --hard "$UPSTREAM_COMMIT"
git -C "$WORK/jadx" clean -fd
git -C "$WORK/jadx" apply "$HERE/patches/jadx-gui-web.patch"

(cd "$WORK/jadx" && ./gradlew :jadx-gui:shadowJar --no-daemon)

bash "$HERE/scripts/patch-jar.sh" \
  "$WORK/jadx/jadx-gui/build/libs/jadx-gui-dev-all.jar" \
  "$HERE/web/jadx-gui-all.jar" \
  "$JAVA_HOME"

echo "Built $HERE/web/jadx-gui-all.jar"
