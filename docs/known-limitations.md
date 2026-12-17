# Known limitations

## Engine and data

1. **Static-code database omitted.** The optional 1.09 GB
   `generic/yara_patterns/static-code/` database is not included. Static-code
   (statically linked library) detection therefore has no signatures.
   `--disable-static-code-detection` is accepted but has nothing to disable.
2. **No OpenSSL or Authenticode.** OpenSSL and `authenticode-parser` are not
   built. PE certificate parsing/verification is skipped; the certificate
   table in the input is left intact. MD5, SHA-1, SHA-256, and CRC32 are
   provided by `engine/wasm/wasm_crypto.cpp` and upstream code.
3. **Single-threaded engine.** The wasm build has no pthreads. RetDec's
   internal `std::thread` timeout is disabled. Timeout and cancel are enforced
   by terminating the Web Worker, which discards its Wasm memory.
4. **LLVM fork version.** The port uses `avast/llvm@a776c2a976...` (2024-04-25
   fork commit) instead of the v5.0 `cmake/deps.cmake` pin `2a1f3d8a...`.
   Primary outputs match stock RetDec v5.0 on all tested cases, but behavior
   on untested inputs may differ.
5. **Only `retdec-decompiler` is built.** Other RetDec CLI tools
   (`retdec-fileinfo`, `retdec-unpacker` CLI, `pat2yara`, etc.) are not
   included. The decompiler's built-in unpacker library is linked in.
6. **PDB parser compiled, UI upload missing.** The engine includes the PDB
   parser, but the page has no PDB file input, so `-p/--pdb` cannot be used
   from the UI.
7. **Fixed browser config.** The page uses
   `engine/support/decompiler-config.json` with `staticSignPaths: []`. Custom
   `--config` files and `--static-code-sigfile` are not exposed.

## UI and CLI coverage

8. **Subset of CLI flags.** The UI exposes the common options listed in
   `docs/feature-compatibility.md`. It does not expose
   `--backend-keep-all-brackets` (supported in `retdec-core.js` but no
   checkbox), `--max-memory`, `--no-memory-limit`, `--cleanup`,
   `--print-after-all`, `--print-before-all`, `--help`, or `--version`.
9. **No batch or multi-file mode.** One file is decompiled per run. Archive
   inputs require selecting a member by index or name; there is no archive
   browser.
10. **No persistent storage.** Results live in page memory until reload.
    There is no localStorage/IndexedDB history and no service worker; a reload
    needs the static server (HTTP cache may help).
11. **Preview truncation.** Text previews are capped at 1,000,000 characters
    per panel. Copy and Download still use the full file.
12. **Log cap.** The UI keeps the latest 5,000 log lines; the Worker keeps the
    latest 4,000 lines for its result payload.

## Resource limits

13. **Input limit.** The UI rejects files larger than 64 MB.
14. **Wasm memory.** Initial memory is 256 MB, maximum 4 GB, stack 16 MB.
    Large inputs or outputs can exhaust memory and fail. Support data adds
    about 51 MB in MEMFS.
15. **Download size.** The engine is about 25 MB (`retdec.wasm`) plus 100 KB
    of JS, and the support pack is 8.4 MB. First load downloads about 33 MB.
16. **No streaming output.** Outputs are collected from MEMFS after the run
    finishes and transferred to the page.

## Browser and hosting

17. **Browser requirements.** Needs WebAssembly, Web Workers,
    `DecompressionStream('gzip')`, `TextDecoder`, and modern JavaScript
    (async/await). Only Chromium was tested; Firefox, Safari, Edge, and mobile
    browsers were not tested.
18. **HTTP(S) required.** Opening `web/index.html` via `file://` will not work
    because Workers and `fetch()` need an HTTP(S) origin.
19. **MIME type.** The host must serve `.wasm` as `application/wasm` (standard
    on common static hosts). No COOP/COEP headers are required.
20. **No server-side processing.** Everything runs in the browser; there is no
    API, job queue, or server-side fallback.

## Security and robustness

21. **Untrusted input.** Decompiling malformed or hostile binaries can trigger
    engine bugs or long runs. Use the timeout and cancel controls. The Worker
    and Wasm heap bound memory, but engine correctness bugs are still possible.
22. **Support tar parser.** The JavaScript unpacker supports only regular
    files and directories in USTAR format (no symlinks, PAX, or GNU long
    names). The shipped support pack fits these limits.
23. **No integrity check at runtime.** The Worker does not verify a hash of
    `support.tar.gz` or `retdec.wasm`; integrity depends on HTTPS and the
    hosting origin. The manifest records hashes for build verification.
