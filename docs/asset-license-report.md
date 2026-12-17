# Asset license and attribution report

This report covers every asset and third-party component redistributed by the angr 9.2.99 web port. It is not legal advice; verify requirements for your jurisdiction and distribution model.

## 1. Source code and visual assets

| Component | Origin | License | Commercial use | Redistribution / modification | Attribution requirements | Included license text |
| --- | --- | --- | --- | --- | --- | --- |
| angr 9.2.99 engine (angr, claripy, cle, ailment, archinfo) | https://github.com/angr/angr, PyPI `angr==9.2.99` and sibling packages | BSD 2-Clause | Permitted | Permitted with copyright notice + license text retained | Retain copyright notice, list of conditions and disclaimer in source and binary distributions | `web/assets/licenses/LICENSE-angr.txt`; `LICENSE` files inside each wheel |
| pyvex 9.2.99 (VEX IR lifter, repacked with WebAssembly side module) | https://github.com/angr/pyvex, PyPI `pyvex==9.2.99` | **GNU GPL v2 (GPL-2.0)** - the wheel's `pyvex-9.2.99.dist-info/LICENSE` is the GNU GPL v2 text; VEX IR is GPL-2.0 | Permitted under GPL-2.0 terms | Permitted under GPL-2.0: modified/repacked wheel must keep the license text and notices, mark changes, and provide corresponding source | Keep GPL-2.0 license text and copyright notices; provide corresponding source (upstream pyvex 9.2.99 sdist + `scripts/build_pyvex_wasm.py`) | `pyvex-9.2.99.dist-info/LICENSE` inside `web/wheels/pyvex-9.2.99-py3-none-any.whl` |
| angr-management logo, splash image, icon set, `run-icon.svg` | https://github.com/angr/angr-management resources | BSD 2-Clause (project license) | Permitted | Permitted with notice + license retained | Retain copyright notice and BSD 2-Clause text | `web/assets/licenses/LICENSE-angr-management.txt` |
| Source Code Pro fonts (Regular, Medium, Bold, Italic TTF) | Adobe Source Code Pro via angr-management resources | SIL Open Font License 1.1, Reserved Font Name "Source" | Permitted | Permitted; modified versions may not use the reserved name "Source" | OFL copyright notice and license must accompany the fonts; fonts must not be sold by themselves | `web/assets/licenses/LICENSE-SourceCodePro.txt` |
| Sample `crackme` binary and `testdata/crackme.c` | Written for this port | Test fixture (no third-party code) | n/a | n/a | None | n/a |
| Web workbench source (`web/index.html`, `web/css/app.css`, `web/js/*.js`, `web/py/angr_runner.py`, `scripts/*`, `tests/*`, `site/worker.js`, `server.mjs`) | Written for this port | Follows the repository/project terms | n/a | n/a | None beyond project terms | n/a |
| Screenshots in `docs/screenshots/` | Captured from this port | Same as project | n/a | n/a | n/a | n/a |

### Notes on the BSD 2-Clause assets

The angr and angr-management license files both carry the copyright line of The Regents of the University of California (2015 for angr, 2017 for angr-management) and the standard two-clause BSD text. The port keeps those license files unchanged inside `web/assets/licenses/` and references them from the README. The original images/icons are redistributed unmodified; the angr splash artwork is shown on the boot screen and the logos are used in the UI and README.

### Notes on pyvex (GPL-2.0)

