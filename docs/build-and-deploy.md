# Build and deployment guide

## 1. Requirements

- Linux x86-64 build host (the release runtime is platform-neutral Java plus data; the
  helper build scripts are Bash + Python 3).
- Python 3.9+ (standard library only).
- `curl`, `unzip`, `tar`, `zip`.
- Node.js 18+ for the local development server (`server.mjs`).
- Network access to download Ghidra 12.2 (about 570 MB), Eclipse Temurin JDK 25 (about
  200 MB) and the CheerpJ loader at runtime.
- No system Java is needed; the build uses the downloaded JDK 25.

## 2. Fetch dependencies

```bash
scripts/fetch-deps.sh /tmp/ghidra-web-deps
```

This downloads:

- Ghidra 12.2 PUBLIC:
  `https://github.com/NationalSecurityAgency/ghidra/releases/download/Ghidra_12.2_build/ghidra_12.2_PUBLIC_20261016.zip`
- Eclipse Temurin JDK 25 from the Adoptium API.

## 3. Build

```bash
GHIDRA_RELEASE=/tmp/ghidra-web-deps/ghidra_12.2_PUBLIC \
JDK_HOME=/tmp/ghidra-web-deps/jdk \
scripts/build.sh
```

The build writes the deployable site to `web/` (override with `OUT=/path`).

What `scripts/build.sh` does:

1. Compiles the launcher sources (`launcher/src/web/GhidraWebLauncher.java` and the
   drop-in classes under `launcher/src/ghidra/`: `framework/store/FileIDFactory.java`,
   `app/plugin/core/osgi/OSGiParallelLock.java` and `framework/GModule.java`) with JDK 25
   against the Ghidra module JARs -> `launcher/web-launcher.jar`.
2. Stages the trimmed runtime tree (`scripts/stage_runtime.py`) into `web/Ghidra`.
   Use `PROFILE=full` to keep all 30+ processors instead of the 8 web-profile processors.
3. Extracts six original Ghidra PNGs unchanged into `web/assets/`
   (`scripts/extract_assets.py`).
4. Merges the launcher and all module JARs into one fat JAR `web/ghidra-web.jar`
   (`scripts/build_fatjar.py`). META-INF services are merged; signature files and
   `module-info.class` are skipped.
5. Generates single-JAR class lookup files (`scripts/build_singlejar_index.py`):
   `web/Ghidra/EXTENSION_POINT_CLASSES` and `web/Ghidra/classModuleTree`, and embeds them
   in the fat JAR under `_Root/Ghidra/`.
6. Writes the browser data-file index (`scripts/generate_data_index.py`):
   `web/Ghidra/web-data-index.txt`, the list of every file under each module's `data/`
   directory (46 modules, 557 files). The replacement `GModule` reads it once, so extension
   lookups such as `.theme.properties`, `.serial.filter` and `.ldefs` do not probe every
   data file with one HTTP request each.
7. Generates CheerpJ directory listings (`scripts/generate_indexes.py`): an `index.list`
   in every directory and an empty `index.html` marker in every directory.
8. Writes the asset inventory (`scripts/asset_inventory.py`) to
   `web/assets/asset-manifest.json` and `docs/asset-inventory.md`.
9. Copies Ghidra help HTML (`web/docs/`), license files (`web/licenses/`, `web/LICENSE`)
   and the port's reports and screenshots (`docs/*.md`, `docs/screenshots/` -> `web/docs/`).

## 4. Run locally

```bash
cd web
ACCESS_LOG=1 node ../server.mjs
# open http://127.0.0.1:3001/
```

`server.mjs` serves the `web/` directory with:

- HTTP Range (`206`) support for JARs and other files.
- `301` redirects for directories (CheerpJ directory detection).
- Dynamic `index.list` responses consistent with the generated files.
- `Cache-Control` headers for Ghidra assets.

Open the page over HTTP, not `file://`. The CheerpJ loader script must be reachable.

## 5. Deploy to static hosting

Upload the contents of `web/` to any static host that supports HTTP Range requests and
HTTPS, for example GitHub Pages, Netlify or Vercel:

```text
web/
  index.html          <- launcher page (site root)
  app.js
  styles.css
  assets/             <- original Ghidra icons + asset manifest
  ghidra-web.jar      <- 75.7 MiB fat JAR
  Ghidra/             <- trimmed runtime tree + index.list + empty index.html markers
  docs/               <- Ghidra help HTML + port reports
  licenses/           <- third-party license texts
  LICENSE
```

Notes for static hosts:

- **GitHub Pages:** serves Range requests and redirects `/dir` to `/dir/` when
  `index.html` exists in that directory. All directories have the marker file.
