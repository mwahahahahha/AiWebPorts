#!/usr/bin/env python3
from pathlib import Path

root = Path.cwd()
p = root / "sw.js"
s = p.read_text(encoding="utf-8")
marker = "const PROXY_APPS = {\n"
assert marker in s, "PROXY_APPS marker not found"
if "ilspy:" not in s:
    s = s.replace(marker, marker + "  ilspy: { branch: 'ILSpy', root: 'site' },\n", 1)
    p.write_text(s, encoding="utf-8")
assert "ilspy: { branch: 'ILSpy', root: 'site' }" in s
for rel in (".github/workflows/fix-ilspy-sw.yml", ".github/workflows/fix_ilspy_sw.py"):
    q = root / rel
    if q.exists():
        q.unlink()
for rel in (".github/workflows", ".github"):
    try:
        (root / rel).rmdir()
    except OSError:
        pass
print("ILSpy entry restored in sw.js")
