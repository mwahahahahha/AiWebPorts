#!/usr/bin/env python3
"""Build the asset inventory for the Ghidra web port.

Scans the staged Ghidra runtime tree and writes:
  * <out_json>  - full per-file inventory (original name, format, location, type,
                  component, license, conversion requirement, target web format)
  * <out_md>    - human-readable summary tables for docs/asset-inventory.md
"""
import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

# extension -> (format, asset type, conversion requirement, target web format)
KINDS = {
    ".jar": ("JAR (Java bytecode + resources)", "Application code and embedded UI resources",
             "Merged unchanged into ghidra-web.jar (signatures/module-info stripped)", "Single fat JAR loaded by CheerpJ"),
    ".sla": ("Ghidra SLEIGH compiled language", "Processor language specification",
             "None (used unchanged)", "Original file read by Ghidra"),
    ".slaspec": ("SLEIGH source", "Processor language specification source",
                 "None (used unchanged)", "Original file read by Ghidra"),
    ".ldefs": ("Ghidra language definitions XML", "Processor language definitions",
               "None (used unchanged)", "Original file read by Ghidra"),
    ".pspec": ("Ghidra processor spec XML", "Processor register/address spec",
               "None (used unchanged)", "Original file read by Ghidra"),
    ".cspec": ("Ghidra compiler spec XML", "Calling convention spec",
               "None (used unchanged)", "Original file read by Ghidra"),
    ".dwarf": ("Ghidra DWARF register map XML", "Debug register mapping",
               "None (used unchanged)", "Original file read by Ghidra"),
    ".opinion": ("Ghidra opinion XML", "Analyzer opinion data",
                 "None (used unchanged)", "Original file read by Ghidra"),
    ".proto": ("Ghidra prototype data", "Function prototype definitions",
               "None (used unchanged)", "Original file read by Ghidra"),
    ".negg": ("Ghidra negative test data", "Processor test data",
              "None (used unchanged)", "Original file read by Ghidra"),
    ".tag": ("Ghidra tag data", "Processor test data",
             "None (used unchanged)", "Original file read by Ghidra"),
    ".idx": ("Ghidra manual index", "Processor manual index",
             "None (used unchanged)", "Original file read by Ghidra"),
    ".gdt": ("Ghidra data type archive", "Prebuilt data types (generic/win32/mac)",
             "None (used unchanged)", "Original file read by Ghidra"),
    ".gzf": ("Ghidra packed data", "Compressed data archive",
             "None (used unchanged)", "Original file read by Ghidra"),
    ".prf": ("Ghidra parser profile XML", "C/C++ parser profiles",
             "None (used unchanged)", "Original file read by Ghidra"),
    ".properties": ("Java properties", "Theme, configuration and localization data",
                    "None (used unchanged)", "Original file read by Ghidra"),
    ".xml": ("XML", "Configuration, metadata and data",
             "None (used unchanged)", "Original file read by Ghidra"),
    ".json": ("JSON", "Configuration and metadata",
              "None (used unchanged)", "Original file read by Ghidra"),
    ".manifest": ("Ghidra manifest text", "Module/extension point metadata",
                  "None (used unchanged)", "Original file read by Ghidra"),
    ".filter": ("Java serialization filter", "Security filter configuration",
                "None (used unchanged)", "Original file read by Ghidra"),
    ".html": ("HTML", "Help documentation",
              "None (used unchanged)", "Original file served to JavaHelp"),
    ".htm": ("HTML", "Help documentation",
             "None (used unchanged)", "Original file served to JavaHelp"),
    ".md": ("Markdown", "Documentation",
            "None (used unchanged)", "Original file served as text"),
    ".txt": ("Plain text", "License, readme and data files",
             "None (used unchanged)", "Original file read by Ghidra"),
    ".png": ("PNG image", "UI icons, toolbar images, splash and help images",
             "None (PNG is web-compatible; original bytes kept)", "Original PNG inside JAR / assets/"),
    ".gif": ("GIF image", "UI icons and help images",
             "None (GIF is web-compatible; original bytes kept)", "Original GIF inside JAR"),
    ".jpg": ("JPEG image", "Help images",
             "None (JPEG is web-compatible; original bytes kept)", "Original JPEG inside JAR"),
    ".svg": ("SVG image", "Vector icons",
             "None (SVG is web-compatible; original bytes kept)", "Original SVG inside JAR"),
    ".ico": ("ICO image", "Window icons",
             "None (used unchanged)", "Original ICO inside JAR"),
    ".ttf": ("TrueType font", "UI fonts (Lato, Liberation Mono, etc.)",
             "None (CheerpJ maps Java fonts to browser fonts)", "Original font inside JAR"),
    ".otf": ("OpenType font", "UI fonts",
             "None (CheerpJ maps Java fonts to browser fonts)", "Original font inside JAR"),
    ".map": ("Text data", "Language/help mapping data",
             "None (used unchanged)", "Original file read by Ghidra"),
    ".url": ("Text URL list", "Symbol server URL configuration",
             "None (used unchanged)", "Original file read by Ghidra"),
    ".pdburl": ("Text URL list", "PDB symbol server URLs",
                "None (used unchanged)", "Original file read by Ghidra"),
    ".debuginfod_urls": ("Text URL list", "Debuginfod server URLs",
                         "None (used unchanged)", "Original file read by Ghidra"),
    ".sinc": ("C++ source include", "Decompiler C++ source (reference/fallback WASM build material)",
              "None (kept as original source asset; not executed by CheerpJ)", "Original source file in runtime tree"),
    ".cc": ("C++ source", "Decompiler C++ source",
            "None (kept as original source asset; not executed by CheerpJ)", "Original source file in runtime tree"),
    ".hh": ("C++ header", "Decompiler C++ header",
            "None (kept as original source asset)", "Original source file in runtime tree"),
    ".h": ("C header", "Decompiler C header",
           "None (kept as original source asset)", "Original source file in runtime tree"),
    ".c": ("C source", "Decompiler/vendor C source",
           "None (kept as original source asset)", "Original source file in runtime tree"),
    ".cpp": ("C++ source", "Decompiler/processor C++ source",
             "None (kept as original source asset)", "Original source file in runtime tree"),
    ".java": ("Java source", "Ghidra script or source example",
              "None (source script; executed only if the user runs it as a Ghidra script)", "Original file read by Ghidra"),
    ".py": ("Python source", "Ghidra script",
            "None (source script; Python scripts need a Python interpreter, not available in browser)", "Original file read by Ghidra"),
    ".y": ("Yacc grammar", "SLEIGH grammar source",
           "None (original source asset)", "Original source file"),
    ".l": ("Lex source", "SLEIGH lexer source",
           "None (original source asset)", "Original source file"),
    ".lang": ("Language strings", "Localization/display strings",
              "None (used unchanged)", "Original file read by Ghidra"),
    ".sng": ("Sleigh new grammar", "Processor language source",
             "None (original source asset)", "Original file"),
    ".rxg": ("Regular expression grammar", "Tokenizer grammar",
             "None (used unchanged)", "Original file read by Ghidra"),
    ".dl": ("Text data", "Language/data definition list",
            "None (used unchanged)", "Original file read by Ghidra"),
    ".rs": ("Rust source", "Rust analyzer test/example source",
            "None (original source asset)", "Original file"),
    ".zip": ("ZIP archive", "Source archive / data bundle",
             "Not shipped in runtime tree (source archives skipped)", "N/A"),
    ".exe": ("Windows executable", "Native helper binary",
             "Not shipped (cannot execute in browser)", "N/A"),
    ".dll": ("Windows library", "Native helper library",
             "Not shipped (cannot execute in browser)", "N/A"),
    ".so": ("Linux shared object", "Native helper library",
            "Not shipped (cannot execute in browser)", "N/A"),
    ".dylib": ("macOS library", "Native helper library",
               "Not shipped (cannot execute in browser)", "N/A"),
}

