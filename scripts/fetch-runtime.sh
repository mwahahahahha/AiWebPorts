#!/usr/bin/env bash
# Downloads the pinned, prebuilt Mindustry Web runtime (engine + data packs) into site/assets.
# These files are the GPL-3.0 build produced by wasmga-me/mindustry-wasm from the pinned sources
# (see docs/BUILD.md). Every download is checked against its SHA-256.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ASSETS="$ROOT/site/assets"
BASE_ENGINE="https://wasmga.me/engines/mindustry-17012d6-p1"
BASE_PAKS="https://wasmga.me/files/mindustry"

mkdir -p "$ASSETS/engine" "$ASSETS/paks"

fetch() { # url dest sha256
  local url="$1" dest="$2" want="$3" got
  if [ -f "$dest" ]; then
    got="$(sha256sum "$dest" | cut -d' ' -f1)"
    if [ "$got" = "$want" ]; then
      echo "ok       $dest"
      return 0
    fi
    echo "stale    $dest (checksum mismatch, downloading again)"
  fi
  echo "download $url"
  curl -fsSL --retry 3 --retry-delay 2 -o "$dest.part" "$url"
  got="$(sha256sum "$dest.part" | cut -d' ' -f1)"
  if [ "$got" != "$want" ]; then
    rm -f "$dest.part"
    echo "ERROR: checksum mismatch for $url" >&2
    echo "  expected $want" >&2
    echo "  got      $got" >&2
    exit 1
  fi
  mv "$dest.part" "$dest"
  echo "saved    $dest"
}

fetch "$BASE_ENGINE/mindustry.js"      "$ASSETS/engine/mindustry.js"      4fac73693876816f3c7ce79ab460ab89be3481460b42ac9ae3bc08aa05c1a3c1
fetch "$BASE_ENGINE/arc-natives.js"    "$ASSETS/engine/arc-natives.js"    d00f2075d28b4ec06381605d552a7acce6c18f444aa950a942aa606c61712a73
fetch "$BASE_ENGINE/arc-natives.wasm"  "$ASSETS/engine/arc-natives.wasm"  8a7e55c70cf20297e1e2fe3ac0a4e32a82957f9a655d7237af9997c871aa7646
fetch "$BASE_ENGINE/mindustry-host.js" "$ASSETS/engine/mindustry-host.js" 5b06844c396e1488a3eb341d118b76c3bb7e08d8a6e22d75a7416a99f3c7e4b9
fetch "$BASE_PAKS/core-c04333465307.pak"  "$ASSETS/paks/mindustry-core.pak"  c043334653075fe20d335c7929071e47d6e7aba3f6075fe05362bdd48fa58fa0
fetch "$BASE_PAKS/music-aa4b839e1b64.pak" "$ASSETS/paks/mindustry-music.pak" aa4b839e1b64c43ee7283e8b6745922af5a507c6b1ac5fe4663be5e0334d17d4

echo "Runtime is ready in $ASSETS"