- **Netlify / Vercel:** support Range requests and directory index redirects.
- **Cloudflare Pages:** verify that `/dir` redirects to `/dir/` for directories that contain
  `index.html`; if it serves `/dir` with `200` instead, CheerpJ will treat it as a file.
  Test on a preview deployment before relying on it.
- **Do not enable compression on partial responses of `ghidra-web.jar`.** Some CDNs compress
  `206` responses, which CheerpJ rejects (especially in Firefox). Disable compression for
  `.jar` or disable Range compression.
- Set a long cache lifetime for `/Ghidra/**` and consider caching `ghidra-web.jar` (its URL
  has no hash; add a query string or versioned path when you update it).
- GitHub's 100 MB single-file limit is not exceeded by `ghidra-web.jar` (75.7 MiB), but the
  runtime tree adds about 130 MiB. The complete `web/` build is typically uploaded as a
  deployment artifact, not committed to Git.

## 6. Deploy to Freebuff Sites (live site)

The live site is https://ghidra-12-2-web-port-c2vnup.freebuff.site (production) and
https://ghidra-12-2-web-port-c2vnup-preview.freebuff.site (preview). Both are
published Freebuff Sites; the site ID is in `site/site-id.txt`.

Sites runs a Worker plus static assets. Three platform limits need workarounds:

- One static file must be under 25 MiB. `ghidra-web.jar` is 75.7 MiB.
- Worker static assets ignore HTTP `Range` headers, but CheerpJ probes every `/app` file
  with `Range: bytes=0-0` and reads the class-path JAR with Range requests.
- Sites rejects hidden files (Ghidra ships `Decompiler/src/decompile/.cproject`).

`scripts/package_site.py` copies `web/` to `site/assets/`, skips hidden files and symlinks,
and splits `ghidra-web.jar` into four 20 MiB parts plus `ghidra-web.jar.parts.json`.
`site/worker.js` then:

1. serves `site/assets/` with `env.ASSETS.fetch`;
2. returns `206` with `Content-Range` and `Content-Length` for any static file Range
   request (including empty files: `416` with `bytes */0`, as the local server does);
3. serves `/ghidra-web.jar` as one virtual file across the parts for GET, HEAD and Range
   requests (including ranges that cross part boundaries);
4. returns `301` for extensionless directory paths without a trailing slash (`/dir` ->
   `/dir/`), because CheerpJ detects directories from that redirect.

Package and deploy:

```bash
python3 scripts/package_site.py
# deploy sites-manifest.json to the preview environment first, test, then production
```

The manifest is `sites-manifest.json`: entrypoint `site/worker.js` (type `esm`),
assets directory `site/assets`, `spa: false`, compatibility date `2026-12-16`.
Generated `site/assets/` is ignored by git; rebuild it with `scripts/package_site.py`.

## 7. Repository source layout

```text
launcher/src/web/GhidraWebLauncher.java  browser launcher for Ghidra
launcher/src/ghidra/framework/store/FileIDFactory.java  socket-free file-ID drop-in
launcher/src/ghidra/app/plugin/core/osgi/OSGiParallelLock.java  no-op scripting-lock drop-in
launcher/src/ghidra/framework/GModule.java  data-index drop-in for GModule
scripts/fetch-deps.sh                   download Ghidra 12.2 + JDK 25
scripts/build.sh                        full build into web/
scripts/stage_runtime.py                select/copy Ghidra modules and data
scripts/build_fatjar.py                 merge module JARs into ghidra-web.jar
scripts/build_singlejar_index.py        generate single-JAR lookup files
scripts/generate_data_index.py          generate web-data-index.txt for GModule
scripts/generate_indexes.py             CheerpJ index.list + index.html markers
scripts/extract_assets.py               extract original PNGs
scripts/asset_inventory.py              asset inventory generator
server.mjs                              local static server with Range + listings
scripts/package_site.py                 package web/ and split the JAR for Sites
site/worker.js                          Freebuff Sites Worker (Range + virtual JAR +
                                        directory redirects)
site/site-id.txt                        Freebuff Sites site ID
sites-manifest.json                     Freebuff Sites deploy manifest
web/                                    deployable site (index.html, app.js, styles.css,
                                        assets/, docs/, and generated build output)
docs/                                   reports and guides
```

The generated files and directories `web/Ghidra/`, `web/ghidra-web.jar`, `web/assets/`,
`web/docs/`, `web/licenses/` and `web/LICENSE` are build outputs. They can be rebuilt from
the official Ghidra release and are excluded from the source repository.
