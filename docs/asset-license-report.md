# Asset License and Attribution Report (Phase 4.1)

This report records the licenses of all third-party material included in or reused by Frida
Web. It is an engineering summary, not legal advice.

## 1. Upstream Frida

- **Project:** Frida — https://github.com/frida/frida (snapshot 17.32.1, commit
  `ca8bd8f32cbea6fbf02d4444c5de94d8b9a46b4c`).
- **License:** `COPYING` is the **wxWindows Library Licence, Version 3.1** — functionally
  LGPL-2.0-or-later with the wxWindows exception, permitting distribution of binaries under
  other terms when the licence conditions are met. Frida's source headers carry the same
  licence notice.
- **What is reused from Frida here:**
  - Brand identity: official Frida wordmark `logotype.svg` (retrieved from
    `https://frida.re/img/logotype.svg` on 2026-12-17, stored as `public/frida-logo.svg`)
    and favicon `favicon.ico` (retrieved from `https://frida.re/favicon.ico` on 2026-12-17;
    stored as `public/favicon.ico`, byte-identical to upstream
    `subprojects/frida-tools/apps/tracer/public/favicon.ico`).
  - Compatibility targets: Frida 17.32.1 scripting API names/semantics, CLI banner, help
    text and `frida-trace` output format, plus CLI magic-command names, reproduced for
    interoperability and authentic behaviour. These are functional interfaces and short
    UI strings, not copied source files.
  - Frida version string `17.32.1` and protocol knowledge (through the separately licensed
    `frida-web-client-browserify` dependency).
- **What is NOT included:** no Frida native binaries, no frida-gum/frida-core source files,
  no `frida-python` or `frida-tools` source code are bundled in `web/` or this repository.
- **LGPL compliance note:** because no Frida binaries are distributed here, the LGPL
  relinking obligations for Frida binaries do not attach to this port's bundle. The Frida
  project is credited prominently in the app's About dialog, README and docs. The port code
  itself is MIT licensed.
- **Trademark note:** the Frida name and logo identify the Frida project (originally by
  NowSecure / Frida contributors). Open-source licenses do not grant trademark rights. The
  original logotype and favicon are used nominatively to identify this as a port of Frida
  and to preserve its appearance. If a distributor needs independent trademark clearance,
  replace `public/frida-logo.svg` and `public/favicon.ico` with their own branding.

## 2. reFrida (web IDE base)

- **Project:** reFrida — https://github.com/zahidaz/refrida (MIT, © 2025 reFrida
  contributors; snapshot used: commit `f29f2393c7ca74a880e5ebc71c18faa7315f7282`).
- **License text:** preserved verbatim in `LICENSE-REFRIDA.md`; MIT notice also kept in
  `LICENSE.md`.
- **Reuse:** UI shell (React components, Zustand stores, templates, utility scripts,
  tests, CSS tokens, build/test configuration). Modified for Frida branding, Browser Lab,
  terminal mode and storage keys; modifications remain MIT. MIT requires keeping the
  copyright and permission notice — satisfied by `LICENSE-REFRIDA.md` / `LICENSE.md`.

## 3. frida-web-client-browserify

- **Project:** https://github.com/zahidaz/frida-web-client-browserify — **MIT**.
- **Reuse:** unmodified prebuilt browser bundle copied by the Vite build plugin (`vite.config.ts`
  `buildStart`) into `public/frida-web-client.browser.js` (gitignored in source) and shipped in
  `web/frida-web-client.browser.js` as a classic script for remote `frida-server` connections. Its
  package metadata/license is resolved from the pnpm dependency; attribution is given in
  the About dialog and README.

## 4. npm dependencies (bundled into `web/` or used at runtime)

| Package | Version range | License | Shipped in `web/`? |
| --- | --- | --- | --- |
| `react`, `react-dom` | ^19.2.0 | MIT | Yes (bundled) |
| `zustand` | ^5.0.0 | MIT | Yes (bundled) |
| `react-hot-toast` | ^2.6.0 | MIT | Yes (bundled) |
| `@fortawesome/fontawesome-free` | ^7.2.0 | Icons CC BY 4.0; Fonts SIL OFL 1.1; Code MIT | Yes (fonts + CSS in `web/assets/`) |
| `@monaco-editor/react` / `monaco-editor` | ^4.7.0 / ^0.55.1 | MIT | Loader strings in bundle; editor assets loaded at runtime from jsDelivr CDN |
| `frida-web-client-browserify` | GitHub `zahidaz/frida-web-client-browserify` | MIT | Yes (generated into `public/` at build time; shipped in `web/`) |
| `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite` | dev tooling | MIT | Build-time only |
| `typescript` | ~5.9.3 | Apache-2.0 | Build-time only |
| `vitest`, `happy-dom`, `@testing-library/*`, `eslint`, `typescript-eslint`, `globals`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh` | dev tooling | MIT / Apache-2.0 / BSD-3-Clause (per package) | Build/test-time only |
| `@types/node`, `@types/react`, `@types/react-dom` | dev tooling | MIT | Build-time only |
| `frida` (npm, devDependency, unused by app code) | ^17.6.2 | LGPL-2.0-or-later with wxWindows exception (Frida) | **No** — devDependency only, not imported or bundled |

Font Awesome Free attribution: icons CC BY 4.0 (https://fontawesome.com/license/free),
fonts SIL OFL 1.1, code MIT. The bundled CSS references its license at the top of the
package's `css/all.min.css`. OFL requires that the fonts not be sold by themselves and that
reserved font names not be used for modified fonts; the bundled font files are unmodified.

## 5. Original material created for this port

| Item | License | Notes |
| --- | --- | --- |
| `src/local/*` (Browser Lab runtime, CLI, Frida API, Java bridge, client) | MIT | Original TypeScript; API names match Frida for compatibility; no upstream source copied |
| `lab-target/fridalab_target.c` | MIT | Original C target program |
| `scripts/build_lab_target.py` | MIT | Original build/conversion script |
| `src/local/labTarget.generated.ts` | MIT | Generated from the original C target |
| `src/components/terminal/TerminalView.tsx`, modified UI/store files | MIT | Based on reFrida (MIT) |
| `docs/*`, `docs/screenshots/*` | MIT | Original documentation and screenshots of this port |

## 6. Compliance checklist

- [x] Upstream main license inspected (`frida-src/COPYING`).
- [x] Upstream asset licenses inspected; applicable assets (wordmark, favicon) reused.
- [x] reFrida MIT license preserved (`LICENSE-REFRIDA.md`).
- [x] frida-web-client MIT attribution present (About dialog + README).
- [x] Font Awesome OFL/CC/MIT attribution present (README + this report).
- [x] Trademark caveat for the Frida name/logo documented.
- [x] No native Frida binaries or LGPL code redistributed in the web bundle.
- [x] No assets with unknown or non-redistributable licenses included.
