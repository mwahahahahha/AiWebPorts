# Feature compatibility report

Comparison target: native binwalk 3.1.1 built from the same patched source, and upstream CLI
behaviour at commit `26713972e3f9f52dc37d4a421c4554b0bd9e82ef`.

Legend: **Full** = same behaviour and output as native; **Equivalent** = same result through a
different UI path; **Partial** = works with documented difference; **Unavailable** = not possible
in the browser port.

## 1. Engine capabilities

| Feature | CLI flag | Status | Notes / verification |
|---|---|---|---|
| Signature database | default | **Full** | All 111 signatures / 251 magic patterns; `-L` output identical to native in parity suite |
| Table scan output | default | **Full** | Banner, offsets, descriptions and stats reproduced; diff-tested on 22 upstream inputs + demo image |
| Decimal/hex offsets | default | **Full** | Table shows 0x-hex in UI; CLI text available in Raw output tab; JSON has numeric byte offsets |
| JSON log | `-l <file>` | **Full** | Same schema, IDs, `extraction_declined`, `do_not_recurse`; compared after normalizing UUIDs/paths on 22 inputs + demo |
| Quiet mode | `-q` | **Full** | Empty stdout, JSON log still written; UI checkbox verified in browser and parity suite |
| Verbose mode | `-v` | **Full** | Output parity on demo image; UI option available |
| Search all signatures | `-a` | **Full** | Finds 4th hidden `matter_ota` at 0xD800 in demo image; UI option + parity test |
| Include signatures | `-y <names>` | **Full** | Comma-separated multi-value; UI signature picker (loaded from `-L`), parity tested (`gzip,romfs`) |
| Exclude signatures | `-x <names>` | **Full** | Mutually exclusive with `-y` like CLI; parity tested (`gzip,bzip2`) |
| Extraction | `-e` | **Full** (built-in) / **Partial** (external) | 40 built-in extractors produce byte-identical trees; external-tool signatures detect only (see §3) |
| Recursive extraction | `-M` | **Full** | Demo recursive tree identical to native; parity-test log entries identical for substantive results. Single-thread Wasm scans every extracted file deterministically (native multithread may drop trailing log entries — see limitations) |
| Carving | `-c` | **Full** | Without `-e` (carve only) and with `-e`; demo yields 7 `.raw` + 1 copy identical to native |
| Custom output directory | `-d <dir>` | **Full** | UI "Extraction folder" setting; parity tested with `my-folder` |
| Entropy blocks | `-E` | **Full** | Same Shannon entropy algorithm and block layout; JSON blocks equal native on squashfs (2048 blocks) and demo (2090 blocks) |
| Entropy JSON | `-E -l` | **Full** | Same `[{"Entropy":{"file":…,"blocks":[…]}}]`; only the stored file path differs |
| Entropy PNG | `-E -p` | **Full** | 1024×512 RGB PNG from the ported renderer; **byte-identical** to native build of same renderer on squashfs; verified visually on demo |
| Entropy HTML | upstream plotly | **Unavailable** (replaced) | UI shows an interactive canvas chart and PNG instead of plotly HTML |
| Signature list | `-L` | **Full** | Used to populate signature picker and About modal: 111 total, 72 extractable (40 built-in + 32 external), 39 no extractor |
| stdin input | `-s` | **Unavailable** | Web UI analyses uploaded files/samples; no terminal stdin stream |
| Thread count | `--threads` | **Unavailable** (N/A) | Wasm is single-threaded by design; no UI control |
| External extractor execution | spawn | **Unavailable** | WASI preview 1 has no process spawning; see §3 |
| Log to stdout | `-l -` | **Equivalent** | Raw output/JSON tabs show the captured stdout; UI writes a log file when downloading |

## 2. Web UI workflows verified in a real browser

