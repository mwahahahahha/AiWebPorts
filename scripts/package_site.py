#!/usr/bin/env python3
"""Package web/ and docs/ for the Freebuff Sites deployment.

Copies the static site to site/assets, checks the 25 MiB per-file limit and
verifies that the wheel manifest matches the wheel files on disk.

Usage: scripts/package_site.py [--web web] [--site site] [--docs docs]
"""
import argparse
import json
import os
import shutil
import sys
import tarfile
from pathlib import Path

MAX_FILE_MIB = 25
MAX_FILE_BYTES = MAX_FILE_MIB * 1024 * 1024

# Text files copied into the source archive served at /source/angr-web-port-source.tar.gz.
# The GitHub Actions sync workflow downloads this archive into the `angr` branch, so the
# branch is a byte-for-byte copy of the sources that produced the deployed site.
TEXT_SUFFIXES = {
    ".md", ".txt", ".py", ".js", ".mjs", ".json", ".css", ".html", ".sh", ".yml", ".yaml", ".c",
}
TEXT_NAMES = {".gitignore"}


def source_files(root: Path):
    """List text source files outside generated/vendor directories."""
    skip_dirs = {".git", "build", "node_modules", "__pycache__"}
    out = []
    for dirpath, dirnames, filenames in os.walk(root):
        d = Path(dirpath)
        rel_dir = d.relative_to(root)
        dirnames[:] = [
            n for n in dirnames
            if n not in skip_dirs and not (d / n).is_symlink() and not (len(rel_dir.parts) == 1 and rel_dir.parts[0] == "site" and n == "assets")
        ]
        if rel_dir.parts[:2] == ("site", "assets"):
            continue
        for name in filenames:
            p = d / name
            if p.is_symlink():
                continue
            rel = p.relative_to(root).as_posix()
            if rel.startswith("site/assets/") or rel == "web/samples/crackme":
                continue
            if p.suffix.lower() in TEXT_SUFFIXES or name in TEXT_NAMES:
                out.append((p, rel))
    return sorted(out, key=lambda item: item[1])


def write_source_archive(root: Path, out: Path) -> tuple[int, int]:
    """Write text sources to out/source/angr-web-port-source.tar.gz; return (count, bytes)."""
    archive_dir = out / "source"
    archive_dir.mkdir(parents=True, exist_ok=True)
    archive = archive_dir / "angr-web-port-source.tar.gz"
    items = source_files(root)
    with tarfile.open(archive, "w:gz") as tf:
        for p, rel in items:
            info = tf.gettarinfo(str(p), arcname=rel)
            info.uid = 0
            info.gid = 0
            info.uname = ""
            info.gname = ""
            with p.open("rb") as fh:
                tf.addfile(info, fh)
    return len(items), archive.stat().st_size


def ignore_generated(dirpath: str, names: list[str]) -> set[str]:
    """Sites accepts only public build output: skip dotfiles, caches and symlinks."""
    ignored = set()
    for name in names:
        p = Path(dirpath) / name
        if name.startswith(".") or name == "__pycache__" or name.endswith(".pyc") or p.is_symlink():
            ignored.add(name)
    return ignored


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    ap = argparse.ArgumentParser()
    ap.add_argument("--web", type=Path, default=root / "web")
    ap.add_argument("--site", type=Path, default=root / "site")
    ap.add_argument("--docs", type=Path, default=root / "docs")
    args = ap.parse_args()

    web = args.web.resolve()
    docs = args.docs.resolve()
    out = (args.site / "assets").resolve()
    if not (web / "index.html").is_file():
        raise SystemExit(f"missing {web / 'index.html'}")
    manifest_path = web / "wheels" / "packages.json"
    if not manifest_path.is_file():
        raise SystemExit(f"missing {manifest_path}; run scripts/build_python_wheels.py first")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    wheel_names = manifest.get("wheels") or []
    if not wheel_names:
        raise SystemExit("wheels/packages.json lists no wheels")
    missing = [w for w in wheel_names if not (web / "wheels" / w).is_file()]
    if missing:
        raise SystemExit("missing wheels listed in packages.json: " + ", ".join(missing))
    extra = sorted(p.name for p in (web / "wheels").glob("*.whl") if p.name not in set(wheel_names))
    if extra:
        raise SystemExit("wheels not listed in packages.json: " + ", ".join(extra))

    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    for entry in sorted(web.iterdir()):
        if entry.name.startswith(".") or entry.is_symlink():
            continue
        dst = out / entry.name
        if entry.is_dir():
            shutil.copytree(entry, dst, ignore=ignore_generated)
        else:
            shutil.copy2(entry, dst)

    # Reports and screenshots are served under /docs/ so the deployed site and the
    # GitHub branch can carry the same documentation assets.
    if docs.is_dir():
        shutil.copytree(docs, out / "docs", ignore=ignore_generated)

    src_count, src_bytes = write_source_archive(root, out)

    files = [p for p in out.rglob("*") if p.is_file()]
    if not files:
        raise SystemExit("nothing packaged")
    biggest = max(files, key=lambda p: p.stat().st_size)
    too_big = [p for p in files if p.stat().st_size >= MAX_FILE_BYTES]
    if too_big:
        names = ", ".join(f"{p.relative_to(out)} ({p.stat().st_size / 1048576:.1f} MiB)" for p in too_big)
        raise SystemExit(f"files exceed the {MAX_FILE_MIB} MiB static asset limit: {names}")
    total = sum(p.stat().st_size for p in files)
    print(
        f"packaged {len(files)} files, {total / 1048576:.1f} MiB, "
        f"largest {biggest.relative_to(out)} ({biggest.stat().st_size / 1048576:.1f} MiB) -> {out}"
    )
    print(f"wheels: {len(wheel_names)} ({manifest.get('totalBytes', 0) / 1048576:.1f} MiB)")
    print(f"source archive: {src_count} text files, {src_bytes / 1024:.1f} KiB -> source/angr-web-port-source.tar.gz")
    return 0


if __name__ == "__main__":
    sys.exit(main())
