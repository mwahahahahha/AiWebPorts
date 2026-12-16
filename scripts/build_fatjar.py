#!/usr/bin/env python3
"""Build a single fat JAR from the modules in a staged Ghidra runtime tree.

CheerpJ's /app HTTP filesystem makes every class-path JAR entry a separate
network resource. A single fat JAR keeps startup to one file. Module JARs are
copied unmodified except for signature files and module-info.class; META-INF
service files are merged as required by ServiceLoader.
"""
import argparse
import shutil
import sys
import zipfile
from pathlib import Path

MANIFEST = """Manifest-Version: 1.0\r
Main-Class: web.GhidraWebLauncher\r
Multi-Release: true\r
\r
"""

SERVICE_PREFIX = "META-INF/services/"
SKIP_PREFIXES = ("META-INF/services/",)
SKIP_ENTRIES = {"META-INF/MANIFEST.MF"}
SKIP_SUFFIXES = (".SF", ".RSA", ".DSA", ".EC")


def should_skip(name: str) -> bool:
    if name in SKIP_ENTRIES or name == "module-info.class" or name.endswith("/module-info.class"):
        return True
    upper = name.upper()
    if upper.startswith("META-INF/") and upper.endswith(SKIP_SUFFIXES) and "/" not in name[9:]:
        return True
    if upper.startswith("META-INF/") and ("/SIG-" in upper):
        return True
    return False


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("ghidra_dir", type=Path, help="staged Ghidra runtime directory")
    ap.add_argument("launcher_jar", type=Path, help="compiled browser launcher JAR")
    ap.add_argument("out_jar", type=Path)
    ap.add_argument("--exclude", action="append", default=[], help="relative module dir to skip")
    args = ap.parse_args()

    ghidra = args.ghidra_dir.resolve()
    excluded = set(args.exclude)
    # Include Utility.jar too: GhidraLauncher normally loads it through the JVM
    # system class loader, which CheerpJ cannot replace, so its classes must be
    # in the fat JAR (ghidra.GhidraApplicationLayout lives there).
    jars: list[Path] = []
    for base in ["Configurations", "Framework", "Features", "Processors"]:
        root = ghidra / base
        if not root.exists():
            continue
        for jar in sorted(root.glob("*/lib/*.jar")):
            rel = jar.relative_to(ghidra).as_posix()
            if any(rel == e or rel.startswith(e.rstrip("/") + "/") for e in excluded):
                continue
            jars.append(jar)

    if not jars:
        raise SystemExit(f"no module jars found under {ghidra}")

    args.out_jar.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.out_jar.with_suffix(".jar.tmp")
    if tmp.exists():
        tmp.unlink()

    seen: set[str] = set()
    services: dict[str, list[bytes]] = {}
    skipped = 0

    with zipfile.ZipFile(tmp, "w", allowZip64=True) as out:
        out.writestr("META-INF/MANIFEST.MF", MANIFEST)
        for jar in [args.launcher_jar.resolve(), *jars]:
            with zipfile.ZipFile(jar) as z:
                for info in z.infolist():
                    name = info.filename
                    if info.is_dir() or should_skip(name):
                        continue
                    data = z.read(info)
                    if name.startswith(SERVICE_PREFIX):
                        services.setdefault(name, []).append(data)
                        continue
                    if name in seen:
                        skipped += 1
                        continue
                    seen.add(name)
                    # Preserve original compression type (mostly DEFLATE).
                    zi = zipfile.ZipInfo(name, date_time=info.date_time)
                    zi.compress_type = zipfile.ZIP_DEFLATED
                    zi.external_attr = info.external_attr
                    out.writestr(zi, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
        for name, parts in sorted(services.items()):
            merged = b"\n".join(p.rstrip(b"\n") for p in parts) + b"\n"
            out.writestr(name, merged, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)

    tmp.replace(args.out_jar)
    size = args.out_jar.stat().st_size
    with zipfile.ZipFile(args.out_jar) as z:
        entries = len(z.infolist())
    print(f"fat jar: {entries} entries, {size / 1048576:.1f} MiB, {len(jars)} module jars, {len(services)} service files, {skipped} duplicate entries skipped -> {args.out_jar}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
