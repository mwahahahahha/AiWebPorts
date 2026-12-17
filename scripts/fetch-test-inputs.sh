#!/usr/bin/env bash
# Fetch the upstream binwalk test inputs at the pinned commit used for the port.
# Usage: scripts/fetch-test-inputs.sh [destination-dir]   (default: upstream/)
set -euo pipefail

DEST="${1:-upstream}"
COMMIT="26713972e3f9f52dc37d4a421c4554b0bd9e82ef"
URL="https://github.com/ReFirmLabs/binwalk/archive/${COMMIT}.tar.gz"

mkdir -p "${DEST}"
curl -fsSL "${URL}" | tar -xz --strip-components=1 -C "${DEST}"
echo "Fetched upstream binwalk ${COMMIT} into ${DEST}"
