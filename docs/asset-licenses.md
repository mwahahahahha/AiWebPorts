# Asset licence and attribution report

> This is a factual engineering report, not legal advice. It records what was inspected in the upstream repositories and how each asset is used here.

## 1. Licence of this port

- **Wireshark Web** is released under the **GNU General Public License, version 2 or (at your option) any later version (GPL-2.0-or-later)**.
- Full licence text: [LICENSE](../LICENSE) (copied verbatim from Wireshark's `COPYING`), also served at `public/licenses/WIRESHARK-GPL-2.0.txt` and `public/licenses/gpl-2.0-standalone.html`.
- The port is a derivative work because it executes Wireshark/Wiregasm under GPL-2.0-or-later. Corresponding source is published on the `Wireshark` branch of `mwahahahahha/AiWebPorts`; the buildable source plus `.github/workflows` regenerates `web/`.
- GPL-2.0-or-later permits commercial use, modification and redistribution provided the licence terms are met (source availability, licence notices, no additional restrictions, no warranty). The software is provided **without warranty**.

## 2. Component-by-component findings

| Component / asset group | Files | Upstream licence | Commercial use | Modification / redistribution | Attribution / notices shipped |
| --- | --- | --- | --- | --- | --- |
| Wireshark 5.0.0 engine (as compiled in Wiregasm) | `wiregasm.wasm.gz`, `wiregasm.data.gz` | **GPL-2.0-or-later** (Wireshark `COPYING`) | Allowed under GPL | Must stay GPL-compatible; source available via Wireshark + Wiregasm repos | `LICENSE`, `NOTICE`, `public/licenses/WIRESHARK-GPL-2.0.txt`, About dialog, README |
| Wiregasm 2.1.0 runtime (`@goodtools/wiregasm`) | engine loader/wrapper compiled into worker bundle; engine files | **GPL-2.0-or-later** (Wiregasm `LICENSE`; SPDX headers on sources) | Allowed under GPL | Same as above | `NOTICE`, `public/licenses/WIREGASM-GPL-2.0.txt`, footer link |
| Wireshark SVG icons | 98 files in `public/icons/ws/` | **GPL-2.0-or-later** as part of Wireshark; Wireshark's `resources/svg_icons/README.adoc` tracks each glyph. Most are from **Microsoft Fluent System Icons (MIT)**, some are modified Fluent glyphs, some are original Wireshark drawings (e.g. capture-start.svg, file-close.svg, file-reload.svg designed by Aaron Null; custom find icons). | Fluent glyphs: MIT allows commercial use. Wireshark/GPL parts: allowed under GPL. | GPL parts redistribute under GPL; MIT parts require MIT notice. Files are unmodified copies. | `NOTICE`, `public/licenses/FLUENT-MIT.txt`, `docs/upstream-svg-icons-README.adoc` (verbatim upstream icon provenance list). |
| Wireshark logo (`wslogo.svg`) and derived `wslogo-outlined.svg` | 2 files | **GPL-2.0-or-later** as part of Wireshark (`resources/wslogo.svg`) | Allowed under GPL; **trademark** rights are separate | GPL allows modification; derived file toggles layers only and is documented | `NOTICE`, `LICENSE`; trademark disclaimer below |
| Wireshark application icons (`wsicon32/64/256.png`) | 3 files | **GPL-2.0-or-later** (Wireshark `resources/icons`); classic Wireshark icon by Elliott Aldrich per `resources/README.adoc` | Allowed under GPL; trademark rights separate | Byte-identical copies | `NOTICE`, `LICENSE`; also used as AiWebPorts app tile icon |
| Sample captures (`http.cap`, `dhcp.pcap`, `dns_port.pcap`, `tftp_rrq.pcap`, `http2-16-ssl.pcapng`) | 5 files | No explicit per-file licence inside the files. Distributed by Wiregasm (`samples/README.md`) under its GPL-2.0-or-later repository with a pointer to Wireshark wiki SampleCaptures. They are unmodified public test captures. | See caveat below | Redistributed unmodified as demo/test fixtures | `NOTICE`, this report, [asset-inventory.md](asset-inventory.md). |
| Fluent System Icons MIT notice | `public/licenses/FLUENT-MIT.txt` | **MIT** | Yes | Requires copyright + permission notice | Included in `public/licenses/` and `NOTICE` |
| Vue 3 runtime (`vue`, `@vue/*`) | bundled in main JS | MIT | Yes | Notice required | vue MIT notice shipped as `public/licenses/VUE-MIT.txt` (same MIT text as `@vue/*` runtime packages) and preserved in bundle headers |
| Vite / Rollup / esbuild | build dependencies | MIT | Yes | Not needed for runtime redistribution; notices in packages | `node_modules` |
| TypeScript | build dependency | Apache-2.0 | Yes | Notice requirements apply to redistribution of TypeScript code; only compiler output is shipped | `node_modules`; not bundled at runtime |

## 3. Repositories researched but not reused

| Repository | Licence found | Handling |
| --- | --- | --- |
| `wireshark/wireshark` | GPL-2.0-or-later | Source of reference, engine upstream, icons, logos, licence text. |
| `good-tools/wiregasm` | GPL-2.0-or-later | Engine reused via npm package; sample captures reused verbatim. No Wiregasm UI code copied. |
| `good-tools/good-tools` | MIT (root `LICENSE`) | Inspected for background and feature ideas only; **no code copied**. |
| `good-tools/webshark` | AGPL-3.0-or-later | Inspected as an alternative; **not reused** — no code or assets copied. AGPL was avoided to keep this port under GPL-2.0-or-later only. |

## 4. Items with special conditions / caveats

### 4.1 Wireshark name and logo (trademark)
The Wireshark name and shark-fin logo are trademarks of the Wireshark Foundation. GPL covers copyright in the logo files, not trademark rights. This port uses the original name/logo only to identify the upstream software being ported and the app's origin, includes an explicit disclaimer (“Not affiliated with the Wireshark Foundation”), and does not imply endorsement. Anyone redistributing a modified version should review trademark policy before using the Wireshark name/logo as their own branding.

### 4.2 Fluent System Icons (MIT)
Wireshark's SVG icon set mixes Fluent glyphs and original Wireshark drawings. The MIT licence requires the copyright and permission notice to accompany copies of the Fluent glyphs; `public/licenses/FLUENT-MIT.txt` and the `NOTICE` file provide it. The per-icon mapping (which icon came from which Fluent asset, which is modified, which is original) is recorded upstream in [upstream-svg-icons-README.adoc](upstream-svg-icons-README.adoc). We did not relicense or remove any notices from the SVG files.

### 4.3 Sample captures
The five sample captures are unmodified copies of `wiregasm/samples/`, whose README points to <https://wiki.wireshark.org/SampleCaptures>. They are standard public test captures used by Wireshark/Wiregasm for testing and demos. No separate licence file accompanies them in the Wiregasm package; they are redistributed here as unmodified test data under the GPL-2.0-or-later Wiregasm distribution, with provenance recorded in `NOTICE` and the asset manifest. If you redistribute the app commercially and need stricter provenance, replace or remove `public/samples/` and the welcome-page sample list; the app still works with user-opened captures. No capture data from users is collected or uploaded.

### 4.4 Derived logo
`wslogo-outlined.svg` is a layer-visibility edit of the GPL-2.0-or-later `wslogo.svg`. It is distributed under the same licence, with the transformation script published (`scripts/derive-logo.mjs`) so the change is transparent and reproducible.

### 4.5 Fonts
No font files are shipped. The UI uses the browser's system font stack. The upstream `wslogo.svg` references Bitstream Vera Sans/Luxi Sans in its hidden text layer; those fonts are not distributed here, which is why the outlined path layer is used instead.

## 5. Files inspected for licence evidence

- `research/wireshark-src/COPYING` → GPL-2.0 text (matches `public/licenses/WIRESHARK-GPL-2.0.txt`).
- `research/wireshark-src/resources/README.adoc` → application icon descriptions (wsicon*.png; credits Aaron Null / Elliott Aldrich).
- `research/wireshark-src/resources/svg_icons/README.adoc` → icon sources: Fluent System Icons + original/modified icons; copied to `docs/upstream-svg-icons-README.adoc`.
- `research/wiregasm/LICENSE`, `package.json` → GPL-2.0-or-later.
- `research/wiregasm/samples/README.md` → SampleCaptures provenance.
- `research/good-tools/LICENSE` → MIT.
- `research/webshark/LICENSE` → AGPL-3.0; not reused.
- `node_modules/@goodtools/wiregasm/LICENSE` → GPL-2.0; `dist/engine.json` version/hash evidence.

## 6. Attribution checklist for redistributors

1. Keep `LICENSE`, `NOTICE`, `public/licenses/*` and `docs/upstream-svg-icons-README.adoc` with any source or binary redistribution.
2. Provide corresponding source for the GPL-2.0-or-later parts (the `Wireshark` branch + upstream Wireshark/Wiregasm sources).
3. Keep the Wireshark Foundation non-affiliation disclaimer and do not use the Wireshark logo as your own product branding.
4. Preserve the Fluent MIT notice for the icon glyphs.
5. Do not add licence restrictions that conflict with GPL-2.0-or-later (e.g. do not relicense the combined app as AGPL-only or proprietary).
