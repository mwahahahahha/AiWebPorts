# Asset Inventory (Phase 4)

Frida is a dynamic instrumentation toolkit, not a game or multimedia application. Upstream
contains no 3D models, textures, sprites, audio, music, video, particle effects, level data or
engine resource archives. The asset scan therefore covers brand assets, web UI assets,
bundled fonts, generated lab target data and documentation screenshots.

## 1. Shipped / reused assets

| Original filename | Format | Location in port | Type | Component | License | Conversion | Target web format |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `logotype.svg` (Frida wordmark) | SVG | `public/frida-logo.svg`, copied to `web/frida-logo.svg` | Brand logo (vector) | Title bar, About dialog, Welcome screen | Frida project brand asset / trademark (see license report); retrieved from `https://frida.re/img/logotype.svg` on 2026-12-17 | None — reused as-is | SVG (relative URL) |
| `favicon.ico` (Frida icon) | ICO | `public/favicon.ico`, copied to `web/favicon.ico` | Favicon | Browser tab / app icon | Frida project / frida-tools (retrieved from `https://frida.re/favicon.ico` on 2026-12-17; byte-identical to upstream `frida-tools/apps/tracer/public/favicon.ico`) | None — reused as-is | ICO |
| `frida-web-client.browser.js` | JS (browserify bundle) | `public/frida-web-client.browser.js` (generated at build time, gitignored), shipped as `web/frida-web-client.browser.js` | Runtime library | Remote `frida-server` WebSocket transport | MIT (`frida-web-client-browserify`, zahidaz) | Copied by Vite plugin from `node_modules/frida-web-client-browserify/dist/` at `buildStart` | Classic script, 1.98 MB |
| Font Awesome Free webfonts (`fa-solid-900.woff2`, `fa-regular-400.woff2`, `fa-brands-400.woff2`) + CSS | WOFF2 / CSS | `web/assets/fa-*.woff2`, bundled CSS | Icon font | UI icons | Font Awesome Free: icons CC BY 4.0, fonts SIL OFL 1.1, code MIT | Already web-native; bundled by Vite from npm package `@fortawesome/fontawesome-free` | WOFF2 |
| `lab-target/fridalab_target.c` | C source | `lab-target/fridalab_target.c` | Source (target program) | Browser Lab `fridalab-target` code bytes | MIT (original for this port) | Compiled by `scripts/build_lab_target.py` with gcc | ELF used only to extract `.text`/`.rodata` |
| `src/local/labTarget.generated.ts` | TypeScript (generated) | `src/local/labTarget.generated.ts` | Generated data (real code bytes, symbols, decoded instructions) | Lab target code/disassembly | MIT (generated from MIT C source) | `gcc -O1 -fno-pie …` → `objcopy` `.text`/`.rodata` → `readelf -sW/-SW` → `objdump -d` → TS | TS module bundled into `web/assets/index-*.js` (44.7 KB) |
| `frida-web-client.browser.js` + app JS/CSS + `index.html` | HTML/JS/CSS | `web/index.html`, `web/assets/index-*.js`, `index-*.css` | Production build | Whole app | MIT (port + reFrida), plus MIT client | Vite production build (`base: "./"`) | Static site (~2.9 MB total) |
| Docs screenshots `01`–`10` | PNG | `docs/screenshots/` | Documentation images | README/reports | MIT (captured from this port) | Playwright/cloud-browser screenshots | PNG |

## 2. Upstream assets evaluated and not shipped

| Item | Location in `frida-src` | Reason not shipped |
| --- | --- | --- |
| Rust/C native source, Vala daemons, Python tools | entire repository | Not a browser asset; no native binaries or host OS injection are shipped. Real instrumentation is delegated to a user-supplied `frida-server`. |
| `frida-tools/apps/tracer` web UI assets | `subprojects/frida-tools/apps/tracer/` | Separate tool UI; not needed for the Frida Web IDE. Its favicon is reused (byte-identical). |
| `frida-python/examples/web_client` Vue example + `logo.png` | `subprojects/frida-python/examples/web_client/` | Example browser client superseded by reFrida UI + frida-web-client. |
| Docs/CI images, `profile.svg` test fixture, `.po` localizations | `frida-gum/tests/…`, docs | Test/documentation fixtures; not part of the app runtime. |
| reFrida banner/social preview (`.github/banner.svg`, `social-preview.png`) | reFrida snapshot | Removed from the port (reFrida-specific branding); not needed for the integrated app. |

## 3. Asset conversion pipeline

`scripts/build_lab_target.py` automates the only non-trivial conversion:

1. Compile `lab-target/fridalab_target.c` with gcc (`-O1 -fno-builtin -fno-pie
   -fno-stack-protector -fno-asynchronous-unwind-tables -fno-ident`, link `-no-pie
   -Wl,-z,noexecstack`).
2. Extract raw `.text` and `.rodata` with `objcopy -O binary --only-section=…`.
3. Parse `readelf -SW` for section VMAs, `readelf -sW` for exported/global functions, and
   `objdump -d` for instruction boundaries/mnemonics/operands.
4. Emit `src/local/labTarget.generated.ts` with base64/hex code bytes, rodata blob, function
   table and instruction table. The script keeps the existing generated file if gcc is not
   available and fails clearly if neither exists.
5. The Vite build bundles the generated TS into the static site; no runtime conversion or
   network fetch is required.

Brand assets (`frida-logo.svg`, `favicon.ico`) require no conversion and are copied verbatim.
All other web assets are already browser-native formats. Validation: the lab target compiles
and its exported functions resolve at runtime (verified by the 29 Local Lab tests and browser
starter-script hook).
