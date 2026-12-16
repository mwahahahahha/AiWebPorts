#!/usr/bin/env bash
# Download the upstream tools needed to build the Ghidra web port:
#   * Ghidra 12.2 PUBLIC release (Apache-2.0)
#   * Eclipse Temurin JDK 25 (GPLv2 with Classpath Exception)
# Usage: scripts/fetch-deps.sh [cache-dir]
set -euo pipefail

CACHE="${1:-${GHIDRA_WEB_CACHE:-/tmp/ghidra-web-deps}}"
GHIDRA_ZIP="ghidra_12.2_PUBLIC_20261016.zip"
GHIDRA_URL="https://github.com/NationalSecurityAgency/ghidra/releases/download/Ghidra_12.2_build/${GHIDRA_ZIP}"
JDK_URL="https://api.adoptium.net/v3/binary/latest/25/ga/linux/x64/jdk/hotspot/normal/eclipse"

mkdir -p "$CACHE"
cd "$CACHE"

if [ ! -d ghidra_12.2_PUBLIC/Ghidra ]; then
  if [ ! -f "$GHIDRA_ZIP" ]; then
    echo "Downloading Ghidra 12.2 ($GHIDRA_URL)"
    curl -fL --retry 3 -o "$GHIDRA_ZIP" "$GHIDRA_URL"
  fi
  echo "Extracting $GHIDRA_ZIP"
  unzip -q -o "$GHIDRA_ZIP"
fi

if [ ! -x "$CACHE/jdk/bin/javac" ]; then
  echo "Downloading Eclipse Temurin JDK 25"
  curl -fL --retry 3 -o jdk25.tar.gz "$JDK_URL"
  rm -rf "$CACHE/jdk" jdk-25*
  tar -xzf jdk25.tar.gz
  mv jdk-25* "$CACHE/jdk"
fi

echo "Ghidra release: $CACHE/ghidra_12.2_PUBLIC"
echo "JDK 25:         $CACHE/jdk"
echo "Now run: GHIDRA_RELEASE=$CACHE/ghidra_12.2_PUBLIC JDK_HOME=$CACHE/jdk scripts/build.sh"
