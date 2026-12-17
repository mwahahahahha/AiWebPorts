#!/usr/bin/env python3
import re
from pathlib import Path

root = Path.cwd()
p = root / "js/data.js"
s = p.read_text(encoding="utf-8")
entry = """  ilspy: {
    name: 'ILSpy', icon: 'assets/icons/app-ilspy.png', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: '.NET assembly browser and decompiler', keywords: 'ilspy .net dotnet assembly decompiler dll c# il metadata browser reverse engineering wasm github branch',
  },
"""
if "  ilspy: {" not in s:
    marker = "};\n\nexport const PINNED_START"
    assert marker in s, "APPS marker not found"
    s = s.replace(marker, entry + marker, 1)
m = re.search(r"(  \{ name: 'GitHub Apps', apps: \[)([^\]]*)(\])", s)
assert m, "GitHub Apps category not found"
if "'ilspy'" not in m.group(2):
    s = s[:m.start(2)] + "'ilspy', " + s[m.start(2):]
p.write_text(s, encoding="utf-8")
assert "  ilspy: {" in s and "'ilspy'" in s
for rel in (".github/workflows/readd-ilspy.yml", ".github/workflows/readd_ilspy.py"):
    q = root / rel
    if q.exists():
        q.unlink()
for rel in (".github/workflows", ".github"):
    try:
        (root / rel).rmdir()
    except OSError:
        pass
print("ILSpy metadata re-added to js/data.js")
