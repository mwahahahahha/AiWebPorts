#!/usr/bin/env python3
"""Pack .NET reference assemblies into the browser-friendly ILSPREF1 format.

Format (little-endian):
  8 bytes   magic "ILSPREF1"
  int32     file count
  repeated:
    uint16  UTF-8 file name length
    bytes   UTF-8 file name (for example "System.Runtime.dll")
    int32   PE file length
    bytes   raw PE bytes

Usage: make_refs_pack.py <ref-directory> <output.pack>
"""
import glob
import os
import struct
import sys


def main():
    if len(sys.argv) != 3:
        print("usage: make_refs_pack.py <ref-directory> <output.pack>", file=sys.stderr)
        return 2
    ref_dir, out_path = sys.argv[1], sys.argv[2]
    files = sorted(glob.glob(os.path.join(ref_dir, "*.dll")))
    if not files:
        print(f"error: no .dll files found in {ref_dir}", file=sys.stderr)
        return 1
    entries = []
    for path in files:
        name = os.path.basename(path).encode("utf-8")
        if len(name) > 0xFFFF:
            raise ValueError("file name too long: " + path)
        with open(path, "rb") as f:
            data = f.read()
        entries.append((name, data))
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, "wb") as out:
        out.write(b"ILSPREF1")
        out.write(struct.pack("<i", len(entries)))
        for name, data in entries:
            out.write(struct.pack("<H", len(name)))
            out.write(name)
            out.write(struct.pack("<i", len(data)))
            out.write(data)
    total = os.path.getsize(out_path)
    print(f"Wrote {out_path}: {len(entries)} reference assemblies, {total / 1048576:.2f} MiB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