EXCLUDED_UPSTREAM = [
    ("Ghidra/Features/FunctionID", "196 MB of prebuilt FID databases and analyzers; not needed for core GUI/disassembly and too large for a static site."),
    ("Ghidra/Features/BSim, BSimFeatureVisualizer, VersionTrackingBSim", "BSim server/client and PostgreSQL-backed features; no server in a static browser deployment."),
    ("Ghidra/Features/GhidraServer", "Server component; not usable in a browser."),
    ("Ghidra/Features/PyGhidra", "Python bridge requiring a native CPython runtime; not available in CheerpJ."),
    ("Ghidra/Features/GnuDemangler", "Native GNU demangler executable; cannot execute in CheerpJ."),
    ("Ghidra/Features/SystemEmulation, SourceCodeLookup, GhidraGo", "Optional features with native/desktop dependencies; excluded to reduce size."),
    ("Ghidra/Debug/*", "Debugger modules that depend on native debug agents (dbgeng, x64dbg, DAP, RMI trace); not usable in a browser."),
    ("Ghidra/Features/Base/data/typeinfo/golang", "103 MB of Go type archives; excluded to keep the download small. C/C++/Windows/macOS type archives are kept."),
    ("Ghidra/Features/Base/data/symbols", "28 MB of Windows import symbol lists; excluded to keep the download small."),
    ("Ghidra/Processors/* (other than x86, ARM, AARCH64, MIPS, PowerPC, RISCV, JVM, Dalvik)", "Other processor families (6502, 68000, 8051, Atari, etc.) excluded to limit startup HTTP requests; build with PROFILE=full to include all."),
    ("Ghidra/**/os/*", "Native executables and libraries (decompiler, demangler, PDB helper, 7-Zip). They cannot run under CheerpJ."),
    ("Ghidra/**/lib/*-src.zip", "Source archives shipped inside module lib directories; not needed at runtime."),
    ("docs/GhidraAPI_javadoc.zip, docs/ghidra_stubs", "Large API Javadoc archive and C header stubs; not needed for runtime help."),
]


