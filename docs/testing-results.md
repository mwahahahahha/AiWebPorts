# Testing results

All tests were run on 2026-12-17 in the cloud Linux workspace (Node 24, Python 3.12/3.14, Chromium through the Freebuff preview browser) and against the deployed Freebuff Sites preview.

## 1. Automated regression test — engine level

Command: `cd tests && npm install && npm test` (Node + Pyodide 314.0.8, same wheels and `web/py/angr_runner.py` as the browser).

Result: **10/10 checks passed in 11.4 s** (total wall time including Pyodide boot, wheel install and angr import).

| Check | Result |
| --- | --- |
| angr 9.2.99 imports under Pyodide (CPython 3.14) | PASS |
| cle loads `crackme` ELF64 PIE: entry 0x401060, base 0x400000, AMD64, little-endian, 17,600 bytes, sha256 `5bf473ff…e9188` | PASS |
| Strings view lists 13 clean strings including `OK`, `Nope`, `/lib64/ld-linux-x86-64.so.2`, no `td` noise | PASS |
| CFGFast: 24 functions, 17 call edges, 49 blocks, 13 strings, graph not truncated; `main` at 0x4011bc (87 B, 7 blocks) calls `verify` | PASS |
| Disassembly: 25 instructions, 7 blocks, first `endbr64` at 0x4011bc, `push` bytes `55`; references decode to `verify`, string `"OK"`@0x402004, `"Nope"`@0x402007, local block 0x4011fd | PASS |
| AIL decompiler output for `main`: 15 lines, matches native angr 9.2.99 (`int main(unsigned long a0, struct_0 *a1)`, `verify(a1->field_8)`, `puts("OK");`, `puts("Nope");`) | PASS |
| Hex view at 0x402004 reads `4f 4b 00 4e 6f 70 65 00` ("OK\0Nope\0") | PASS |
| Symbolic execution of `verify` (8 bytes, printable ASCII + non-zero): `found=true`, 8 printable bytes, `ret_value=1`; independent JS djb2-xor checksum of the key equals `0x1a2b3c4d` (so the native `crackme` prints `OK`) | PASS |
| Python console captures stdout from `print(p.arch.name, hex(p.entry), len(cfg.kb.functions))` → `AMD64 0x401060 26` | PASS |
| Loading a non-binary text file raises a cle loader error and the previously loaded project still runs CFGFast (24 functions) | PASS |

`tests/browser-smoke.mjs` (Playwright + Chromium against `server.mjs`) is included as the repeatable browser smoke test. It was syntax-checked and its assertions were verified against the live page in the cloud preview browser, but the script itself could not be executed in this sandbox: the downloaded Playwright Chromium binary requires system libraries (`libglib-2.0.so.0`) that are not installed here. The equivalent checks were executed through the cloud preview browser automation described below. To run it locally: `cd tests && npm install && npx playwright install chromium && npm run test:browser` (or `SITE_URL=https://... npm run test:browser`).

## 2. Native comparison

Native reference: venv with `angr==9.2.99`, `z3-solver==5.3.3`, Python 3.12.

| Item | Native angr 9.2.99 | Web port (Pyodide) |
| --- | --- | --- |
| CFGFast (`normalize=True`) on `crackme` | 24 functions, 17 call edges, 49 blocks, 13 strings (after string clean-up) | Same |
| `main` disassembly | 25 instructions, 7 blocks | Same |
| AIL decompile of `main` | 15 lines, 274 chars | Same text, 274 chars |
| Symbolic execution of `verify` printable+nonzero | Found printable 8-byte key in 1.90 s (e.g. `x28;)!8Q`), native `./crackme 'x28;)!8Q'` prints `OK` | Found printable 8-byte key in ~2.3 s (z3 deterministic: `!bCyf"*_`), native `./crackme '!bCyf"*_'` prints `OK` |
| Non-printable solution check | Raw bytes key verified natively | Browser run with printable off earlier produced binary bytes `95800d6e20c461db`; `./crackme $'\x95\x80\x0d\x6e\x20\xc4\x61\xdb'` printed `OK` |

