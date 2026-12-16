#!/usr/bin/env python3
"""Stage a trimmed Ghidra runtime tree for the browser port.

Copies the unmodified Ghidra modules that are useful in a browser into an output
directory. Native executables (os/ directories) and very large optional data
(typeinfo/golang, symbols) are left out to keep the static download small.
All copied files come from the official Ghidra release archive.
"""
import argparse
import shutil
import sys
from pathlib import Path

# All framework modules and the release configuration are required.
FRAMEWORK = [
    "DB", "Docking", "Emulation", "FileSystem", "Generic", "Graph", "Gui",
    "Help", "Project", "Pty", "SoftwareModeling", "Utility",
]

# Features kept in the browser edition. Dropped: BSim*, FunctionID, GhidraServer,
# PyGhidra, GnuDemangler, SystemEmulation, SourceCodeLookup, GhidraGo and Debug/*
# (see docs/limitations.md for why).
FEATURES = [
    "Base", "BytePatterns", "ByteViewer", "CodeCompare", "DataGraph",
    "Decompiler", "DecompilerDependent", "FunctionGraph",
    "FunctionGraphDecompilerExtension", "GraphFunctionCalls", "GraphServices",
    "MicrosoftCodeAnalyzer", "MicrosoftDemangler", "MicrosoftDmang",
    "Objective-C", "PDB", "ProgramDiff", "ProgramGraph", "Recognizers", "Rust",
    "Sarif", "Swift", "VersionTracking", "WildcardAssembler", "DebugUtils",
]

# Processors kept for binary loading. Ghidra 12.2 ships 30+ processors; the
# browser edition keeps the mainstream architectures to limit HTTP requests.
PROCESSORS = {
    "web": ["x86", "ARM", "AARCH64", "MIPS", "PowerPC", "RISCV", "JVM", "Dalvik"],
    "full": None,  # None = every processor directory in the release
}

# Large data directories that are not needed for startup or core analysis.
SKIP_DATA = {
    "Features/Base/data/typeinfo/golang",
    "Features/Base/data/symbols",
}

SKIP_DIR_NAMES = {"os", ".git"}


def copy_tree(src_root: Path, dst_root: Path, rel: str, skip_data: set[str]) -> None:
    src = src_root / rel
    dst = dst_root / rel
    if not src.exists():
        raise SystemExit(f"missing Ghidra path: {src}")
    if src.is_file():
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        return

    def ignore(dirpath: str, names: list[str]) -> set[str]:
        d = Path(dirpath)
        ignored: set[str] = set()
        for name in names:
            p = d / name
            relp = p.relative_to(src_root).as_posix()
            if p.is_dir() and (name in SKIP_DIR_NAMES or relp in skip_data):
                ignored.add(name)
            elif name.endswith("-src.zip") or name == ".dbDirLock":
                ignored.add(name)
        return ignored

    shutil.copytree(src, dst, ignore=ignore, dirs_exist_ok=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("release_ghidra", type=Path, help="path to ghidra_<ver>_PUBLIC/Ghidra")
    ap.add_argument("out_ghidra", type=Path, help="destination Ghidra directory")
    ap.add_argument("--profile", choices=["web", "full"], default="web")
    ap.add_argument("--clean", action="store_true", help="delete destination first")
    args = ap.parse_args()

    src_root = args.release_ghidra.resolve()
    dst_root = args.out_ghidra.resolve()
    if dst_root.exists() and args.clean:
        shutil.rmtree(dst_root)
    dst_root.mkdir(parents=True, exist_ok=True)

    plain = [
        "application.properties",
        "Configurations",
        "patch",
        "Framework",
        "Extensions",
    ]
    for rel in plain:
        if (src_root / rel).exists():
            copy_tree(src_root, dst_root, rel, SKIP_DATA)
    (dst_root / "Extensions").mkdir(exist_ok=True)

    for feat in FEATURES:
        copy_tree(src_root, dst_root, f"Features/{feat}", SKIP_DATA)

    procs = PROCESSORS[args.profile]
    if procs is None:
        procs = sorted(p.name for p in (src_root / "Processors").iterdir() if p.is_dir())
    for proc in procs:
        copy_tree(src_root, dst_root, f"Processors/{proc}", SKIP_DATA)

    # Remove nested data we do not ship (in case an excluded path was copied).
    for rel in SKIP_DATA:
        p = dst_root / rel
        if p.exists():
            shutil.rmtree(p)

    total = sum(f.stat().st_size for f in dst_root.rglob("*") if f.is_file())
    count = sum(1 for _ in dst_root.rglob("*") if _.is_file())
    print(f"staged {count} files, {total / 1048576:.1f} MiB -> {dst_root}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
