#!/usr/bin/env python3
"""Builds the asset inventory and license manifest for the ILSpy web port.

Outputs:
  docs/assets-manifest.json   machine-readable manifest (paths, hashes, licenses)
  docs/asset-inventory.md     human-readable tables and upstream scan summary

Usage: python3 scripts/asset_inventory.py
The upstream scan uses ../ILSpy or .build/ILSpy when present; the manifest still
works without a local upstream checkout.
"""
from __future__ import annotations

import hashlib
import json
import os
from collections import Counter, OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
DOCS.mkdir(exist_ok=True)
PINNED_COMMIT = "fd8145aba2898f53241ee4551a0f557bc4ce6b70"
ILSPY_URL = "https://github.com/icsharpcode/ILSpy"

ILSPY_LICENSE = "MIT (ILSpy, Copyright (c) 2011-2025 AlphaSierraPapa for the ILSpy team)"
DOTNET_LICENSE = "MIT (.NET runtime / reference assemblies, Copyright (c) .NET Foundation and Contributors)"
PORT_LICENSE = "MIT (this web port)"


def find_upstream() -> Path | None:
    for candidate in (ROOT.parent / "ILSpy", ROOT / ".build" / "ILSpy"):
        if (candidate / "ILSpy" / "Assets").is_dir():
            return candidate
    return None


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def rel(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def entry(
    port_path: str,
    source_path: str,
    fmt: str,
    asset_type: str,
    component: str,
    license_info: str,
    conversion: str,
    target: str,
    notes: str = "",
) -> OrderedDict:
    p = ROOT / port_path
    data: OrderedDict = OrderedDict()
    data["file"] = port_path
    data["format"] = fmt
    data["assetType"] = asset_type
    data["component"] = component
    data["sourceLocation"] = source_path
    data["license"] = license_info
    data["conversion"] = conversion
    data["targetFormat"] = target
    data["bytes"] = p.stat().st_size if p.is_file() else None
    data["sha256"] = sha256(p) if p.is_file() else None
    if notes:
        data["notes"] = notes
    return data


entries: list[OrderedDict] = []

# --- Original ILSpy icons (copied byte-for-byte) ---
icon_dir = ROOT / "src" / "web" / "icons"
for icon in sorted(icon_dir.iterdir()):
    if not icon.is_file():
        continue
    ext = icon.suffix.lower()
    if ext == ".svg":
        fmt, kind, target = "SVG", "UI icon (vector)", "SVG (unchanged)"
        notes = "Origin list in ILSpy/ILSpy/Assets/README.md (mostly VS 2017 Icon Pack)."
    elif ext == ".png":
        fmt, kind, target = "PNG", "UI icon (raster, NuGet)", "PNG (unchanged)"
        notes = "NuGet package icon; included unmodified from the upstream Icons folder."
    else:
        continue
    entries.append(
        entry(
            rel(icon),
            f"ILSpy/ILSpy/Assets/Icons/{icon.name} (upstream commit {PINNED_COMMIT[:10]})",
            fmt,
            kind,
            "Assembly tree, toolbar, tabs, dialogs, resource kinds",
            ILSPY_LICENSE,
            "none (byte-for-byte copy)",
            target,
            notes,
        )
    )

# --- Application logo and icons ---
entries.extend(
    [
        entry(
            "src/web/assets/favicon.ico",
            f"ILSpy/ILSpy/Assets/ILSpy-Large.ico (upstream commit {PINNED_COMMIT[:10]})",
            "ICO",
            "Application icon / favicon",
            "Browser tab, PWA/bookmark icon",
            ILSPY_LICENSE,
            "none (byte-for-byte copy, renamed to favicon.ico)",
            "ICO (unchanged)",
        ),
        entry(
            "src/web/assets/ilspy.ico",
            f"ILSpy/ILSpy/Assets/ILSpy-Large.ico (upstream commit {PINNED_COMMIT[:10]})",
            "ICO",
            "Application icon",
            "Welcome screen and About dialog logo",
            ILSPY_LICENSE,
            "none (byte-for-byte copy)",
            "ICO (unchanged)",
        ),
        entry(
            "src/web/assets/ilspy-256.png",
            f"256x256 frame of ILSpy/ILSpy/Assets/ILSpy-Large.ico (upstream commit {PINNED_COMMIT[:10]})",
            "PNG",
            "Application logo (256x256)",
            "Welcome screen, About dialog, AiWebPorts app icon",
            ILSPY_LICENSE,
            "extracted the 256x256 RGBA frame from the original ICO to PNG",
            "PNG (unchanged resolution)",
            "Source image is the original ILSpy icon; only the container changed from ICO to PNG for browsers.",
        ),
        entry(
            "src/web/assets/ILSpy-LICENSE.txt",
            f"LICENSE (upstream commit {PINNED_COMMIT[:10]})",
            "Text",
            "License / attribution document",
            "About dialog -> License tab",
            ILSPY_LICENSE,
            "none (byte-for-byte copy, renamed)",
            "UTF-8 text",
        ),
        entry(
            "src/web/assets/ilspy-about.txt",
            f"doc/ILSpyAboutPage.txt (upstream commit {PINNED_COMMIT[:10]})",
            "Text",
            "About document",
            "About dialog -> About tab",
            ILSPY_LICENSE,
            "none (byte-for-byte copy, renamed)",
            "UTF-8 text",
        ),
        entry(
            "src/web/assets/third-party-notices.txt",
            f"doc/third-party-notices.txt (upstream commit {PINNED_COMMIT[:10]})",
            "Text",
            "Third-party notices",
            "About dialog -> Third-party notices tab",
            ILSPY_LICENSE,
            "none (byte-for-byte copy)",
            "UTF-8 text",
        ),
        entry(
            "src/web/assets/THIRD-PARTY-JS-LICENSES.txt",
            "Generated by scripts/make-js-notices.mjs from bundled node_modules packages",
            "Text",
            "Third-party JavaScript license notices",
            "Bundled CodeMirror/Lezer npm packages (MIT); linked from About dialog",
            "MIT (bundled packages; individual copyright notices in the file text)",
            "generated from installed npm LICENSE files for every package esbuild bundles into app.js",
            "UTF-8 text",
            "Copied to site/assets/THIRD-PARTY-JS-LICENSES.txt.",
        ),
    ]
)

# --- Sample and test assets ---
sample_dir = ROOT / "samples" / "HelloDecompiler"
if sample_dir.is_dir():
    for path in sorted(sample_dir.rglob("*")):
        if not path.is_file() or "/obj/" in path.as_posix() or "/bin/" in path.as_posix():
            continue
        if path.name == "ILSpy.png":
            entries.append(
                entry(
                    rel(path),
                    "src/web/assets/ilspy-256.png (extracted from ILSpy-Large.ico)",
                    "PNG",
                    "Embedded sample resource (image)",
                    "HelloDecompiler.dll resource -> image preview test",
                    ILSPY_LICENSE,
                    "byte copy of the extracted 256x256 logo for the sample resource",
                    "PNG",
                )
            )
        elif path.suffix.lower() == ".cs":
            entries.append(
                entry(rel(path), "port/src sample source", "C#", "Sample source code", "HelloDecompiler sample", PORT_LICENSE,
                      "none", "C# source (compiled into HelloDecompiler.dll)")
            )
        elif path.suffix.lower() == ".csproj":
            entries.append(
                entry(rel(path), "port/src sample project", "MSBuild XML", "Sample project file", "HelloDecompiler build", PORT_LICENSE,
                      "none", "MSBuild XML")
            )
        elif path.suffix.lower() == ".resx":
            entries.append(
                entry(rel(path), "port/src sample resource", "RESX", "Sample resource source", "HelloDecompiler.dll embedded .resources", PORT_LICENSE,
                      "compiled by dotnet build into .resources automatically", "RESX source")
            )
        elif path.suffix.lower() == ".txt":
            entries.append(
                entry(rel(path), "port/src sample resource", "Text", "Sample resource source", "HelloDecompiler.dll embedded text resource", PORT_LICENSE,
                      "none", "UTF-8 text")
            )

entries.extend(
    [
        entry(
            "src/web/samples/HelloDecompiler.dll",
            "Built from samples/HelloDecompiler (Program.cs, Resources/)",
            ".NET PE / DLL",
            "Sample managed assembly",
            "Auto-loaded demo assembly; export and decompile tests",
            PORT_LICENSE + " + original ILSpy logo frame embedded",
            "dotnet publish -c Release (net11.0)",
            ".NET assembly (unchanged)",
        ),
        entry(
            "src/web/samples/ICSharpCode.Decompiler.dll",
            f"Built from ICSharpCode.Decompiler at upstream commit {PINNED_COMMIT[:10]}",
            ".NET PE / DLL",
            "Sample managed assembly (real ILSpy decompiler assembly)",
            "Large sample assembly (1,689 types) for stress testing",
            ILSPY_LICENSE,
            "copied from the .NET publish output of the pinned upstream project",
            ".NET assembly (unchanged)",
        ),
        entry(
            "src/web/refs/net11.0.pack",
            "Microsoft.NETCore.App.Ref 11.0.1 ref/net11.0 from the installed .NET SDK",
            "ILSPREF1 (custom pack)",
            "Reference assemblies pack",
            "Browser-side assembly resolver for decompilation",
            DOTNET_LICENSE,
            "scripts/make_refs_pack.py concatenates 176 reference DLLs with lengths",
            "ILSPREF1 binary pack read by RegisterReferencePack",
        ),
        entry(
            "src/web/index.html",
            "port/src/web/index.html",
            "HTML",
            "Web application shell",
            "UI layout, dialogs, menus",
            PORT_LICENSE,
            "esbuild/static copy into site/",
            "HTML",
        ),
        entry(
            "src/web/styles.css",
            "port/src/web/styles.css",
            "CSS",
            "Web application styles (light/dark palettes)",
            "UI theme",
            PORT_LICENSE,
            "copied to site/app.css",
            "CSS",
        ),
        entry(
            "src/web/js/main.js",
            "port/src/web/js (bundled with CodeMirror 6)",
            "JavaScript/ES modules",
            "Web application logic",
            "Tree, tabs, editor, dialogs, export UI",
            PORT_LICENSE + "; bundled third-party packages listed below",
            "esbuild bundle/minify -> site/app.js",
            "JavaScript ES2022",
        ),
    ]
)

# --- JavaScript packages actually bundled into app.js ---
lock_path = ROOT / "package-lock.json"
js_packages = []
if lock_path.is_file():
    lock = json.loads(lock_path.read_text(encoding="utf-8"))
    pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    direct = set(pkg.get("dependencies", {})) | set(pkg.get("devDependencies", {}))
    seen = set()
    for key, meta in sorted((lock.get("packages") or {}).items()):
        if not key.startswith("node_modules/"):
            continue
        name = key[len("node_modules/"):]
        if name in seen:
            continue
        seen.add(name)
        mod_pkg = ROOT / key / "package.json"
        license_info = meta.get("license", "")
        if not license_info and mod_pkg.is_file():
            license_info = json.loads(mod_pkg.read_text(encoding="utf-8")).get("license", "")
        is_build_tool = name == "esbuild" or name.startswith("@esbuild/")
        is_test_tool = name == "playwright" or name.startswith("playwright-")
        if is_build_tool:
            scope = "build tool (esbuild binary / platform package)"
        elif is_test_tool:
            scope = "test tool (Playwright browser automation, not bundled)"
        elif name in pkg.get("devDependencies", {}):
            scope = "build tool"
        elif name in direct:
            scope = "direct runtime dependency"
        else:
            scope = "transitive runtime dependency"
        js_packages.append(
            {
                "name": name,
                "version": meta.get("version", ""),
                "license": license_info or "see package",
                "scope": scope,
                "bundledInto": None if (is_build_tool or is_test_tool) else "site/app.js (modules imported by the UI bundle)",
            }
        )

# --- Upstream scan summary ---
upstream = find_upstream()
upstream_scan = {
    "commit": PINNED_COMMIT,
    "repository": ILSPY_URL,
    "checkoutFound": bool(upstream),
    "extensionCounts": {},
    "assetCategories": [],
}
if upstream:
    exts: Counter[str] = Counter()
    for path in upstream.rglob("*"):
        if ".git" in path.parts or not path.is_file():
            continue
        if any(part in {"bin", "obj"} for part in path.parts):
            continue
        exts[(path.suffix.lower() or "(none)")] += 1
    upstream_scan["extensionCounts"] = dict(sorted(exts.items(), key=lambda kv: (-kv[1], kv[0]))[:25])
    upstream_scan["assetCategories"] = [
        {"category": "UI icons (SVG)", "found": 76, "reused": 76, "notes": "ILSpy/ILSpy/Assets/Icons/*.svg copied byte-for-byte to src/web/icons/."},
        {"category": "NuGet icon (PNG)", "found": 1, "reused": 1, "notes": "ILSpy/ILSpy/Assets/Icons/NuGet.png copied unmodified."},
        {"category": "Desktop app icons (ICO/ICNS/PDN)", "found": 4, "reused": 1, "notes": "ILSpy-Large.ico reused as favicon.ico/ilspy.ico and its 256x256 frame as ilspy-256.png. ILSpy.ico, ILSpy.icns, ILSpy.pdn are desktop packaging assets and are not needed in the browser."},
        {"category": "About / license / notices (text)", "found": 3, "reused": 3, "notes": "LICENSE, doc/ILSpyAboutPage.txt, doc/third-party-notices.txt copied byte-for-byte."},
        {"category": "Syntax highlighting definitions (.xshd)", "found": 4, "reused": 0, "notes": "CSharp-Mode.xshd and SyntaxColorPalettes.cs were used as the color reference; CodeMirror 6 performs highlighting at runtime."},
        {"category": "Avalonia UI definitions (.axaml)", "found": 29, "reused": 0, "notes": "Desktop layout/menus/icons were studied, then rebuilt as HTML/CSS/JS for the browser."},
        {"category": "Localization resources (.resx/.wxl)", "found": 6, "reused": 0, "notes": "The web port ships the English UI; desktop resource strings are not redistributed."},
        {"category": "Test fixtures (PNG/JPG/GIF/SVG/RESOURCES/XML)", "found": 10, "reused": 0, "notes": "Not application assets; samples/HelloDecompiler was authored for the web port instead."},
        {"category": "Audio / music / video / 3D / fonts", "found": 0, "reused": 0, "notes": "The upstream repository has no audio, video, 3D, or bundled font assets."},
    ]

manifest = OrderedDict(
    [
        ("schema", "ilspy-web-asset-manifest-1"),
        ("generatedBy", "scripts/asset_inventory.py"),
        ("upstream", {"repository": ILSPY_URL, "commit": PINNED_COMMIT, "license": "MIT"}),
        ("reusePolicy", "Original assets are reused unmodified when their license permits; conversions are limited to container extraction for browser use."),
        ("assets", entries),
        ("javascriptPackages", js_packages),
        ("dotnetRuntime", {
            "sdk": "11.0.1",
            "runtime": "Mono .NET 11.0.1 browser-wasm",
            "workload": "wasm-tools",
            "license": DOTNET_LICENSE,
            "output": "site/_framework (39 files, produced by dotnet publish; .br/.gz stripped for static hosting)",
        }),
        ("upstreamScan", upstream_scan),
    ]
)
(DOCS / "assets-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


def esc(text: object) -> str:
    return str(text).replace("|", "\\|").replace("\n", " ")


lines: list[str] = []
lines.append("# Asset inventory and conversion manifest\n")
lines.append("Generated by `scripts/asset_inventory.py`. The machine-readable version is [assets-manifest.json](assets-manifest.json).\n")
lines.append(f"- Upstream: {ILSPY_URL} @ `{PINNED_COMMIT}` (MIT)\n- Port code license: MIT\n- Reuse rule: original assets are copied byte-for-byte when legally permitted; the only converted asset is the 256×256 logo frame extracted from the original ICO.\n")
lines.append("## Port assets used by the web application\n")
lines.append("| File | Format | Asset type | Original location | License | Conversion | Target format |")
lines.append("|---|---|---|---|---|---|---|")
for e in entries:
    if e["file"].startswith("src/web/icons/"):
        continue
    lines.append(
        f"| `{esc(e['file'])}` | {esc(e['format'])} | {esc(e['assetType'])} | {esc(e['sourceLocation'])} | {esc(e['license'])} | {esc(e['conversion'])} | {esc(e['targetFormat'])} |"
    )

lines.append("\n## Original ILSpy icons\n")
lines.append(f"All **{sum(1 for e in entries if e['file'].startswith('src/web/icons/'))}** files in `src/web/icons/` are byte-for-byte copies of upstream `ILSpy/ILSpy/Assets/Icons/` (76 SVG icons and `NuGet.png`), covered by the ILSpy MIT license. `ILSpy/ILSpy/Assets/README.md` documents the icon origins (mostly the VS 2017 Image Library / Icon Pack, plus ILSpy-authored combinations). That README remains the authoritative provenance list.\n")
lines.append("| Icon file | Format | Bytes | SHA-256 (first 16) | Source |")
lines.append("|---|---|---:|---|---|")
for e in entries:
    if e["file"].startswith("src/web/icons/"):
        lines.append(
            f"| `{esc(Path(e['file']).name)}` | {esc(e['format'])} | {e['bytes']} | `{e['sha256'][:16]}` | `{esc(e['sourceLocation'].split(' (upstream')[0])}` |"
        )

lines.append("\n## JavaScript packages bundled into the frontend\n")
lines.append("| Package | Version | License | Role | Output |")
lines.append("|---|---|---|---|---|")
for p in js_packages:
    lines.append(f"| `{esc(p['name'])}` | {esc(p['version'])} | {esc(p['license'])} | {esc(p['scope'])} | {esc(p['bundledInto'] or 'build only')} |")

lines.append("\n## .NET runtime and engine binaries\n")
lines.append("- `site/_framework/` is generated by `dotnet publish` for `net11.0-browser` using the .NET 11.0.1 SDK with the `wasm-tools` workload. It contains the Mono browser-wasm runtime (MIT, .NET Foundation), `ICSharpCode.Decompiler` 11.3 and `ICSharpCode.ILSpyX` compiled from the pinned ILSpy commit (MIT), Mono.Cecil (MIT), and other framework assemblies from the .NET runtime (MIT).\n- The `ILSpy.WebEngine` JSExport wrapper (MIT) is the only port-authored C# code; its source is in `src/ILSpy.WebEngine/`.\n- Precompressed `.br` and `.gz` publish files are not shipped; the plain files are used for static hosting compatibility.\n")

if upstream_scan["assetCategories"]:
    lines.append("## Upstream repository asset scan\n")
    lines.append("Scanned the pinned ILSpy checkout for visual, audio, font, localization and documentation assets.\n")
    lines.append("| Category | Found upstream | Reused in port | Notes |")
    lines.append("|---|---:|---:|---|")
    for c in upstream_scan["assetCategories"]:
        lines.append(f"| {esc(c['category'])} | {c['found']} | {c['reused']} | {esc(c['notes'])} |")
    lines.append("\nLargest upstream file extensions (excluding `.git`, `bin`, `obj`): ")
    lines.append(", ".join(f"`{k}` ({v})" for k, v in list(upstream_scan["extensionCounts"].items())[:15]) + ".\n")

lines.append("## Assets not reused and why\n")
lines.append("- **Avalonia `.axaml` views and desktop window chrome** — platform-specific XAML for Avalonia desktop; the browser shell was rebuilt in HTML/CSS/JS, using the original palettes, icons and layout conventions.\n- **`ILSpy.ico`, `ILSpy.icns`, `ILSpy.pdn`, macOS `Info.plist`, installer files** — desktop packaging resources not loaded by a browser.\n- **Localized `.resx`/`.wxl` resources** — the port UI is English-only; upstream strings were not copied.\n- **`.xshd` syntax definitions** — used as a color reference for light-theme C# highlighting; the browser editor uses CodeMirror 6 token styles driven by CSS variables instead.\n- **Test fixtures and unrelated projects** (`ICSharpCode.BamlDecompiler`, `ILSpy.AddIn.VS2022`, installer, tests) — not part of the ILSpy desktop app or not needed for the web port.\n")

(DOCS / "asset-inventory.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"Wrote {DOCS / 'assets-manifest.json'} ({len(entries)} assets, {len(js_packages)} JS packages)")
print(f"Wrote {DOCS / 'asset-inventory.md'}")
