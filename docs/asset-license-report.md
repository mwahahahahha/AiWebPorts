# Asset license and attribution report

This report covers every asset and third-party component redistributed by the angr 9.2.99 web port. It is not legal advice; verify requirements for your jurisdiction and distribution model.

## 1. Source code and visual assets

| Component | Origin | License | Commercial use | Redistribution / modification | Attribution requirements | Included license text |
| --- | --- | --- | --- | --- | --- | --- |
| angr 9.2.99 (Python engine) | https://github.com/angr/angr, PyPI `angr==9.2.99` and sibling packages (claripy, cle, ailment, archinfo, pyvex) | BSD 2-Clause | Permitted | Permitted with copyright notice + license text retained | Retain copyright notice, list of conditions and disclaimer in source and binary distributions | `web/assets/licenses/LICENSE-angr.txt` |
| angr-management logo, splash image, icon set, `run-icon.svg` | https://github.com/angr/angr-management resources | BSD 2-Clause (project license) | Permitted | Permitted with notice + license retained | Retain copyright notice and BSD 2-Clause text | `web/assets/licenses/LICENSE-angr-management.txt` |
| Source Code Pro fonts (Regular, Medium, Bold, Italic TTF) | Adobe Source Code Pro via angr-management resources | SIL Open Font License 1.1, Reserved Font Name "Source" | Permitted | Permitted; modified versions may not use the reserved name "Source" | OFL copyright notice and license must accompany the fonts; fonts must not be sold by themselves | `web/assets/licenses/LICENSE-SourceCodePro.txt` |
| Sample `crackme` binary and `testdata/crackme.c` | Written for this port | Test fixture (no third-party code) | n/a | n/a | None | n/a |
| Web workbench source (`web/index.html`, `web/css/app.css`, `web/js/*.js`, `web/py/angr_runner.py`, `scripts/*`, `tests/*`, `site/worker.js`, `server.mjs`) | Written for this port | Follows the repository/project terms | n/a | n/a | None beyond project terms | n/a |
| Screenshots in `docs/screenshots/` | Captured from this port | Same as project | n/a | n/a | n/a | n/a |

### Notes on the BSD 2-Clause assets

The angr and angr-management license files both carry the copyright line of The Regents of the University of California (2015 for angr, 2017 for angr-management) and the standard two-clause BSD text. The port keeps those license files unchanged inside `web/assets/licenses/` and references them from the README. The original images/icons are redistributed unmodified; the angr splash artwork is shown on the boot screen and the logos are used in the UI and README.

### Notes on Source Code Pro (OFL 1.1)

- The four TTF files are redistributed **unmodified** (byte-for-byte copies from the angr-management resource bundle), so the Reserved Font Name "Source" restriction does not affect this port.
- The full OFL 1.1 text is shipped as `web/assets/licenses/LICENSE-SourceCodePro.txt`.
- The fonts are not sold separately; they are part of the application UI.

## 2. Third-party Python packages (wheels in `web/wheels/`)

The site ships 37 wheels. Each wheel keeps its own upstream `*.dist-info` metadata including license files; the port did not strip license metadata. The main components:

| Package / version | Role | License (upstream metadata) | Notes |
| --- | --- | --- | --- |
| angr, claripy, cle, pyvex, ailment, archinfo 9.2.99 | angr engine | BSD 2-Clause (angr project) | angr, pyvex repacked with wasm sides / small patches; license texts retained in wheels |
| capstone 5.0.0.post1 | Disassembler | BSD 3-Clause (Capstone / COSEINC) | Rebuilt for wasm, repacked; Python binding and license metadata retained |
| z3-solver 5.3.3.0 (pyemscripten wasm32 wheel) | SMT solver | MIT (Microsoft Research / z3) | Official wasm wheel, unmodified |
| networkx 3.4.2 | Graph library (CFG/analyses) | BSD 3-Clause | unmodified |
| sympy 1.13.3, mpmath 1.3.0 | Symbolic math (claripy simplification) | BSD 3-Clause / BSD 3-Clause | unmodified |
| pycparser 2.22 | C parser (angr) | BSD 3-Clause | Pinned below the Pyodide lock's 3.0 for compatibility |
| CppHeaderParser 2.7.4, mulpyplexer 0.09, psutil 5.9.8+wasm.1 | Helpers | BSD / BSD / BSD-3-Clause-derived shim | Built locally from sdist/source; license headers retained |
| pyelftools 0.32, pefile 2024.8.26, dpkt 1.9.8 | Binary format parsing | Public Domain (pyelftools) / MIT (pefile) / BSD 3-Clause (dpkt) | unmodified |
| pyformlang 1.0.13, nampa 0.1.1, pydot 4.0.1, sortedcontainers 2.4.0, cachetools 6.2.1, decorator 5.2.1, future 1.0.0, plumbum 1.9.0, rich 13.9.4, pygments 2.19.2, markdown-it-py 3.0.0, mdurl 0.1.2, gitpython 3.1.45, gitdb 4.0.12, smmap 5.0.2, rpyc 6.0.1, unique_log_filter 0.1.0, itanium_demangler 1.1 | angr dependencies | permissive licenses according to each wheel's METADATA (MIT / BSD / Apache-2.0) | unmodified; check individual `*.dist-info/METADATA` for exact terms |

Pyodide-provided packages (`numpy` 2.4.6 BSD-3-Clause, `cffi` 2.0.0 MIT, `protobuf` 7.34.1 BSD-3-Clause, `bitarray` MIT, `bitstring` 4.4.0 MIT, `micropip` MPL-2.0) are fetched from the official Pyodide 314.0.8 distribution at runtime. Pyodide itself is MPL-2.0 (runtime) with CPython (PSF-2.0) and other components under their own licenses from the Pyodide distribution.

No GPL/AGPL/LGPL-licensed component was intentionally added to `web/wheels/`. If you redistribute the site commercially, review the exact license text in each wheel's `*.dist-info` directory; some wheels were not individually audited beyond their published metadata.

## 3. Third-party runtime dependency (CDN)

The page loads the Pyodide 314.0.8 runtime from jsDelivr (`https://cdn.jsdelivr.net/pyodide/v314.0.8/full/`). This is a runtime dependency, not a redistributed asset. Its licenses (MPL-2.0 for Pyodide, PSF-2.0 for CPython, and component licenses) apply. For fully self-contained hosting, copy the Pyodide `full/` distribution next to `index.html` and change `PYODIDE_BASE`/import URL in `web/js/worker.js`.

## 4. Assets that cannot legally be redistributed

None were identified among the shipped assets:

- All images/icons are from angr-management (BSD 2-Clause) and are redistributed with its license text.
- Fonts are OFL 1.1 with the reserved name respected (unmodified files).
- No proprietary, trademark-restricted, or separately licensed third-party media (fonts, icons, artwork) beyond these were found in angr/angr-management resources used by this port.
- The bundled sample binary is generated from source written for this port.

## 5. Attribution summary

When redistributing this port, keep:

1. `web/assets/licenses/LICENSE-angr.txt` (BSD 2-Clause, angr).
2. `web/assets/licenses/LICENSE-angr-management.txt` (BSD 2-Clause, angr-management assets).
3. `web/assets/licenses/LICENSE-SourceCodePro.txt` (SIL OFL 1.1).
4. The license/notice metadata inside every wheel in `web/wheels/`.