## 3. Browser tests (real Chromium, local server)

Environment: `node server.mjs` on port 3003, Chromium preview browser. Desktop viewport 1440×900 unless stated.

| # | Test | Result |
| --- | --- | --- |
| 1 | Boot + auto-load bundled `crackme` | PASS — boot steps all done, 24 functions, selected `main`, log shows CFG 0.131 s, 49 blocks, 13 strings. No page errors. |
| 2 | Disassembly view | PASS — 25 rows, 7 block headers, references `__libc_start_main`, `puts`, `verify`, local blocks, strings `"OK"` and `"Nope"`. Screenshot `disassembly.png`. |
| 3 | Decompiler view for `main` | PASS — 15 lines, 0.507 s, text matches native (see above). Screenshot `decompiler.png`. |
| 4 | Hex view navigation | PASS — 16 rows; Next moves 0x4011bc → 0x4012bc; typing 0x401193 + Enter jumps and highlights one byte; string jump opens 0x402004 with selected byte. Screenshot `hex.png`. |
| 5 | Strings view | PASS — 21 rows before clean-up, 13 rows after section whitelist; filter `ok` shows 1 row (`OK`); clicking `OK` jumps to hex 0x402004 with one selected byte. Screenshot `strings.png` (after clean-up). |
| 6 | Call graph (crackme) | PASS — 24 nodes, 17 edges, fit k=0.73; single click on canvas selects `verify`; double-click on `main` switches to Disassembly with `main` selected. Screenshot `callgraph.png`. |
| 7 | Call graph (stripped `true.elf`) | PASS — 215 nodes, 221 edges; wide layers wrapped into rows, fit k=0.32; readable overview with selected `main` and its callees highlighted. Screenshot `callgraph-large.png`. |
| 8 | Symbolic execution (printable ASCII default) | PASS — form defaults to `verify`, 8 bytes, printable + non-zero; wall time 2.35 s, result `2162437966222a5f` / `!bCyf"*_`, eax=1, 13 steps, 1 found state. Screenshot `symexec-form.png`, `symexec.png`. |
| 9 | Python console | PASS — preset `p.arch.name` prints `'AMD64'`; custom snippet prints `0x401060 AMD64 26` and `claripy.BVS('x', 32) + 5 == 42` as a symbolic Bool. Screenshot `console.png`. |
| 10 | Open binary: `/usr/bin/true` (26,936 bytes, stripped ELF) | PASS — file input load + CFG in 2.66 s wall; 215 functions, 221 call edges, 867 blocks, 111 strings; disassembly shows 317 instructions in `main`; long instruction bytes are truncated with full value in tooltip (no column overlap). Screenshot `load-true.png`. |
| 11 | Open invalid file (`crackme.c`) | PASS — error toast shows cle message "Unable to find a loader backend…"; previous project (`true.elf`) and CFG stay usable. |
| 12 | "Load sample crackme" toolbar button | PASS — reloads sample and CFG in 0.57 s. |
| 13 | Narrow viewport 500×631 | PASS — responsive layout: compact top bar, horizontally scrollable function chips, 2-row binary bar, all six tabs fit, 241 px view area, 162 px dock; no horizontal page scroll. Screenshot `disassembly-mobile.png`. |
| 14 | Console/network health | No uncaught page errors observed in browser automation; wheel and runner requests returned 200; invalid loads log a traceback to the log panel by design. |

Bugs found and fixed during testing:

