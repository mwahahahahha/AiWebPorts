#!/usr/bin/env python3
"""Assemble site/assets for the Freebuff Sites deployment.

Output layout (site/assets):
  index.html, app.js, worker.js, styles.css, favicon.svg, vendor/, wasm/, samples/  (from web/)
  docs/, licenses/                                                                 (Markdown + license texts)
  source/binwalk-web-port-source.tar.gz                                             (full port source)

The source archive is the canonical bundle that .github/workflows/sync-artifacts.yml
downloads to populate the binwalk branch of mwahahahahha/AiWebPorts.
"""
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "site" / "assets"


def copy_tree(src: Path, dst: Path) -> None:
    if src.exists():
        shutil.copytree(src, dst)


def main() -> None:
    if ASSETS.exists():
        shutil.rmtree(ASSETS)
    ASSETS.mkdir(parents=True)

    # Web app (static build output).
    for item in (ROOT / "web").iterdir():
        if item.is_dir():
            shutil.copytree(item, ASSETS / item.name)
        else:
            shutil.copy2(item, ASSETS / item.name)

    copy_tree(ROOT / "docs", ASSETS / "docs")
    copy_tree(ROOT / "licenses", ASSETS / "licenses")

    # Full source archive (branch contents), excluding generated/site files.
    source_dir = ASSETS / "source"
    source_dir.mkdir()
    archive = source_dir / "binwalk-web-port-source.tar.gz"
    excludes = [
        "./.git",
        "./site/assets",
        "./rust/target",
        "./node_modules",
        "__pycache__",
        "*.pyc",
    ]
    cmd = ["tar", "-czf", str(archive)]
    for pattern in excludes:
        cmd += ["--exclude", pattern]
    cmd += ["-C", str(ROOT), "."]
    subprocess.run(cmd, check=True)
    size = archive.stat().st_size
    print(f"Built site/assets ({size} B source archive) at {ASSETS}")


if __name__ == "__main__":
    sys.exit(main())
