# Asset license and attribution report

## 1. Summary

All included RetDec engine code, support data, and third-party components use
permissive or weak-copyleft licenses (MIT, BSD-3-Clause, zlib/libpng,
UIUC/NCSA, Apache-2.0, and MPL-2.0 for Eigen). No GPL, AGPL, or commercial-only
assets are included in the built engine; the optional Keystone Engine (GPLv2
with a FOSS exception) is disabled and not compiled. No original assets were
found that cannot be redistributed.

The main obligations are attribution and notice preservation:

- Keep the RetDec MIT copyright and license text.
- Keep the PELib zlib/libpng license text.
- Keep the third-party notices in `LICENSE-THIRD-PARTY`.
- Keep the Emscripten license notice for the generated JS/Wasm runtime.
- Keep the support data `LICENSE` inside `support.tar.gz`.
- Preserve copyright notices in source files and generated artifacts.

## 2. Component licenses

| Component | Where used | License | Copyright / attribution | Included in repo |
| --- | --- | --- | --- | --- |
| RetDec v5.0 engine and libraries | `web/engine/retdec.js`, `retdec.wasm` | MIT | Copyright (c) 2017 Avast Software | `LICENSE` |
| RetDec support data (types, YARA rules, ordinals, config) | `web/engine/support.tar.gz` | MIT (support `LICENSE` is identical to RetDec `LICENSE`) | Copyright (c) 2017 Avast Software | `LICENSE`; `support/LICENSE` inside archive |
| PELib | Compiled into engine | zlib/libpng | Copyright (c) 2004–2006 Sebastian Porst | `LICENSE-PELIB` |
| Capstone Engine 5.0-rc2 | Compiled into engine | BSD-3-Clause | Copyright (c) 2013, Nguyen Anh Quynh and contributors | `LICENSE-THIRD-PARTY` (section 1) |
| LLVM 8 fork | Compiled into engine | UIUC/NCSA (LLVM 8 license) | Copyright (c) 2003–2018 University of Illinois at Urbana-Champaign | `LICENSE-THIRD-PARTY` (section 5) |
| YARA 4.2.0-rc1 | Compiled into engine; native `yarac` used at build time | BSD-3-Clause | Copyright (c) 2007–2021 The YARA Authors | `LICENSE-THIRD-PARTY` (section 9) |
| yaramod | Compiled into engine | MIT | Avast Software / yaramod authors | `LICENSE-THIRD-PARTY` (section 10) |
| TLSH | Compiled into engine | Apache-2.0 OR BSD-2-Clause (dual) | Trend Micro | `LICENSE-THIRD-PARTY` (section 12) |
| stb | Compiled into engine | MIT / public domain (stb license) | Sean Barrett | `LICENSE-THIRD-PARTY` |
| TinyXML-2 | Compiled into engine | zlib | Lee Thomason | `LICENSE-THIRD-PARTY` |
| RapidJSON | Compiled into engine | MIT | Tencent | `LICENSE-THIRD-PARTY` |
| Elfio | Compiled into engine | MIT | Serge Lamikhov-Center | `LICENSE-THIRD-PARTY` |
| Eigen | Compiled into engine | MPL-2.0 | Eigen authors | `LICENSE-THIRD-PARTY` |
| Keystone Engine | **Not included** (disabled) | GPLv2 with FOSS exception (dual commercial) | Keystone authors | Not shipped; notice text remains in `LICENSE-THIRD-PARTY` |
| whereami | Not compiled on wasm (patched out) | MIT | Gregory Pakosz | `LICENSE-THIRD-PARTY` |
| Emscripten runtime (musl, libc++, compiler-rt, JS glue) | `retdec.js`, `retdec.wasm` | MIT and UIUC/NCSA | Emscripten authors and respective projects | `licenses/EMSCRIPTEN-LICENSE` |
| OpenSSL | **Not included** (replaced by `wasm_crypto.cpp`) | — | — | Not shipped |
| authenticode-parser | **Not included** (disabled) | — | — | Not shipped |
| static-code YARA database | **Not included** (size) | MIT (RetDec support) | Avast Software | Not shipped |

The full texts for the RetDec third-party components are in
`LICENSE-THIRD-PARTY` (54 KB). The Emscripten license text is in
`licenses/EMSCRIPTEN-LICENSE`. Eigen is MPL-2.0 (file-level copyleft); its
source is unmodified and its notice is kept in `LICENSE-THIRD-PARTY`.

## 3. Original assets and redistribution

- **RetDec engine and libraries**: MIT permits use, modification, and
  redistribution with the copyright and permission notice. The port modifies
  a small number of files (documented in `docs/porting-strategy.md`) and
  compiles them to wasm; the modified source is reproducible from the upstream
  v5.0 tag plus `engine/patches/`.
- **Support data**: distributed under the RetDec support MIT license. The
  browser pack keeps the license file and version metadata. The 1.09 GB
  `static-code` database is omitted for size, not because of a license
  restriction.
- **YARA rules**: part of RetDec support data. They are compiled from the
  original `.yara` sources with the same YARA 4.2.0-rc1 compiler; compiled
  files are byte-identical to the stock release.
- **Test samples**: `testdata/crackme.c` and the ELF binaries compiled from it
  are project test fixtures. `tests/fixtures/tiny_*.bin` are handcrafted
  machine-code sequences. No third-party content is included.
- **UI assets**: `web/favicon.svg`, the inline SVG logo, CSS, and JavaScript
  were created for this port. No third-party icons, images, or fonts are used;
  the UI uses the browser's system font stack.

## 4. Attribution in the application

- The page footer states: "Engine: Avast RetDec v5.0 (MIT license), compiled
  from original C++/LLVM source to WebAssembly."
- The header links to the upstream RetDec repository.
- The repository root contains `LICENSE`, `LICENSE-PELIB`,
  `LICENSE-THIRD-PARTY`, and `licenses/EMSCRIPTEN-LICENSE`.
- The support archive contains `support/LICENSE`, `support/version.txt`, and
  `support/version-yarac.txt`.

## 5. Items that cannot be redistributed

None identified in the included set. The following upstream items are not
included:

- OpenSSL and authenticode-parser code (not compiled into the wasm build).
- The optional `static-code` YARA database (omitted for size).
- Upstream PDF papers and non-decompiler CLI tools (not part of the web app).

If a future build re-enables OpenSSL, Authenticode, or the static-code
database, review their licenses and add the corresponding notices before
redistribution.