def classify(ext: str):
    if ext in KINDS:
        return KINDS[ext]
    return ("Other", "Other resource", "None (used unchanged)", "Original file")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("ghidra_dir", type=Path)
    ap.add_argument("--out-json", type=Path, required=True)
    ap.add_argument("--out-md", type=Path, required=True)
    args = ap.parse_args()
    root = args.ghidra_dir.resolve()

    entries = []
    by_module = defaultdict(lambda: {"files": 0, "bytes": 0, "types": defaultdict(int)})
    by_ext = defaultdict(lambda: {"files": 0, "bytes": 0})

    for p in sorted(root.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(root).as_posix()
        parts = rel.split("/")
        if len(parts) >= 3 and parts[0] in ("Framework", "Features", "Processors", "Configurations"):
            module = f"{parts[0]}/{parts[1]}"
        elif parts[0] == "Extensions":
            module = "Extensions"
        else:
            module = "(root)"
        ext = p.suffix.lower()
        if p.name in ("LICENSE.txt", "Module.manifest", "README.md", "README.html"):
            ext = p.suffix.lower() or ".txt"
        fmt, atype, conv, target = classify(ext)
        if p.name == "index.list" or p.name == "index.html":
            fmt, atype, conv, target = ("CheerpJ directory index", "Generated directory listing / redirect marker",
                                        "Generated by scripts/generate_indexes.py", "Static text/HTML helper")
        if p.name in ("classModuleTree", "EXTENSION_POINT_CLASSES"):
            fmt, atype, conv, target = ("Ghidra single-JAR lookup file", "Generated class/module lookup",
                                        "Generated by scripts/build_singlejar_index.py", "Static text read by Ghidra")
        lic = "Apache-2.0 (Ghidra); third-party components listed in module LICENSE.txt and licenses/"
        if module == "Extensions":
            lic = "N/A (empty directory)"
        entries.append({
            "filename": p.name,
            "format": fmt,
            "location": f"Ghidra/{rel}",
            "asset_type": atype,
            "component": module,
            "license": lic,
            "conversion_requirement": conv,
            "target_web_format": target,
            "bytes": p.stat().st_size,
        })
        m = by_module[module]
        m["files"] += 1
        m["bytes"] += p.stat().st_size
        m["types"][atype] += 1
        e = by_ext[ext or "(none)"]
        e["files"] += 1
        e["bytes"] += p.stat().st_size

    args.out_json.parent.mkdir(parents=True, exist_ok=True)
    args.out_json.write_text(json.dumps({
        "generated_by": "scripts/asset_inventory.py",
        "source": "Ghidra 12.2 PUBLIC release (ghidra_12.2_PUBLIC_20261016.zip)",
        "root": "web/Ghidra",
        "total_files": len(entries),
        "total_bytes": sum(e["bytes"] for e in entries),
        "excluded_upstream_assets": [{"path": p, "reason": r} for p, r in EXCLUDED_UPSTREAM],
        "files": entries,
    }, indent=1) + "\n", encoding="utf-8")

    lines = []
    lines.append("# Asset inventory\n")
    lines.append("Generated by `scripts/asset_inventory.py` from the staged runtime tree. "
                 "The full per-file inventory is in [`web/assets/asset-manifest.json`](../web/assets/asset-manifest.json).\n")
    lines.append(f"- Staged runtime files: **{len(entries)}**")
    lines.append(f"- Staged runtime size: **{sum(e['bytes'] for e in entries) / 1048576:.1f} MiB** (plus the 75.7 MiB fat JAR built from the module JARs)\n")
    lines.append("## Modules\n")
    lines.append("| Module | Files | Size (MiB) | Main asset types | License |")
    lines.append("|---|---:|---:|---|---|")
    for mod in sorted(by_module):
        m = by_module[mod]
        top = ", ".join(f"{k} ({v})" for k, v in sorted(m["types"].items(), key=lambda kv: -kv[1])[:2])
        lines.append(f"| `{mod}` | {m['files']} | {m['bytes'] / 1048576:.2f} | {top} | Apache-2.0 + module `LICENSE.txt` |")
    lines.append("\n## Formats\n")
    lines.append("| Extension | Files | Size (MiB) | Format | Conversion requirement | Target web format |")
    lines.append("|---|---:|---:|---|---|---|")
    for ext in sorted(by_ext, key=lambda e: -by_ext[e]["bytes"]):
        e = by_ext[ext]
        fmt, atype, conv, target = classify(ext)
        if ext in (".list", ".html") and False:
            pass
        lines.append(f"| `{ext}` | {e['files']} | {e['bytes'] / 1048576:.2f} | {fmt} | {conv} | {target} |")
    lines.append("\n## Original assets reused without conversion\n")
    lines.append("- **Theme colours and UI defaults**: all `data/*.theme.properties` files from the original modules are loaded unchanged by Ghidra's `ApplicationThemeManager`.")
    lines.append("- **Icons, toolbar images, splash screen, help images**: original PNG/GIF/JPEG/SVG files stay inside the module JARs and are rendered by Swing through CheerpJ. Six original PNGs are also extracted unchanged to `web/assets/` for the web page chrome.")
    lines.append("- **Fonts**: original Lato and Liberation Mono fonts stay in the JARs; CheerpJ maps the Java font names to browser fonts.")
    lines.append("- **Processor languages**: original `.sla`, `.slaspec`, `.ldefs`, `.pspec`, `.cspec` files for x86, ARM, AARCH64, MIPS, PowerPC, RISCV, JVM and Dalvik are used unchanged.")
    lines.append("- **Help content**: original JavaHelp HTML files inside the JARs plus the release `docs/` HTML pages are served unchanged.")
    lines.append("- **Data type archives**: original `generic`, `win32` and `mac_10.9` `.gdt` archives are kept unchanged.")
    lines.append("\n## Upstream assets not shipped\n")
    lines.append("| Upstream path | Reason |")
    lines.append("|---|---|")
    for p, r in EXCLUDED_UPSTREAM:
        lines.append(f"| `{p}` | {r} |")
    lines.append("\n## License notes\n")
    lines.append("- Ghidra is Apache-2.0. Each module has its own `LICENSE.txt` that lists third-party files and their licenses (e.g. Oxygen icons LGPL-3.0, Nuvola icons LGPL-2.1, FAMFAMFAM icons CC 2.5 / public domain, Crystal Clear icons LGPL-2.1, zlib license for decompiler zlib).")
    lines.append("- The release `licenses/` directory is copied to `web/licenses/` and the top-level `LICENSE` to `web/LICENSE`.")
    lines.append("- See [`docs/asset-license-report.md`](asset-license-report.md) for the full report.\n")
    args.out_md.parent.mkdir(parents=True, exist_ok=True)
    args.out_md.write_text("\n".join(lines), encoding="utf-8")
    print(f"inventory: {len(entries)} files, {sum(e['bytes'] for e in entries)/1048576:.1f} MiB -> {args.out_json} and {args.out_md}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
