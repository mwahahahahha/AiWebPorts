#!/usr/bin/env python3
"""Package web/ for the Freebuff Sites deployment.

Copies the static site to site/assets and splits ghidra-web.jar into parts
smaller than 25 MiB (the static asset per-file limit). site/worker.js rejoins
the parts at /ghidra-web.jar, including HTTP Range (206) support.

Usage: scripts/package_site.py [--web web] [--site site] [--chunk-mib 20]
"""
import argparse
import json
import os
import shutil
import sys
from pathlib import Path

MAX_CHUNK_MIB = 24


def ignore_hidden(dirpath: str, names: list[str]) -> set[str]:
    """Sites accepts only public build output: skip dotfiles and symlinks."""
    ignored = set()
    for name in names:
        p = Path(dirpath) / name
        if name.startswith(".") or p.is_symlink():
            ignored.add(name)
    return ignored


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    ap = argparse.ArgumentParser()
    ap.add_argument("--web", type=Path, default=root / "web")
    ap.add_argument("--site", type=Path, default=root / "site")
    ap.add_argument("--chunk-mib", type=int, default=20)
    args = ap.parse_args()

    if args.chunk_mib < 1 or args.chunk_mib > MAX_CHUNK_MIB:
        raise SystemExit(f"--chunk-mib must be between 1 and {MAX_CHUNK_MIB}")
    web = args.web.resolve()
    out = (args.site / "assets").resolve()
    jar = web / "ghidra-web.jar"
    if not jar.is_file() or not (web / "index.html").is_file():
        raise SystemExit(f"missing built site in {web}; run scripts/build.sh first")

    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    for entry in sorted(web.iterdir()):
        if entry.name == "ghidra-web.jar" or entry.name.startswith(".") or entry.is_symlink():
            continue
        dst = out / entry.name
        if entry.is_dir():
            shutil.copytree(entry, dst, ignore=ignore_hidden)
        else:
            shutil.copy2(entry, dst)

    chunk = args.chunk_mib * 1024 * 1024
    parts = []
    offset = 0
    total = jar.stat().st_size
    index = 0
    with jar.open("rb") as src:
        while True:
            data = src.read(chunk)
            if not data:
                break
            name = f"ghidra-web.jar.part{index}"
            (out / name).write_bytes(data)
            parts.append({"path": "/" + name, "offset": offset, "size": len(data)})
            offset += len(data)
            index += 1
    if offset != total or not parts:
        raise SystemExit(f"JAR split failed: wrote {offset} of {total} bytes")
    meta = {
        "size": total,
        "contentType": "application/java-archive",
        "parts": parts,
    }
    (out / "ghidra-web.jar.parts.json").write_text(
        json.dumps(meta, indent=2) + "\n", encoding="utf-8"
    )

    files = [p for p in out.rglob("*") if p.is_file()]
    size = sum(p.stat().st_size for p in files)
    biggest = max(p.stat().st_size for p in files)
    print(
        f"packaged {len(files)} files, {size / 1048576:.1f} MiB "
        f"({len(parts)} JAR parts, largest file {biggest / 1048576:.1f} MiB) -> {out}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
