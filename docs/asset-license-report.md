# Asset license and attribution report

## 1. Scope and legal position

- Upstream project: ICSharpCode/ILSpy, commit `fd8145aba2898f53241ee4551a0f557bc4ce6b70`, licensed under the **MIT License** (`Copyright (c) 2011-2025 AlphaSierraPapa for the ILSpy team`).
- The port reuses original ILSpy assets where the MIT license permits and copies them without visual modification (the only conversion is extracting a PNG frame from the original ICO for browser use).
- This report documents licenses and provenance for the port. It is not legal advice; organizations with strict asset compliance policies should also check the upstream icon provenance note in Section 3.

## 2. License summary

| Component | Where used | License | Copyright / attribution |
|---|---|---|---|
| ILSpy source and engine (`ICSharpCode.Decompiler` 11.3, `ICSharpCode.ILSpyX`) | Compiled into `site/_framework`; sample `ICSharpCode.Decompiler.dll` | MIT | Copyright (c) 2011-2025 AlphaSierraPapa for the ILSpy team |
| Original ILSpy UI icons (76 SVG + `NuGet.png`) | `src/web/icons/` → `site/icons/` | MIT (ILSpy repository) | ILSpy team; origin table in `ILSpy/ILSpy/Assets/README.md` (mostly VS 2017 Image Library / Icon Pack; some ILSpy-authored combinations) |
| ILSpy logo (`ILSpy-Large.ico`, extracted `ilspy-256.png`, `favicon.ico`, `ilspy.ico`) | `src/web/assets/` → `site/assets/` | MIT (ILSpy repository) | ILSpy team |
| ILSpy About text, MIT license text, third-party notices | `src/web/assets/*.txt`, About dialog | MIT (ILSpy repository) | ILSpy team; notices list third-party components (Avalonia, AvaloniaEdit, Mono.Cecil, Humanizer, etc.) |
| `.NET` runtime, Mono browser-wasm runtime, reference assemblies | `site/_framework`, `refs/net11.0.pack` | MIT | Copyright (c) .NET Foundation and Contributors |
| CodeMirror 6 and Lezer packages, `@replit/codemirror-lang-csharp` | Bundled into `site/app.js`; notices in `site/assets/THIRD-PARTY-JS-LICENSES.txt` | MIT | Marijn Haverbeke and contributors; Replit for the C# grammar |
| esbuild | Build-time only | MIT | Evan Wallace |
| Playwright and `playwright-core` | Test-only devDependency (`scripts/test-regression.mjs`); not bundled into `site/` | Apache-2.0 | Microsoft Corporation |
| Port code (`src/web`, `src/ILSpy.WebEngine`, scripts, sample source) | Source and site | MIT | Port authors; contains/links MIT upstream code and assets |
| `HelloDecompiler` sample | `samples/`, `samples/HelloDecompiler.dll` | MIT (port) with embedded ILSpy logo frame (MIT) | Port authors; logo from ILSpy |

The full list of 46 npm packages with versions and licenses is in [asset-inventory.md](asset-inventory.md) and [assets-manifest.json](assets-manifest.json). All runtime-bundled packages and esbuild (with its platform binaries) are MIT. Playwright and `playwright-core` are test-only Apache-2.0 packages and are not distributed in `site/`.

## 3. Original asset reuse and provenance

### Icons

