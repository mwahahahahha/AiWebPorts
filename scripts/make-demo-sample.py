#!/usr/bin/env python3
"""Build web/samples/demo-firmware.bin from upstream binwalk test inputs.

The demo image is a 56,416-byte synthetic firmware layout that places five
unmodified upstream test inputs at aligned offsets, with 0xFF fill between
some regions and a small text header/footer. It gives the web app a single
sample that exercises gzip, bzip2, MBR, RomFS and Matter OTA signatures,
recursive extraction and entropy analysis.

Layout (offsets in hex):
  0x0000  header text "BINWALK DEMO FIRMWARE IMAGE v1.0\\n", zeros to 0x800
  0x0800  gzip.bin (109 bytes), 0xFF fill to 0x1000
  0x1000  bzip2.bin (43,843 bytes), 0xFF fill to 0xC000
  0xC000  mbr.bin (5,120 bytes)
  0xD400  romfs.bin (1,024 bytes)
  0xD800  matter_ota.bin (96 bytes)
  0xD860  footer text "\\n--- end of demo firmware ---\\n", zeros to end
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "web" / "samples"
SIZE = 0xDC60  # 56,416 bytes


def main() -> None:
    def read(name: str) -> bytes:
        return (SAMPLES / name).read_bytes()

    gzip_bin = read("gzip.bin")
    bzip2_bin = read("bzip2.bin")
    mbr_bin = read("mbr.bin")
    romfs_bin = read("romfs.bin")
    matter_bin = read("matter_ota.bin")

    image = bytearray(SIZE)

    header = b"BINWALK DEMO FIRMWARE IMAGE v1.0\n"
    image[0:len(header)] = header

    image[0x800:0x800 + len(gzip_bin)] = gzip_bin
    image[0x86D:0x1000] = b"\xff" * (0x1000 - 0x86D)

    image[0x1000:0x1000 + len(bzip2_bin)] = bzip2_bin
    image[0xBB43:0xC000] = b"\xff" * (0xC000 - 0xBB43)

    image[0xC000:0xC000 + len(mbr_bin)] = mbr_bin
    image[0xD400:0xD400 + len(romfs_bin)] = romfs_bin
    image[0xD800:0xD800 + len(matter_bin)] = matter_bin

    footer = b"\n--- end of demo firmware ---\n"
    image[0xD860:0xD860 + len(footer)] = footer

    out = SAMPLES / "demo-firmware.bin"
    out.write_bytes(bytes(image))
    print(f"Wrote {out} ({len(image)} bytes)")


if __name__ == "__main__":
    main()
