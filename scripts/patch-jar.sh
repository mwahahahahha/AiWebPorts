#!/usr/bin/env bash
# Compile the browser-compat ModernDocking patch and replace the class in the JADX fat JAR.
# Usage: scripts/patch-jar.sh <source-jar> <output-jar> [jdk-home]
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
SRC_JAR="${1:?source jar required}"
OUT_JAR="${2:?output jar required}"
JAVA_HOME="${3:-${JAVA_HOME:-}}"
if [ -z "$JAVA_HOME" ] || [ ! -x "$JAVA_HOME/bin/javac" ]; then
  echo "JAVA_HOME must point to a JDK 17+ (got: '$JAVA_HOME')" >&2
  exit 1
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

"$JAVA_HOME/bin/javac" --release 11 -cp "$SRC_JAR" -d "$TMP" \
  "$HERE/patches/io/github/andrewauclair/moderndocking/internal/floating/FloatUtilsFrame.java"

cp "$SRC_JAR" "$OUT_JAR"
"$JAVA_HOME/bin/jar" uf "$OUT_JAR" -C "$TMP" io/github/andrewauclair/moderndocking/internal/floating/FloatUtilsFrame.class
# Native desktop libraries cannot run in the browser. Removing them saves ~12 MB.
# GraphViz DOT rendering is the only feature that needs J2V8 (documented limitation).
zip -q -d "$OUT_JAR" 'libj2v8_*.so' 'libj2v8_*.dll' 'META-INF/native/*' >/dev/null 2>&1 || true
echo "Patched $OUT_JAR ($(du -h "$OUT_JAR" | cut -f1))"