| Workflow | Result |
|---|---|
| Load app, engine status ("Engine ready · ~0.8 MB") | Pass |
| Signature list modal (111 signatures, 72 extractable, 40 built-in, 19 external utilities) | Pass |
| Upload file (file picker) and drag/drop zone | Pass |
| Built-in sample gallery (demo + 10 upstream samples, expand "Show 6 more samples") | Pass |
| Scan sample → signatures table, stats, Raw output, JSON tab | Pass |
| Extract demo firmware (out-of-process extractors absent) → tree, badges, text/hex/image previews | Pass |
| Recursive extract demo (`-e -M`) → 4 files, 3 signatures, 3 extracted built-in outputs | Pass |
| Entropy mode → interactive canvas chart with hover tooltip, stats, Rust PNG preview | Pass |
| Download ZIP report (`report.txt`, `log.json`, extracted files, no duplicate copy) | Pass (`testzip` OK, 26,809 B) |
| Download entropy PNG (1024×512) + JSON + ZIP | Pass (bytes equal to engine outputs) |
| Include/exclude signature picker (`-y` / `-x`, mutually exclusive) | Pass |
| Search-all (`-a`) extra signature at 0xD800 | Pass |
| Carve only (`-c`) → 7 `.raw` + 1 copy listed | Pass |
| Quiet (`-q`) → empty stdout, rows still shown from JSON log | Pass |
| Custom extraction folder | Pass |
| SquashFS sample → amber `Needs sasquatch` badge, failure recorded in JSON log | Pass |
| Malformed/decompression-bomb sample → 0 signatures in ~95 ms, no hang | Pass |
| Large upload (8.2 MB synthetic, 50 embedded files) → 50 files analyzed, 51 signatures, 1.85 s wall | Pass |
| Cancel mid-run → worker terminated and respawned, app remains usable | Pass |
| Empty-results state | Pass |

## 3. External extractor signatures

Upstream lists 32 signatures that call 19 external tools: `7zz`, `cabextract`, `dmg2img`,
`dumpifs`, `jefferson`, `lz4`, `lzfse`, `lzop`, `sasquatch`, `srec_cat`, `tar`,
`tsk_recover`, `ubireader_extract_files`, `ubireader_extract_images`,
`uefi-firmware-parser`, `unrar`, `unyaffs`, `vmlinux-to-elf`, `zstd`.

In the browser port:

1. The signature is **detected and displayed** with the same description and size.
2. Extraction is attempted; spawning the utility fails with an OS "unsupported on this platform"
   error in stderr; the JSON log entry has `success: false`, `extractor: ""`; the UI shows a
   `Needs <tool>` badge and lists the row under extraction results as skipped/failed.
3. This matches native behaviour when the utility is not installed on the host. Note: on the
   test machine even native binwalk lacked those utilities, so the 22/22 extraction comparison
   covers the built-in extractors only.

The 40 signatures with built-in extractors (from `binwalk -L`, exact description column):
Android sparse image; Arcadyan obfuscated LZMA; Autel obfuscated firmware; BMP image (Bitmap);
bzip2 compressed data; CSman DAT file; D-Link Encrpted Image; D-Link MH01 firmware image;
D-Link TLV firmware; Dahua ZIP archive; Device tree blob (DTB); DirectX shader bytecode;
DKBS firmware header; DLK encrypted firmware; DMS firmware image; DOS Master Boot Record;
GIF image; GPG signed file; gzip compressed data; JBOOT SCH2 header; JPEG image; Known
encrypted firmware; LZMA compressed data; Matter OTA firmware; OpenSSL encryption; Pcap-NG
capture file; PEM certificate; PEM private key; PEM public key; PNG image; RIFF image; RomFS
filesystem; SHRS encrypted firmware; SVG image; TRX firmware image; uImage firmware image;
VxWorks symbol table; Windows CE binary image; XZ compressed data; Zlib compressed file.

## 4. Output differences that are intentional

| Area | Native | Web port |
|---|---|---|
| Entropy chart appearance | plotly theme | Custom 1024×512 PNG from the ported Rust renderer; canvas chart in UI. Data and PNG bytes match the native build of the same ported code |
| Recursive log completeness | Multithreaded native may omit trailing worker results (race in upstream main loop) | Single-threaded Wasm always drains all queued recursive results |
| File path in logs | Host path | `/work/input.bin` inside the in-memory WASI filesystem (shown as `input.bin` in the UI) |
| Extraction symlinks | Real symlinks on Unix | Emulated by copy where symlink creation is unavailable (e.g. native Windows builds); in-browser WASI uses the shim's symlink support |
