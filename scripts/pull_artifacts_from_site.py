#!/usr/bin/env python3
"""Materialize prebuilt binary artifacts into the repository from the deployed site.

The browser build contains binary files that are produced by the build pipeline
and published with the Freebuff Sites deployment:

  * web/wheels/*.whl + web/wheels/packages.json   (37 Python wheels, ~24 MB)
  * web/assets/**                                (original angr images + fonts)
  * web/samples/crackme                          (compiled sample ELF)
  * docs/screenshots/*.png                       (browser test screenshots)

Text sources, scripts and reports are committed directly to the repository.
This script downloads the binary outputs from SITE_URL so the branch is
self-contained.  It is used by .github/workflows/sync-artifacts.yml, but runs
locally as well:

    SITE_URL=https://angr-9-2-99-web-port-kukctc-preview.freebuff.site \\
        python3 scripts/pull_artifacts_from_site.py
"""
import json
import os
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = os.environ.get("SITE_URL", "").rstrip("/")

ASSET_FILES = [
    "angr.png",
    "angr-splash.png",
    "angr.ico",
    "angr_16x16.png",
    "angr_32x32.png",
    "angr_48x48.png",
    "angr_64x64.png",
    "angr_256x256.png",
    "angr_512x512.png",
    "run-icon.svg",
    "fonts/SourceCodePro-Bold.ttf",
    "fonts/SourceCodePro-Italic.ttf",
    "fonts/SourceCodePro-Medium.ttf",
    "fonts/SourceCodePro-Regular.ttf",
    "licenses/LICENSE-angr.txt",
    "licenses/LICENSE-angr-management.txt",
    "licenses/LICENSE-SourceCodePro.txt",
]

SCREENSHOTS = [
    "disassembly.png",
    "disassembly-mobile.png",
    "decompiler.png",
    "hex.png",
    "strings.png",
    "callgraph.png",
    "callgraph-large.png",
    "symexec-form.png",
    "symexec.png",
    "console.png",
    "load-true.png",
    "site-live.png",
    "site-live-symexec.png",
]


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "angr-web-port-artifact-sync"})
    with urllib.request.urlopen(req, timeout=120) as res:
        if res.status != 200:
            raise RuntimeError(f"HTTP {res.status} for {url}")
        return res.read()


def save(rel: str, data: bytes) -> None:
    if not data:
        raise RuntimeError(f"empty download for {rel}")
    dst = ROOT / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(data)


def main() -> int:
    if not SITE:
        raise SystemExit("SITE_URL is not set")
    if not SITE.startswith("https://"):
        raise SystemExit("SITE_URL must be an https:// URL")

    manifest = json.loads(fetch(f"{SITE}/wheels/packages.json").decode("utf-8"))
    wheels = manifest.get("wheels") or []
    if not wheels:
        raise SystemExit("packages.json lists no wheels")
    save("web/wheels/packages.json", json.dumps(manifest, indent=2).encode("utf-8") + b"\n")

    total = 0
    for name in wheels:
        data = fetch(f"{SITE}/wheels/{name}")
        save(f"web/wheels/{name}", data)
        total += len(data)
    print(f"wheels: {len(wheels)} files, {total / 1048576:.1f} MiB")

    for rel in ASSET_FILES:
        save(f"web/assets/{rel}", fetch(f"{SITE}/assets/{rel}"))
    print(f"assets: {len(ASSET_FILES)} files")

    sample = fetch(f"{SITE}/samples/crackme")
    save("web/samples/crackme", sample)
    sample_path = ROOT / "web/samples/crackme"
    sample_path.chmod(0o755)
    print(f"sample: crackme ({len(sample)} bytes)")

    for name in SCREENSHOTS:
        try:
            save(f"docs/screenshots/{name}", fetch(f"{SITE}/docs/screenshots/{name}"))
        except Exception as err:  # a missing optional screenshot should not break the sync
            print(f"warning: screenshot {name} not downloaded: {err}", file=sys.stderr)
    print(f"screenshots: {len(SCREENSHOTS)} expected")
    return 0


if __name__ == "__main__":
    sys.exit(main())