- All **76 SVG** icons and `NuGet.png` in `src/web/icons/` are byte-for-byte copies of `ILSpy/ILSpy/Assets/Icons/*` at the pinned commit (verified by SHA-256; see manifest).
- `ILSpy/ILSpy/Assets/README.md` is the upstream provenance table. It states that many icons come from the **VS 2017 Image Library / Icon Pack** (https://www.microsoft.com/en-us/download/details.aspx?id=35825) and that some are ILSpy-created or modified combinations. ILSpy redistributes them in its MIT-licensed repository; the port preserves the same notice. The port does not claim ownership of these icons and does not use any icon outside the set shipped by ILSpy.
- No new or AI-generated icons, logos, textures or UI images replace the originals.

### Logo and favicon

- `favicon.ico` and `ilspy.ico` are byte-for-byte copies of `ILSpy/ILSpy/Assets/ILSpy-Large.ico` (SHA-256 `6a6056b3…`).
- `ilspy-256.png` is the 256×256 RGBA frame of `ILSpy-Large.ico` extracted into PNG (40,231 bytes) without redrawing. It is used in the welcome/about UI, as the embedded sample PNG resource, and as the basis for the AiWebPorts app icon `assets/icons/app-ilspy.png`.
- Desktop-only icons not reused: `ILSpy.ico` (18 KB), `ILSpy.icns` (macOS), `ILSpy.pdn` (Paint.NET source), macOS `Info.plist`.

### Text documents

- `ILSpy-LICENSE.txt` = upstream `LICENSE`.
- `ilspy-about.txt` = upstream `doc/ILSpyAboutPage.txt`.
- `third-party-notices.txt` = upstream `doc/third-party-notices.txt`.
- All three are displayed in the About dialog and are byte-for-byte identical to upstream (verified by SHA-256).

### What was not reused

- Avalonia `.axaml` layouts: platform-specific; not redistributed; behavior, palette and layout ideas were used to write a new HTML/CSS/JS shell.
- `.xshd` syntax files: not copied; `CSharp-Mode.xshd` and `SyntaxColorPalettes.cs` were used as the color reference for CSS variables.
- Localization resources (`Properties/Resources.resx`, installer `.wxl`, add-in `.resx`): not redistributed; web UI is English-only.
- Test fixtures and unrelated upstream projects: not redistributed.
- Upstream third-party notices text is copied and displayed as required for attribution; note that the listed Avalonia/AvaloniaEdit packages are not bundled in this web port, but keeping the original notice document preserves the upstream About content.

## 4. Generated and port-authored assets

| File | Source | License |
|---|---|---|
| `site/app.js`, `src/web/js/*`, `styles.css`, `index.html` | Port source; bundles CodeMirror 6 (MIT) | MIT |
| `src/web/assets/THIRD-PARTY-JS-LICENSES.txt` → `site/assets/THIRD-PARTY-JS-LICENSES.txt` | Generated by `scripts/make-js-notices.mjs` from the 14 npm packages bundled into `app.js` | MIT notices of bundled packages |
| `src/ILSpy.WebEngine/*` | Port wrapper around ILSpy engine (MIT) | MIT |
| `samples/HelloDecompiler/*`, `src/web/samples/HelloDecompiler.dll` | Port-authored sample | MIT |
| `src/web/refs/net11.0.pack` | Packed from installed .NET 11.0.1 reference assemblies | MIT (.NET Foundation) |
| `src/web/samples/ICSharpCode.Decompiler.dll` | Built from pinned upstream source | MIT (ILSpy team) |
| `site/_framework/*` | `dotnet publish` output | MIT (.NET Foundation, ILSpy, Mono.Cecil, Humanizer and other notices in upstream third-party-notices) |

## 5. Attribution requirements checklist

- [x] Include ILSpy copyright and MIT permission text (`src/web/assets/ILSpy-LICENSE.txt`, About dialog → License, `site/assets/ILSpy-LICENSE.txt`).
- [x] Keep upstream About text and third-party notices accessible (`About` dialog tabs; copied files).
- [x] Retain copyright/permission notices for bundled CodeMirror/Lezer packages. `scripts/make-js-notices.mjs` collects the LICENSE text of every npm package esbuild actually bundles into `app.js` and writes `src/web/assets/THIRD-PARTY-JS-LICENSES.txt`; the build copies it to `site/assets/THIRD-PARTY-JS-LICENSES.txt`, and the About dialog links to it. `bundle-web.mjs` still minifies with `legalComments: 'none'` because the notices ship as this standalone text file.
- [x] Identify ILSpy as the source and link to https://github.com/icsharpcode/ILSpy (About dialog, README, File menu).
- [x] Document icon provenance (`ILSpy/ILSpy/Assets/README.md` referenced; upstream README not copied into `site/`, but icon origins are listed in [asset-inventory.md](asset-inventory.md)).
- [x] Document assets that were not reused and why.
- [x] State limitations and modifications honestly ([known-limitations.md](known-limitations.md), README, About dialog).
- [x] CodeMirror/Lezer MIT notices are shipped with the built site in `site/assets/THIRD-PARTY-JS-LICENSES.txt`, are linked from the About dialog, and are also listed in repository documentation (`docs/asset-license-report.md`, `docs/asset-inventory.md`, `docs/assets-manifest.json`). The upstream `third-party-notices.txt` is kept byte-identical and is not modified.