- Mobile/narrow layout expanded the grid to 3713 px because the sidebar lacked `min-width: 0`; fixed with `min-width: 0` and `minmax(0, 1fr)` plus compact mobile styles.
- Decompiler footer escaped the constraint summary HTML; fixed.
- Instruction bytes column (112 px) overlapped mnemonics for 8+ byte x86 instructions on stripped binaries; widened to 134 px and truncated display to 8 bytes with ellipsis + full tooltip.
- Call graph placed 200+ uncalled functions in one very wide row, shrinking the fit scale to near zero; wide layers now wrap into rows (fit k 0.05 → 0.32 on `true.elf`).
- Strings list contained ELF header/symbol-table noise (`td`, `zR`); fixed with section whitelist and short-run rule (21 → 13 strings on `crackme`).
- Symbolic execution originally returned non-printable keys; added printable-ASCII constraint (default on) so the key can be typed into the program, verified natively with `./crackme`.
- `graph_truncated` compared graph nodes against all functions including unresolved stubs; now compares against displayed functions.
- Endianness was shown as `le`; now `little`/`big`.

## 4. Deployed site tests (Freebuff Sites preview)

URL: https://angr-9-2-99-web-port-kukctc-preview.freebuff.site (preview environment; production not published).

- `GET /healthz` → 200 `{"ok":true,"service":"angr-web-port"}`.
- `GET /` → 200 `text/html`, `Cache-Control: no-cache`, `Accept-Ranges: bytes`.
- `Range: bytes=0-15` on `/wheels/angr-9.2.99-py3-none-any.whl` → 206 with `Content-Range: bytes 0-15/3551337`.
- `/wheels/z3_solver-…wasm32.whl` → 200, 6,705,560 bytes, `application/octet-stream`, `Cache-Control: public, max-age=604800`.
- `/samples/crackme` SHA-256 identical to the local file.
- Final deployment (after all fixes): cold browser load to analysed sample in about 10 s in Chromium, auto-loaded `crackme`, 24 functions, 49 blocks, 17 call edges, 13 strings, `endian: little`; ran symbolic execution → `!bCyf"*_` with `eax=1` in about 2 s. The site also serves `/docs/technical-report.md` (200, text/markdown) and `/docs/screenshots/*.png`. Screenshots `site-live.png` and `site-live-symexec.png`.
- The preview environment is published (`published: true` via Sites inspect); the production environment is not published.

## 5. GitHub branch sync

The `angr` branch of `mwahahahahha/AiWebPorts` was created from `main` and populated by the `Sync sources and prebuilt artifacts` GitHub Actions workflow. Verified via the GitHub API: the latest sync commit on the branch contains 103 files: 38 text sources/scripts/configs/tests/reports, 37 wheels, 17 asset files, 13 screenshots, the sample ELF, `site/worker.js`, `site/site-id.txt`, `sites-manifest.json`, `server.mjs` and the workflow itself. The workflow downloads the source archive and binary artifacts from the preview deployment; a local dry run of the same steps (`pull_artifacts_from_site.py` into an extracted archive) produced 37 wheels, 17 assets, 13 screenshots and a sample ELF with the expected SHA-256. The workflow cannot modify `.github/workflows/*` with `GITHUB_TOKEN`, so the workflow file in the archive must stay identical to the branch copy.

## 6. Worker unit checks

`site/worker.js` was exercised against a mock `env.ASSETS` (Node 24) before deployment: root `/`, `/healthz`, byte range (206), suffix range, invalid range (416), HEAD with Range, POST (405), missing file (404), JS no-cache header, wheel long-cache header. All behaved as expected.

## 7. Not tested / residual risk

- Firefox, Safari and real mobile browsers.
- Local execution of `tests/browser-smoke.mjs` in this sandbox (Playwright Chromium needs `libglib-2.0.so.0`, which is not installed); the same checks were run in the cloud preview browser.
- Binaries larger than ~27 KiB / 215 functions in the browser (CFGFast time and call graph readability will degrade; the interactive graph caps at 350 nodes).
- Non-x86-64 binaries at runtime (the Capstone backends are compiled in, but loading/running ARM/AArch64/MIPS/PPC/SystemZ/RISC-V inputs in the browser was not tested).
- PE, Mach-O, raw blob/firmware loaders (cle supports them in principle).
- Symbolic execution of functions other than `verify` (functions with loops or without a return path may exhaust the 80-step limit; the Python console gives full control).
- Long-running memory behaviour (Pyodide heap growth over many large CFG/decompile/symexec runs was not stress-tested).
