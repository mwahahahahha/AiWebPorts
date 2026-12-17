#!/usr/bin/env python3
"""Insert ILSpy into the AiWebPorts main site and remove temporary publish files."""
import json
import re
from pathlib import Path

ROOT = Path.cwd()

APP = {
    "id": "ilspy",
    "name": "ILSpy",
    "branch": "ILSpy",
    "repoPath": "site",
    "entry": "index.html",
    "source": "github",
    "branchUrl": "https://github.com/mwahahahahha/AiWebPorts/tree/ILSpy",
    "description": (
        "ILSpy 11.3 .NET assembly browser and decompiler. Real ICSharpCode.Decompiler engine compiled to "
        "WebAssembly. Open .NET assemblies and DLLs, browse types, metadata tables, heaps and resources, "
        "decompile to C# or IL, and export projects as ZIP."
    ),
    "license": "MIT",
    "sizeHint": "~24 MB",
}

FALLBACK_ENTRY = """  {
    id: 'ilspy', name: 'ILSpy', branch: 'ILSpy', repoPath: 'site', entry: 'index.html', source: 'github',
    branchUrl: `https://github.com/${REPO}/tree/ILSpy`,
    description: 'ILSpy 11.3 .NET assembly browser and decompiler. Real ICSharpCode.Decompiler engine compiled to WebAssembly. Open .NET assemblies and DLLs, browse types, metadata tables, heaps and resources, decompile to C# or IL, and export projects as ZIP.',
    license: 'MIT', sizeHint: '~24 MB',
  },
"""

APPS_ENTRY = """  ilspy: {
    name: 'ILSpy', icon: 'assets/icons/app-ilspy.png', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: '.NET assembly browser and decompiler', keywords: 'ilspy .net dotnet assembly decompiler dll c# il metadata browser reverse engineering wasm github branch',
  },
"""


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


def write(name, text):
    (ROOT / name).write_text(text, encoding="utf-8")


def patch_sw():
    s = read("sw.js")
    if "ilspy:" not in s:
        marker = "const PROXY_APPS = {\n"
        assert marker in s, "PROXY_APPS marker not found in sw.js"
        s = s.replace(marker, marker + "  ilspy: { branch: 'ILSpy', root: 'site' },\n", 1)
        write("sw.js", s)
    assert "ilspy: { branch: 'ILSpy', root: 'site' }" in s


def patch_branches_json():
    s = read("branches.json")
    data = json.loads(s)
    if not any(app.get("id") == "ilspy" for app in data["apps"]):
        data["apps"].append(APP)
        data["updated"] = "2026-12-17"
        s = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
        write("branches.json", s)
    check = json.loads(read("branches.json"))
    assert any(app.get("id") == "ilspy" for app in check["apps"])


def patch_branch_apps():
    s = read("js/branch-apps.js")
    if "id: 'ilspy'" not in s:
        marker = "];\n\nlet catalog"
        assert marker in s, "FALLBACK_BRANCH_APPS marker not found in js/branch-apps.js"
        s = s.replace(marker, FALLBACK_ENTRY + "];\n\nlet catalog", 1)
        write("js/branch-apps.js", s)
    assert "id: 'ilspy'" in s


def patch_data_js():
    s = read("js/data.js")
    if "  ilspy: {" not in s:
        marker = "};\n\nexport const PINNED_START"
        assert marker in s, "APPS marker not found in js/data.js"
        s = s.replace(marker, APPS_ENTRY + marker, 1)
    m = re.search(r"(  \{ name: 'GitHub Apps', apps: \[)([^\]]*)(\])", s)
    assert m, "GitHub Apps category not found in js/data.js"
    if "'ilspy'" not in m.group(2):
        s = s[:m.start(2)] + "'ilspy', " + s[m.start(2):]
    write("js/data.js", s)
    assert "  ilspy: {" in s and "'ilspy'" in s


def patch_apps_index():
    s = read("js/apps/index.js")
    if "mountIlspy" not in s:
        lines = s.splitlines(keepends=True)
        found = False
        for i, line in enumerate(lines):
            if re.match(r"^import \{.*\} from './branch\.js';\s*$", line):
                lines[i] = line.rstrip("\n").replace(" } from './branch.js';", ", mountIlspy } from './branch.js';") + "\n"
                found = True
                break
        assert found, "branch.js import not found in js/apps/index.js"
        s = "".join(lines)
        marker = "\n};\n\nexport async function mountApp"
        assert marker in s, "MOUNTS marker not found in js/apps/index.js"
        s = s.replace(marker, "\n  ilspy: mountIlspy," + marker, 1)
        write("js/apps/index.js", s)
    assert "mountIlspy" in s and "ilspy: mountIlspy" in s


def patch_branch_js():
    s = read("js/apps/branch.js")
    if "export const mountIlspy" not in s:
        if not s.endswith("\n"):
            s += "\n"
        s += "export const mountIlspy = ctx => mountBranchApp(ctx, 'ilspy');\n"
        write("js/apps/branch.js", s)
    assert "export const mountIlspy = ctx => mountBranchApp(ctx, 'ilspy');" in s


def remove_temporary_files():
    for rel in (
        ".github/workflows/publish-ilspy.yml",
        ".github/workflows/publish-ilspy-main.yml",
        ".github/workflows/apply_ilspy_main.py",
    ):
        p = ROOT / rel
        if p.exists():
            p.unlink()
    for rel in (".github/workflows", ".github"):
        try:
            (ROOT / rel).rmdir()
        except OSError:
            pass


def main():
    patch_sw()
    patch_branches_json()
    patch_branch_apps()
    patch_data_js()
    patch_apps_index()
    patch_branch_js()
    remove_temporary_files()
    print("ILSpy registration applied")


if __name__ == "__main__":
    main()