- The upstream pyvex 9.2.99 wheel ships `pyvex-9.2.99.dist-info/LICENSE`, which is the **GNU General Public License version 2** text (VEX IR is GPL-2.0). pyvex is therefore **not** BSD-licensed, unlike angr itself.
- This port repacks pyvex with a WebAssembly build of `libpyvex.so` and two small Python patches (`scripts/build_pyvex_wasm.py`). The GPL-2.0 license file is kept unchanged in the wheel, and the repacked wheel's METADATA records `License: GPL-2.0-only`.
- The corresponding source for the repacked pyvex component is the upstream pyvex 9.2.99 source distribution (https://github.com/angr/pyvex, tag `v9.2.99`) together with `scripts/build_pyvex_wasm.py` and `scripts/pyvex_exports.txt` in this repository.
- Anyone redistributing the site or the wheels must comply with GPL-2.0 for pyvex: keep the license text and notices, mark modifications, and provide the corresponding source (or a written offer). This report is not legal advice.

### Notes on Source Code Pro (OFL 1.1)

- The four TTF files are redistributed **unmodified** (byte-for-byte copies from the angr-management resource bundle), so the Reserved Font Name "Source" restriction does not affect this port.
- The full OFL 1.1 text is shipped as `web/assets/licenses/LICENSE-SourceCodePro.txt`.
- The fonts are not sold separately; they are part of the application UI.

## 2. Third-party Python packages (wheels in `web/wheels/`)

The site ships 37 wheels. Unmodified wheels keep their upstream `*.dist-info` metadata and license files. The repacked wheels (angr, pyvex, capstone, CppHeaderParser, mulpyplexer) keep the upstream license files where present and carry a `License:` field in METADATA; the mulpyplexer wheel includes the BSD-2-Clause `LICENSE` copied from its sdist. The psutil shim is original code written for this port.

| Package / version | Role | License (upstream metadata) | Notes |
| --- | --- | --- | --- |
| angr, claripy, cle, ailment, archinfo 9.2.99 | angr engine | BSD 2-Clause (angr project) | `LICENSE` retained in each wheel; angr repacked with weakpatch no-op and `angr_native.so` removed |
| pyvex 9.2.99 | VEX IR lifter | **GPL-2.0** (GNU GPL v2 text in wheel) | Repacked with wasm `libpyvex.so` and small patches; see copyleft disclosure below |
| capstone 5.0.0.post1 | Disassembler | BSD 3-Clause (Capstone / COSEINC) | `LICENSE.TXT` retained; rebuilt for wasm, repacked |
| z3-solver 5.3.3.0 (pyemscripten wasm32 wheel) | SMT solver | MIT (Microsoft Research / z3) per wheel METADATA; no license file inside the wheel | Official wasm wheel, unmodified |
| networkx 3.4.2 | Graph library (CFG/analyses) | BSD 3-Clause | `LICENSE.txt` retained; unmodified |
| sympy 1.13.3, mpmath 1.3.0 | Symbolic math (claripy simplification) | BSD 3-Clause / BSD 3-Clause | `LICENSE` retained; unmodified |
| pycparser 2.22 | C parser (angr) | BSD 3-Clause | Pinned below the Pyodide lock's 3.0 for compatibility |
| CppHeaderParser 2.7.4 | C++ header parser (angr) | BSD per sdist `PKG-INFO`; no license file in the sdist or wheel | Built locally from sdist; METADATA records `License: BSD` |
| mulpyplexer 0.09 | Multiprocessing helper (angr) | BSD 2-Clause (UC Regents) | Built locally from sdist; `LICENSE` copied into the wheel; METADATA records `License: BSD-2-Clause` |
| psutil 5.9.8+wasm.1 | Memory-statistics shim | Original code written for this port (no upstream psutil code copied) | Not the upstream psutil package; provides only `virtual_memory()` |
| pyelftools 0.32, pefile 2024.8.26, dpkt 1.9.8 | Binary format parsing | Public domain (pyelftools) / MIT (pefile) / BSD (dpkt) | unmodified |
| pyformlang 1.0.13 | Automata library (angr) | MIT | unmodified |
| nampa 0.1.1 | Parser helper (angr) | **LGPL** per wheel METADATA; no license file inside the wheel | Upstream https://github.com/kenoph/nampa; unmodified |
| pydot 4.0.1 | Graphviz interface | MIT (`MIT.txt` and `Python-2.0.txt` in wheel) | unmodified |
| sortedcontainers 2.4.0 | Sorted containers | Apache 2.0 | unmodified |
| cachetools 6.2.1, decorator 5.2.1, future 1.0.0, plumbum 1.9.0, rich 13.9.4, pygments 2.19.2, markdown-it-py 3.0.0, mdurl 0.1.2, gitpython 3.1.45, gitdb 4.0.12, smmap 5.0.2, rpyc 6.0.1 | angr dependencies | MIT / BSD-2-Clause / BSD-3-Clause / BSD / Apache-2.0 per each wheel's METADATA and license files | unmodified; see each `*.dist-info` |
| unique_log_filter 0.1.0 | Log filter (angr) | BSD per wheel classifier; no license file inside the wheel | unmodified |
| itanium_demangler 1.1 | C++ symbol demangler | 0BSD (`LICENSE-0BSD.txt` in wheel) | unmodified |

Pyodide-provided packages (`numpy` 2.4.6 BSD-3-Clause, `cffi` 2.0.0 MIT, `protobuf` 7.34.1 BSD-3-Clause, `bitarray` MIT, `bitstring` 4.4.0 MIT, `micropip` MPL-2.0) are fetched from the official Pyodide 314.0.8 distribution at runtime. Pyodide itself is MPL-2.0 (runtime) with CPython (PSF-2.0) and other components under their own licenses from the Pyodide distribution.

### Copyleft components and license-file gaps

- **pyvex 9.2.99 is GPL-2.0** (not BSD). Its wheel contains the GNU GPL v2 license text. Redistributors of this port must comply with GPL-2.0 for pyvex: retain the license text and notices, mark modifications, and provide corresponding source (upstream pyvex 9.2.99 sdist plus `scripts/build_pyvex_wasm.py` and `scripts/pyvex_exports.txt`).
- **nampa 0.1.1 is LGPL** according to its wheel METADATA. The wheel has no license file; the upstream project is https://github.com/kenoph/nampa. Redistributors should retain the notice and make the corresponding source available.
- **Wheels without a license file:** `CppHeaderParser`, `nampa`, `unique_log_filter`, `z3-solver` and the `psutil` shim do not contain a license file (mulpyplexer now includes its `LICENSE`). Where a file is absent, the license shown above comes from the wheel/sdist metadata or the upstream project. Review the exact upstream terms before commercial redistribution.
- The remaining wheels are permissively licensed according to their wheel metadata and license files. This report is not legal advice.

## 3. Third-party runtime dependency (CDN)

The page loads the Pyodide 314.0.8 runtime from jsDelivr (`https://cdn.jsdelivr.net/pyodide/v314.0.8/full/`). This is a runtime dependency, not a redistributed asset. Its licenses (MPL-2.0 for Pyodide, PSF-2.0 for CPython, and component licenses) apply. For fully self-contained hosting, copy the Pyodide `full/` distribution next to `index.html` and change `PYODIDE_BASE`/import URL in `web/js/worker.js`.

## 4. Assets that cannot legally be redistributed

None of the shipped assets are proprietary or non-redistributable. The copyleft components (pyvex GPL-2.0, nampa LGPL) are redistributable under their license terms with the source and notice obligations described above.

- All images/icons are from angr-management (BSD 2-Clause) and are redistributed with its license text.
- Fonts are OFL 1.1 with the reserved name respected (unmodified files).
- No proprietary, trademark-restricted, or separately licensed third-party media (fonts, icons, artwork) beyond these were found in angr/angr-management resources used by this port.
- The bundled sample binary is generated from source written for this port.

## 5. Attribution summary

When redistributing this port, keep:

1. `web/assets/licenses/LICENSE-angr.txt` (BSD 2-Clause, angr).
2. `web/assets/licenses/LICENSE-angr-management.txt` (BSD 2-Clause, angr-management assets).
3. `web/assets/licenses/LICENSE-SourceCodePro.txt` (SIL OFL 1.1).
4. The GPL-2.0 license text in `web/wheels/pyvex-9.2.99-py3-none-any.whl` (`pyvex-9.2.99.dist-info/LICENSE`) and the corresponding pyvex source (upstream pyvex 9.2.99 + `scripts/build_pyvex_wasm.py`).
5. The LGPL notice and source link for nampa 0.1.1 (https://github.com/kenoph/nampa).
6. The license/notice metadata inside every wheel in `web/wheels/`.
