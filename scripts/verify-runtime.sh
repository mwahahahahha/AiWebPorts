#!/usr/bin/env bash
# Verifies the static site's runtime files and checksums without downloading anything.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE="$ROOT/site"

check() { # path sha256
  local file="$SITE/$1" want="$2" got
  if [ ! -f "$file" ]; then
    echo "MISSING  $1" >&2
    exit 1
  fi
  got="$(sha256sum "$file" | cut -d' ' -f1)"
  if [ "$got" != "$want" ]; then
    echo "MISMATCH $1" >&2
    echo "  expected $want" >&2
    echo "  got      $got" >&2
    exit 1
  fi
  printf 'ok  %-34s %10s bytes\n' "$1" "$(stat -c%s "$file")"
}

check assets/engine/mindustry.js      8109d0772827368c83fe8b933fd180499d62f9f881e6a69b2834e8b44a040b90
check assets/engine/arc-natives.js    d00f2075d28b4ec06381605d552a7acce6c18f444aa950a942aa606c61712a73
check assets/engine/arc-natives.wasm  8a7e55c70cf20297e1e2fe3ac0a4e32a82957f9a655d7237af9997c871aa7646
check assets/engine/mindustry-host.js 5b06844c396e1488a3eb341d118b76c3bb7e08d8a6e22d75a7416a99f3c7e4b9
check assets/paks/mindustry-core.pak  c1957ec5f25dbd4cc38d018b83c3ed3875476a9df487b978e3c94152503a12f5
check assets/paks/mindustry-music.pak aa4b839e1b64c43ee7283e8b6745922af5a507c6b1ac5fe4663be5e0334d17d4

for f in index.html about.html styles.css app.js sw.js manifest.webmanifest LICENSE NOTICE.md ASSET-LICENSES.md README.md TESTING.md COMPATIBILITY.md; do
  if [ ! -f "$SITE/$f" ]; then
    echo "MISSING  $f" >&2
    exit 1
  fi
done
echo "All runtime files and page files are present."
