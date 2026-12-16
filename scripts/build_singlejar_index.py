#!/usr/bin/env python3
"""Generate single-JAR mode lookup files for the browser edition.

Ghidra's ClassSearcher normally opens every class-path JAR with java.util.jar.JarFile
and enumerates all entries. Under CheerpJ that means downloading the whole fat JAR
again over HTTP Range requests (and it stalled in our tests). Ghidra's own
single-JAR mode (GhidraJarBuilder) instead reads two generated files:

  * EXTENSION_POINT_CLASSES - extension-point class names, one per line
  * classModuleTree         - "class/path.class ModuleName" lines, trimmed so a
                              shared directory maps to "null"

This script reproduces the same files from the staged module JARs, following
ghidra.util.GhidraJarBuilder.
"""
import argparse
import re
import sys
import zipfile
from pathlib import Path


class Node:
    __slots__ = ("name", "parent", "children", "module")

    def __init__(self, name: str, parent=None):
        self.name = name
        self.parent = parent
        self.children: dict[str, "Node"] | None = None
        self.module: str | None = None

    def child(self, name: str) -> "Node":
        if self.children is None:
            self.children = {}
        node = self.children.get(name)
        if node is None:
            node = Node(name, self)
            self.children[name] = node
        return node

    def path(self) -> str:
        parts = []
        n = self
        while n.parent is not None:
            parts.append(n.name)
            n = n.parent
        return "/".join(reversed(parts))

    def trim(self) -> str | None:
        if self.module is not None:
            return self.module
        if self.children is None:
            return None
        modules = {c.trim() for c in self.children.values()}
        if len(modules) == 1:
            only = next(iter(modules))
            if only is not None:
                self.module = only
                self.children = None
        return self.module

    def save(self, out: list[str]) -> None:
        if self.children is not None:
            for c in self.children.values():
                c.save(out)
                out.append(f"{c.path()} {c.module if c.module is not None else 'null'}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("ghidra_dir", type=Path, help="staged Ghidra runtime directory")
    ap.add_argument("out_jar", type=Path, help="fat JAR whose entries are indexed (not modified)")
    args = ap.parse_args()
    ghidra = args.ghidra_dir.resolve()
    out_jar = args.out_jar.resolve()

    # 1. Collect extension-point suffixes from every module's data/ExtensionPoint.manifest.
    suffixes: list[str] = []
    for manifest in sorted(ghidra.glob("*/*/data/ExtensionPoint.manifest")):
        for line in manifest.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if line and line not in suffixes:
                suffixes.append(line)
    # ClassSearcher puts shorter suffixes first when they overlap? It iterates a HashSet,
    # and relies on regex alternation; sort by length ascending to give short suffixes priority.
    suffixes.sort(key=len)
    ep_re = re.compile(r".*(" + "|".join(suffixes) + r")\.class")

    # 2. Build the module tree from module JARs (owner module = directory name).
    root = Node("")
    ext_classes: set[str] = set()
    processed = 0
    for base in ("Configurations", "Framework", "Features", "Processors"):
        broot = ghidra / base
        if not broot.exists():
            continue
        for module_dir in sorted(p for p in broot.iterdir() if p.is_dir()):
            module = module_dir.name
            for jar in sorted((module_dir / "lib").glob("*.jar")) if (module_dir / "lib").exists() else []:
                with zipfile.ZipFile(jar) as z:
                    for name in z.namelist():
                        if not name.endswith(".class") or name.endswith("module-info.class"):
                            continue
                        node = root
                        for part in name.split("/"):
                            node = node.child(part)
                        node.module = module
                        if ep_re.fullmatch(name) and "$" not in name:
                            cls = name[:-6].replace("/", ".")
                            simple = cls.rsplit(".", 1)[-1]
                            if not simple.endswith("Test"):
                                ext_classes.add(cls)
                processed += 1

    root.trim()
    lines: list[str] = []
    root.save(lines)
    # Root children have module maybe collapsed; save() skips root itself.
    tree_text = "\n".join(lines) + ("\n" if lines else "")
    (ghidra / "classModuleTree").write_text(tree_text, encoding="utf-8")
    ep_text = "\n".join(sorted(ext_classes)) + ("\n" if ext_classes else "")
    (ghidra / "EXTENSION_POINT_CLASSES").write_text(ep_text, encoding="utf-8")

    # 3. Embed both lookup files into the fat JAR under _Root/Ghidra/ (the location
    #    Ghidra's single-JAR layout uses) as well as the staged Ghidra directory.
    tmp = out_jar.with_suffix(".jar.tmp")
    if tmp.exists():
        tmp.unlink()
    with zipfile.ZipFile(out_jar) as zin, zipfile.ZipFile(tmp, "w", allowZip64=True) as zout:
        names = set(zin.namelist())
        for info in zin.infolist():
            if info.filename in ("_Root/Ghidra/classModuleTree", "_Root/Ghidra/EXTENSION_POINT_CLASSES"):
                continue
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = info.external_attr
            zout.writestr(zi, zin.read(info), compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
        for rel, data in (("classModuleTree", tree_text), ("EXTENSION_POINT_CLASSES", ep_text)):
            zout.writestr("_Root/Ghidra/" + rel, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
    tmp.replace(out_jar)
    print(f"single-jar index: {processed} module jars, {len(suffixes)} extension suffixes, "
          f"{len(ext_classes)} extension-point classes, {len(lines)} module-tree lines")
    return 0


if __name__ == "__main__":
    sys.exit(main())
