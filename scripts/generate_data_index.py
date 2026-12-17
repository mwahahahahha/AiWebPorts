#!/usr/bin/env python3
"""Generate the browser data-file index used by the launcher's GModule drop-in.

Ghidra's GModule.accumulateDataFilesByExtension() walks every module's data/
directory and calls isDirectory() for every entry. On CheerpJ's HTTP file system
each check is one HTTP request, so one extension lookup (for example
.theme.properties during startup) costs hundreds of sequential requests.

This script writes <ghidra-root>/web-data-index.txt, a static list of every file
under each module's data/ directory, filtered the same way GModule filters its
directory walk (excluded directory names, Module.manifest data search ignore
directories and ._ resource fork files). The replacement GModule class in
launcher/src/ghidra/framework/GModule.java reads this file once.

Format (tab separated):
  # ghidra-web data index v1
  M<TAB><module path relative to the Ghidra root>
  F<TAB><module path><TAB><file path relative to the module's data directory>
"""
import argparse
import sys
from pathlib import Path

# Must match GModule.EXCLUDED_DIRECTORY_NAMES.
EXCLUDED_DIR_NAMES = {
    ".svn", "bin", "classes", "developer_scripts", "ghidra_scripts",
    "help", "os", "resources", "src", "test",
}

# CheerpJ helpers and this package's own metadata are not Ghidra data files.
HELPERS = {"index.list", "index.html"}


def module_ignore_dirs(module_dir: Path) -> set[str]:
    ignore: set[str] = set()
    manifest = module_dir / "Module.manifest"
    if manifest.is_file():
        for line in manifest.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if line.startswith("DATA SEARCH IGNORE DIR:"):
                name = line.split(":", 1)[1].strip()
                if name:
                    ignore.add(name)
    return ignore


def collect_files(data_dir: Path, ignore_names: set[str]) -> list[str]:
    files: list[str] = []

    def walk(directory: Path, rel: str) -> None:
        for child in sorted(directory.iterdir(), key=lambda p: p.name):
            if child.is_dir():
                if child.name in EXCLUDED_DIR_NAMES or child.name in ignore_names:
                    continue
                walk(child, rel + child.name + "/")
            elif child.is_file():
                if child.name.startswith("._") or child.name in HELPERS:
                    continue
                files.append(rel + child.name)

    walk(data_dir, "")
    return files


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("ghidra_dir", type=Path, help="staged Ghidra runtime directory")
    args = ap.parse_args()
    root = args.ghidra_dir.resolve()
    if not root.is_dir():
        raise SystemExit(f"not a directory: {root}")

    modules = sorted(p.parent for p in root.rglob("Module.manifest"))
    lines = ["# ghidra-web data index v1"]
    count = 0
    for module_dir in modules:
        rel = module_dir.relative_to(root).as_posix()
        lines.append(f"M\t{rel}")
        data_dir = module_dir / "data"
        if not data_dir.is_dir():
            continue
        for file_rel in collect_files(data_dir, module_ignore_dirs(module_dir)):
            lines.append(f"F\t{rel}\t{file_rel}")
            count += 1

    out = root / "web-data-index.txt"
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"data index: {len(modules)} modules, {count} data files -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
