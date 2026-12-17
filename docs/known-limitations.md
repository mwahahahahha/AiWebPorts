# Known limitations

This port runs the original binwalk 3.1.1 Rust engine in the browser. The limitations below are
real differences from the native CLI and are stated plainly.

## 1. External extractor utilities cannot run

- 32 of the 111 signatures extract with 19 external command-line tools (`7zz`, `cabextract`,
  `dmg2img`, `dumpifs`, `jefferson`, `lz4`, `lzfse`, `lzop`, `sasquatch`, `srec_cat`, `tar`,
  `tsk_recover`, `ubireader_extract_files`, `ubireader_extract_images`, `uefi-firmware-parser`,
  `unrar`, `unyaffs`, `vmlinux-to-elf`, `zstd`).
- WASI preview 1 has no process spawning, and browser tabs cannot execute host binaries. Those
  signatures are still **detected** and described correctly, but extraction fails with the same
  `success: false` record the CLI writes when a utility is missing. The UI marks those rows
  `Needs <tool>`.
- Built-in extractors (40 signatures, including gzip/zlib/bzip2/lzma/xz, romfs, mbr, jpeg, png,
  bmp, gif, riff, tar, cpio, dtb, csman, matter_ota, qcow, etc.) work fully in-process.

## 2. No process stdin or thread controls

- `-s/--stdin` is not exposed; files are loaded from the file picker, drag-and-drop, or samples.
- `--threads` is not exposed. The Wasm build is single-threaded by design (browser Wasm threads
  need SharedArrayBuffer and COOP/COEP headers, which block iframe embedding on static hosts).

## 3. Single-threaded execution and upstream multithread race

- All analysis runs on one thread inside a Web Worker. Large files take longer than native
  multithreaded binwalk, though JS/Wasm speed is good (8.2 MB with 50 embedded files in ~1.85 s).
- Native binwalk's worker loop can exit before draining the last worker result, so some
  recursive scan log entries may be missing in native output. The single-threaded Wasm build
  always drains every queued file; its recursive results are therefore a superset of native
  (extraction trees are identical). This difference is documented in the parity test.

## 4. Entropy chart rendering

- Upstream uses `plotly`/Kaleido, which needs a headless browser and cannot run inside WASI.
  `src/entropy.rs` was replaced with a self-contained renderer: the entropy computation and
  JSON blocks match native exactly, and the PNG is byte-identical to the native build of the same
  ported code, but the chart's visual style is a simplified 1024×512 plot (axes, ticks, grid,
  trace, labels, vertical title) rather than plotly's stock theme.
- The upstream plotly HTML output mode is not provided; the web UI replaces it with an
  interactive canvas chart, and `-E` produces JSON + PNG.

## 5. 32-bit Wasm limits and memory

- `wasm32-wasip1` uses 32-bit `usize` and a 32-bit linear memory space. Parsers were made
  64-bit-safe, and the Android sparse extractor caps allocation at 16 MiB on 32-bit targets,
  but parsing extremely large or hostile files is still bounded by browser tab memory.
- Everything is kept in memory: the uploaded file, extracted files, JSON log and ZIPs. Very large
  firmware images (hundreds of MiB) may fail or be slow on low-memory devices. There is no
  streaming mode.
- Browser support requires `DecompressionStream("gzip")` for the compressed engine (current
  Chrome, Edge, Firefox, Safari). Without it the worker looks for an uncompressed
  `wasm/binwalk.wasm`, which is not shipped by default.

## 6. Filesystem semantics

- The guest sees an in-memory WASI filesystem with a single preopened `/work` directory; real
  host paths do not exist. Output directory paths in logs are `/work/...` mapped to relative paths
  in the UI.
- `make_executable` is a no-op on Wasm (no chmod). Symlinks are handled by the WASI shim; on host
  platforms without symlink support the code copies the target instead.
- Extracted files are not persisted between runs. Downloads are generated on demand by the page
  (ZIP report, JSON log, entropy JSON/PNG). Saved extraction folders on disk are not written
  (browsers cannot write arbitrary directories without user permission).

## 7. UI scope

- One input file per run (native CLI also takes one positional file).
- The web UI does not expose every CLI switch; `-L`, `-E`, `-e`, `-M`, `-c`, `-a`, `-y`, `-x`,
  `-q`, `-v`, `-d`, `-l` are available. `-s` and `--threads` are not.
- Raw CLI text output is shown in a "Raw output" tab; the table view reformats the JSON log with
  decimal and hex offsets and added badges (`Built-in`, `Needs <tool>`, extracted/failed).

## 8. Testing coverage gaps

- Real-browser testing was done in Chromium (Playwright) only; Firefox and Safari were not run.
  Mobile/touch layouts were not tested on devices.
- External extractor parity was not tested with those tools installed natively.
- The GitHub Actions `build-binwalk-wasm.yml` workflow rebuilds native + Wasm on a runner and
  runs the parity suite against the fresh build, then uploads it as a workflow artifact. It does
  not overwrite the committed engine, so the browser-tested artifact stays in the branch; a
  runner rebuild can differ by a few bytes while passing the same parity suite.

## 9. Hosting notes

- Fully static: any static host works (GitHub Pages, Cloudflare Pages, Netlify, Vercel, S3).
  No server-side code, no COOP/COEP, no SharedArrayBuffer.
- If hosted under a subpath, all app URLs are relative (`./wasm/...`, `./samples/...`), so it
  works from a folder as well as a domain root. The AiWebPorts main site proxies the branch
  through its service worker and falls back to the published preview site when offline/proxy
  unavailable.
