#!/usr/bin/env python3
"""Generate CheerpJ /app directory indexes for static hosting.

CheerpJ's read-only HTTP filesystem lists directories by fetching
`<dir>/index.list` (one entry per line). Java's File.isDirectory() is detected
from an HTTP redirect to a URL ending in `/`; static hosts only redirect when
the directory has an index.html. So for every directory we write:

  * index.list  - sorted plain names, excluding the generated helper files.
  * index.html  - an empty marker file (existing ones are left alone).

Usage: generate_indexes.py <runtime-root> [--skip-top]
"""
import argparse
import sys
from pathlib import Path

HELPERS = {"index.list", "index.html"}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("root", type=Path)
    ap.add_argument("--skip-top", action="store_true", help="do not touch files directly in root")
    args = ap.parse_args()
    root = args.root.resolve()
    if not root.is_dir():
        raise SystemExit(f"not a directory: {root}")

    dirs = 0
    entries = 0
    for d in sorted([p for p in root.rglob("*") if p.is_dir()] + [root]):
        if args.skip_top and d == root:
            continue
        names = sorted(
            p.name for p in d.iterdir()
            if p.name not in HELPERS and not p.name.startswith(".db")
        )
        (d / "index.list").write_text("".join(n + "\n" for n in names), encoding="utf-8")
        marker = d / "index.html"
        if not marker.exists():
            marker.write_bytes(b"")
        dirs += 1
        entries += len(names)
    print(f"indexes: {dirs} directories, {entries} entries under {root}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
