# Build & Deploy Guide

## 1. Requirements

- Node.js 20+ (verified with Node.js 24.22.1) and Corepack (use `corepack pnpm …`).
- For the app itself: no backend, no database, no environment variables.
- Optional, only to regenerate `src/local/labTarget.generated.ts`: Python 3.10+, gcc,
  `objcopy`, `readelf`, `objdump` (binutils).

## 2. Install and run

```bash
corepack pnpm install --frozen-lockfile

# Development server (HMR)
corepack pnpm run dev

# Production build → web/
corepack pnpm run build

# Serve the production build locally
corepack pnpm run preview
```

The build runs `tsc -b && vite build` with `base: "./"` and `build.outDir: "web"`. All asset
references in `web/index.html` are relative (`./assets/…`, `./frida-logo.svg`,
`./favicon.ico`, `./frida-web-client.browser.js`), so the site works at the domain root
(`https://host/`) or under any sub-path (`https://host/webapps/frida/`) without URL rewrites.
The 1.98 MB `frida-web-client.browser.js` classic script is copied from
`node_modules/frida-web-client-browserify/dist/` into `public/` (gitignored) by the Vite
plugin at `buildStart`, then emitted into `web/`.

## 3. Regenerate the lab target metadata (optional)

```bash
python3 scripts/build_lab_target.py
```

Compiles `lab-target/fridalab_target.c`, extracts `.text`/`.rodata`, parses symbols and
`objdump` disassembly, and rewrites `src/local/labTarget.generated.ts`. If gcc is missing
the script keeps the existing generated file. Rebuild afterwards to bundle the new data.

## 4. Tests

```bash
corepack pnpm run test:run      # 39 files, 360 tests
corepack pnpm exec tsc -p tsconfig.app.json --noEmit
```

Opt-in E2E tests (`src/__tests__/e2e`, `pnpm run test:e2e`) talk to a live `frida-server`
(`FRIDA_HOST`, default `127.0.0.1:27042`) using Playwright and are not needed for the
Browser Lab.

## 5. Static hosting

Deploy the contents of `web/` as-is:

- **GitHub Pages / Cloudflare Pages / Netlify / Vercel**: publish directory `web`, build
  command `corepack pnpm install --frozen-lockfile && corepack pnpm run build` (or commit the
  built `web/` directory, as this branch does).
- **GitHub raw + AiWebPorts service worker**: the `AiWebPorts` main branch service worker maps
  `/webapps/<app>/*` to
  `https://raw.githubusercontent.com/mwahahahahha/AiWebPorts/<branch>/<root>/<rest>`.
  The `frida` branch stores this project at its root with the built site in `web/`, so
  `PROXY_APPS.frida = { branch: "frida", root: "web" }` serves `web/index.html` at
  `/webapps/frida/`. Service workers and iframes need HTTPS or localhost.
- **Note:** Monaco loads from `https://cdn.jsdelivr.net/npm/monaco-editor@0.55.1/...` at
  runtime; the rest of the app is self-contained in `web/`.

## 6. Remote frida-server setup

1. Start `frida-server` on the target machine (for example
   `frida-server -l 0.0.0.0:27042`, version 17.32.1 recommended; ≥16.6.0 required by reFrida).
2. Open Frida Web with an HTTP page for plain `ws://`, or use TLS (`tls=enabled`) for
   HTTPS/WSS. In the connection dialog choose **Connect to frida-server**, enter `host:port`,
   select TLS and optionally an auth token.
3. Or deep-link: `index.html?host=HOST:PORT&tls=enabled` (URL parameters override the saved
   Browser Lab default; when `host` is present auto-connect to the lab is skipped).
4. Pick a process in the Process Picker and run scripts/templates against the real device.

## 7. AiWebPorts integration (main branch)

On `main`, Frida is registered as a built-in web app so it appears in the Win11 desktop:

| File | Change |
| --- | --- |
| `sw.js` | `PROXY_APPS` gains `frida: { branch: 'frida', root: 'web' }` |
| `branches.json` | adds `frida` entry pointing at branch `frida`, path `web` |
| `js/branch-apps.js` | registers the `frida` web app proxy |
| `js/data.js` | adds `APPS.frida` (label, icon `assets/icons/app-frida.svg`, default 1180×740, min 780×520, category GitHub Apps) and adds `frida` to the GitHub Apps category |
| `assets/icons/app-frida.svg` | Frida app icon (coral wordmark on rounded dark tile) |
| `js/apps/branch.js`, `js/apps/index.js` | `mountFrida(ctx)` export and registration |
| `js/apps/terminal.js` | `frida` command alias/launcher entry |
| `js/copilot/tools.js` | optional copilot alias mapping for `frida` |

Opening the app loads `/webapps/frida/` in an iframe; the Browser Lab auto-starts inside the
iframe with no external server.
