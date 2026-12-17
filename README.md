# ILSpy Web Port

A browser port of [ILSpy](https://github.com/icsharpcode/ILSpy), the open-source .NET assembly browser and decompiler. The real `ICSharpCode.Decompiler` 11.3 engine from the pinned upstream commit runs fully client-side as .NET WebAssembly, wrapped in a browser-native ILSpy-style shell that reuses the original ILSpy icons, logo, license/notices and color palettes.

![ILSpy Web Port main window](docs/screenshots/01-loaded-light.png)

## What works

- Open managed `.dll`, `.exe`, `.winmd` and `.netmodule` files with the file picker, by drag and drop, or from the bundled samples. The 56 KB `HelloDecompiler.dll` sample auto-loads at startup; `ICSharpCode.Decompiler.dll` (3.1 MB, 1,689 types) loads from the welcome screen or the File menu.
- Assembly explorer with Metadata (PE/COFF headers, CLI header, data directories, debug directory, non-empty metadata tables, `#Strings`/`#US`/`#GUID`/`#Blob` heaps), References, Resources, namespaces, nested types and lazy-loaded members, with original ILSpy SVG icons and access/static overlays.
- Real C# and IL decompilation via `ICSharpCode.Decompiler`; language switch in place or context-menu "Decompile as C#/IL"; 18 C# language versions from C# 1.0 to Latest; decompiler and project-export options.
- Search pane with ILSpy-style modes TM/T/M/MD/F/P/E/N/@/A/R, query prefixes (`t:`, `m:`, `inassembly:`, `innamespace:`, regex, `+`, `-`, `=`, `~`, quoted terms) and full tree reveal.
- Metadata table grid with filter and TSV copy; PE headers overview; resource viewer for text, images and decoded `.resources`; resource extraction.
- **Export to Project**: converts an assembly to a C# project (`.csproj`, `.cs`, resources) with `WholeProjectDecompiler` and downloads it as a ZIP.
- Tabs, back/forward history, omnibar breadcrumbs, context menus, keyboard navigation, resizable panes, light and dark themes with the original ILSpy palettes, editor font size/family, word wrap, and persisted settings.
- About dialog with upstream About text, MIT license and third-party notices; keyboard shortcuts dialog; toasts; empty state.

| Light main window | Dark theme + word wrap | Desktop width (1380 px, scaled) |
|---|---|---|
| ![](docs/screenshots/01-loaded-light.png) | ![](docs/screenshots/02-dark-wordwrap.png) | ![](docs/screenshots/03-desktop-wide.png) |

## Repository layout

```
site/                     Prebuilt static site (index.html, app.js, app.css, icons, assets, samples, refs, _framework)
src/web/                  Frontend source: index.html, styles.css, js/, icons/, assets/, samples/, refs/
src/ILSpy.WebEngine/      C# JSExport wrapper around the real ILSpy decompiler engine (~3,400 lines)
samples/HelloDecompiler/  Source of the auto-loaded sample assembly
scripts/bundle-web.mjs    esbuild bundle + static asset copy (strips .br/.gz from _framework)
scripts/build-engine.sh   Clones pinned ILSpy, builds ILSpy.WebEngine for net11.0-browser
scripts/build-sample.sh   Rebuilds HelloDecompiler.dll
scripts/make_refs_pack.py Packs .NET reference assemblies into ILSPYREF1 format
scripts/asset_inventory.py Generates docs/assets-manifest.json and docs/asset-inventory.md
scripts/make-js-notices.mjs Generates assets/THIRD-PARTY-JS-LICENSES.txt from bundled npm packages
scripts/test-regression.mjs Playwright browser regression tests against site/
scripts/check-deployment.mjs Checks AiWebPorts main registration and ILSpy branch files on GitHub
docs/                     Technical report, porting strategy, compatibility matrix, testing results,
                          known limitations, asset/license report, inventory, screenshots
build.sh                  Full reproducible build
```

## Run the prebuilt site

The site is fully static and uses only relative URLs, so it works at a domain root or under a subpath such as `/webapps/ilspy/`:

```bash
python3 -m http.server 8080 --directory site
# open http://localhost:8080/
```

It must be served over HTTP(S), not `file://`, because browsers block ES module and WebAssembly loading from file URLs. No cross-origin isolation headers (COOP/COEP) are required.

In AiWebPorts it is registered as the `ILSpy` branch app (`branch: ILSpy`, `repoPath: site`) and is served through the service-worker proxy at `/webapps/ilspy/index.html`.

## Build from source

Requirements:

- .NET 11 SDK (`11.0.101` used here) and the WebAssembly workload: `dotnet workload install wasm-tools`
- Node.js 20+ and npm
- git, Python 3 (asset inventory only)

```bash
npm ci
./build.sh                     # clone pinned ILSpy, build engine, bundle UI -> site/
./build.sh --skip-engine       # reuse .build/publish from an earlier engine build
./build.sh --with-sample       # also rebuild HelloDecompiler.dll
```

The ILSpy engine build is pinned to commit `fd8145aba2898f53241ee4551a0f557bc4ce6b70`. `scripts/build-engine.sh` clones upstream into `.build/ILSpy`, copies `src/ILSpy.WebEngine` into it, publishes `net11.0-browser` Release, and leaves the framework files in `.build/publish/wwwroot/_framework`. `bundle-web.mjs` copies only the plain files needed by static hosts.

## Tests

```bash
npm ci
npx playwright install chromium   # once per machine
npm test                          # browser regression tests against site/
npm run test:deployment           # online check of AiWebPorts main + ILSpy branch
```

`npm test` starts a local static server and runs headless Chromium against `site/` under `/webapps/ilspy/` and at the domain root. It checks startup, the auto-opened sample, C#/IL switching, search, the About/license tabs and JS license link, ZIP project export, invalid-file handling, relative URLs and failed requests. `npm run test:deployment` checks the live GitHub `main` registration and `ILSpy` branch files (network required).

## Samples and reference assemblies

- `src/web/samples/HelloDecompiler.dll` is built from `samples/HelloDecompiler` and exercises primary constructors, records, interfaces, events, operators, iterators, async, delegates, attributes, extension methods and embedded text/image/`.resources` resources.
- `src/web/samples/ICSharpCode.Decompiler.dll` is ILSpy's own decompiler assembly, built from the pinned upstream source, used as a large real-world sample.
- `src/web/refs/net11.0.pack` packs 176 .NET 11.0.1 reference assemblies (6.2 MB) so the engine can resolve `System.*` types in the browser. Loaded assemblies are also resolvable against each other. Rebuild with `python3 scripts/make_refs_pack.py <ref/net11.0 dir> src/web/refs/net11.0.pack`.

## Documentation

- [Technical report](docs/technical-report.md) — source investigation, platform analysis, tools and engines considered
- [Porting strategy](docs/porting-strategy.md) — hybrid architecture, JSExport bridge, UI reconstruction, build pipeline
- [Compatibility matrix](docs/compatibility-matrix.md) — feature-by-feature comparison with desktop ILSpy
- [Testing results](docs/testing-results.md) — tests executed, measured timings, fixes and export validation
- [Known limitations](docs/known-limitations.md) — honest list of differences and unsupported features
- [Asset license and attribution report](docs/asset-license-report.md) — licenses, provenance, attribution requirements
- [Asset inventory and conversion manifest](docs/asset-inventory.md) — every asset, source location, hash, license and conversion

## License and attribution

ILSpy, `ICSharpCode.Decompiler`, `ICSharpCode.ILSpyX` and the copied ILSpy icons/logo/notices are MIT-licensed, Copyright (c) 2011-2025 AlphaSierraPapa for the ILSpy team. This port's original source code (engine wrapper, web shell, build scripts, sample) is MIT-licensed. The .NET runtime is MIT-licensed. CodeMirror 6 packages are MIT-licensed; their notices are shipped in `site/assets/THIRD-PARTY-JS-LICENSES.txt` and linked from the About dialog. Playwright is a test-only devDependency (Apache-2.0) and is not distributed in the site. See [docs/asset-license-report.md](docs/asset-license-report.md) and the in-app About dialog (About / License / Third-party notices).
