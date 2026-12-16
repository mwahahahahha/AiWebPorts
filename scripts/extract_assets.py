#!/usr/bin/env python3
"""Extract original Ghidra branding images (PNG) from the release JARs.

These images stay byte-identical; PNG is already web-compatible, so no
conversion is needed. The rest of the original assets (theme colours, icons,
fonts, language definitions, data files) are used in place inside the fat JAR
and the staged Ghidra runtime tree.
"""
import argparse
import json
import sys
import zipfile
from pathlib import Path

ASSETS = {
    "Framework/Gui/lib/Gui.jar": [
        "images/GhidraIcon16.png",
        "images/GhidraIcon32.png",
        "images/GhidraIcon64.png",
        "images/GhidraIcon128.png",
        "images/GhidraIcon256.png",
    ],
    "Features/Base/lib/Base.jar": [
        "images/GHIDRA_Splash.png",
    ],
}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("ghidra_dir", type=Path, help="staged or release Ghidra directory")
    ap.add_argument("out_dir", type=Path, help="output assets directory")
    args = ap.parse_args()

    out_dir = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest = []
    for jar_rel, names in ASSETS.items():
        jar = args.ghidra_dir / jar_rel
        with zipfile.ZipFile(jar) as z:
            for name in names:
                data = z.read(name)
                dst_name = Path(name).name.lower().replace("ghidraicon", "ghidra-icon-").replace("ghidra_splash", "ghidra-splash")
                (out_dir / dst_name).write_bytes(data)
                manifest.append({
                    "source": f"{jar_rel}!/{name}",
                    "output": f"assets/{dst_name}",
                    "bytes": len(data),
                    "license": "Apache-2.0 (Ghidra project / NSA, see Ghidra LICENSE and NOTICE)",
                })
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"extracted {len(manifest)} original images -> {out_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
