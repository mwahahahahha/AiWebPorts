# Testing results

## 1. Environment

- Date: 2026-12-17
- Engine: ILSpy 11.3 (`ICSharpCode.Decompiler` 11.3.0.0) + `ICSharpCode.ILSpyX`, compiled to `net11.0-browser` with .NET SDK 11.0.101 and `wasm-tools`.
- Runtime: Mono browser-wasm, .NET 11.0.1 (`status-engine`: "ILSpy 11.3 Web • .NET 11.0.1 WASM").
- Browser tests: Chromium-based preview browser, viewport 500×631 (narrow) and a 1380×860 desktop-width iframe layout check (scaled to fit the preview pane); network, DOM, console, interactions and screenshots were inspected through the preview tools. Automated regression tests use Playwright 1.66.0 with headless Chromium (devDependency, test-only).
- Hosting checks: local static server at `/`, a second static server exposing the same `site/` at `/webapps/ilspy/index.html` to match the AiWebPorts proxy path, and the real AiWebPorts main branch shell with its service-worker proxy (local clone; see section 6).
- Build: `./build.sh` completed with exit code 0; 39 framework files, 12.58 MiB; `site/app.js` 624,930 bytes (610.3 KiB minified); final site 129 files / 24 MB.

## 2. Automated build checks

| Check | Command | Result |
|---|---|---|
| Full engine + frontend build | `./build.sh` | Pass. Engine published; `app.js` 610.3 KiB; `_framework` 39 files (12.58 MiB); site 129 files / 24 MB. |
| ES module syntax / bundle | esbuild via `scripts/bundle-web.mjs` | Pass (exit 0). |
| Asset manifest generation | `python3 scripts/asset_inventory.py` | Pass. 95 manifest entries, 46 JS packages, 77 original icons verified by SHA-256. |
| JS license notices | `node scripts/make-js-notices.mjs` (run by `build.sh`) | Pass. 14 bundled npm packages, 19,140 bytes written to `src/web/assets/THIRD-PARTY-JS-LICENSES.txt` and copied to `site/assets/THIRD-PARTY-JS-LICENSES.txt`. |
| Automated browser regression tests | `npm test` (`scripts/test-regression.mjs`, Playwright 1.66.0 headless Chromium) | Pass. 18 checks passed, 0 failed (see section 4a). |
| Automated deployment check | `npm run test:deployment` (`scripts/check-deployment.mjs`) | Pass. Live GitHub `main` registration and `ILSpy` branch files verified (network required). |
| Engine smoke tests (earlier direct WASM JSExport test) | `LoadAssembly`, `GetTypeMembers`, `Decompile` C#/IL, `Search`, `GetMetadata`, `DumpMetadataTable`, `GetResourceText`, `ExtractResource`, `ExportProject`, `RegisterReferencePack` | Pass. Reference pack 176 files / 6,489,425 bytes; PNG 40,231 bytes; ZIP 44,940 bytes. |
| Site file inventory | `find site -type f` | 129 files; no `.br`/`.gz` duplicates; no `.preview` or dev artifacts. |

## 3. Browser functional tests (observed results)

### Startup and layout

| Test | Observed result |
|---|---|
| Boot at `/` and at `/webapps/ilspy/index.html` | Boot overlay completes; Program auto-opens; status "Ready — loaded HelloDecompiler (16 types)"; tree has 18 rows; status caret "Ln 1, Col 1"; engine "ILSpy 11.3 Web • .NET 11.0.1 WASM". |
| Network under `/webapps/ilspy/` | All module, wasm, reference pack, sample, icon and asset requests resolved under `/webapps/ilspy/...` and returned HTTP 200. |
| Narrow 500 px layout | Responsive rule reduces left pane to 190 px; editor gets 308 px; toolbar condenses labels to icons; tree, tabs, editor and status remain usable. |
| Desktop-width layout (1380×860 iframe check) | Left pane 300 px, editor 1078 px; toolbar shows Open/Export/Refresh/Back/Forward/Collapse/Search labels, Language/Version selects, settings/theme/about buttons; full tree, tab strip, omnibar breadcrumb, code and status bar visible. |
| Official screenshots | `docs/screenshots/01-loaded-light.png` (500 px light), `02-dark-wordwrap.png` (dark, wrap, 14 px), `03-desktop-wide.png` (1380 px layout scaled). |

### Tree, decompilation and tabs

| Test | Observed result |
|---|---|
| Click type `Greeter` | New tab "Greeter", 147 ms, 818 chars, crumbs `HelloDecompiler › HelloDecompiler › Greeter`; selected row matches. |
| Expand `Greeter` | 11 member rows loaded: `<Evens>d__9`, backing field, event field, `Prefix` property, `Greeted` event, ctor, `Greet`, static `Add`, static `Evens`, `operator +`, `ToString`, with Private/Static overlays. |
| Click member `Greet(string) : string` | 48 ms, 225 chars; source shows string concat and `Greeted?.Invoke`. |
| Switch to IL via toolbar | Active tab re-decompiled in place as IL (23–27 ms, 9,167 chars for `Program`); badge "IL"; language select "IL"; C# version select disabled; status language "IL". |
| Switch back to C# via Language menu | Re-decompiled Program (192 ms, 1,409 chars); badge "C#"; menu closes. |
| Context menu on `Program` → Decompile as IL | Opened second "Program" tab in IL; toolbar select showed IL and version select was disabled; selecting C# in toolbar activated the original C# tab. |
| Context-menu items on type | Open, Decompile as C#, Decompile as IL, Copy Full Name, Copy Name, Export to Project…. |
| C# 7.3 switch | Re-decompiled Program in 181 ms (1,504 chars) with explicit `new Greeter("Hello")` and `[NullableContext]` attributes; stored setting `CSharp7_3`. |
| F5 refresh | Program re-decompiled (201 ms, 1,409 chars). |
| History back / forward | Back moved from `CSharpDecompiler` tab to `ICSharpCode.Decompiler` assembly tab; Forward returned to `CSharpDecompiler`; selection and buttons updated. |

### Large real-world assembly

| Test | Observed result |
|---|---|
| Open sample `ICSharpCode.Decompiler.dll` | Loaded 1,689 types, 3.03 MB; toast confirms; tree root added; assembly tab decompiled in 111 ms (2,537 chars). |
| Search `t:CSharpDecompiler` across both assemblies | 1 result in `ICSharpCode.Decompiler.CSharp`; scope lists both assemblies. |
| Reveal and decompile `CSharpDecompiler` | 3,458 ms, 101,007 chars, 36 CodeMirror lines mounted (virtualized viewport); selected row and breadcrumb correct. |

### Metadata and resources

| Test | Observed result |
|---|---|
| Expand Metadata | PE Headers, Dos Header, Coff Header, Optional Header, Data Directories, Debug Directory, Tables, String Heap 3.3 KB, UserString Heap 500 B, Guid Heap 16 B, Blob Heap 1.4 KB. |
| Expand Tables | 22 non-empty tables listed with labels/counts (`00 Module (1)`, `01 TypeRef (68)`, `02 TypeDef (17)`, `04 Field (31)`, `06 MethodDef (73)`, `08 Param (62)`, … `20 Assembly (1)`). |
| Open `02 TypeDef (17)` | Tab titled "02 TypeDef (17)"; status "Dumped metadata table TypeDef (17 rows)"; panel header shows `TypeDef`, DLL, 17 rows, 8 columns; columns RID, Token, Attributes, Name, Namespace, BaseType, FieldList, MethodList; 17 rows; filter "Program" → "Showing 1 of 17 rows". |
| Open `Coff Header` | Overview tab opened; sections Dos Header, Coff Header, Optional Header, CLI Header, Data Directories, Sections, Debug Directory, Heaps, Tables; fields include PE offsets, timestamp, sections. |
| Expand Resources | 3 resources: `HelloDecompiler.Resources.greeting.txt`, `…ILSpy.png`, `…Strings.resources`, with Resource / ResourceResourcesFile icons. |
| Open PNG resource | Blob image 256×256 loaded; note "Embedded image resource • 39 KB"; Extract button. |
| Open text resource | Text and Copy text shown (113 B). |
| Open `.resources` | Decoded text lists `[Welcome]`, `[Version]`, `[AppTitle]` values. |

### Search

| Test | Observed result |
|---|---|
| `Greet` in TM mode | 8 results with icons, parents, assembly and kind columns; summary "8 results for “Greet” • Type and Member Search". |
| Click search result | Revealed tree path `HelloDecompiler › HelloDecompiler › IGreeter › Greet(string) : string`, opened matching tab (7 ms, 129 chars) and kept search pane visible. |
| `t:Greet` | 2 results (Greeter, IGreeter), mode "Type Search". |
| Mode `C` | Summary in error style: "Constant/literal search is not supported in this web port." |
| Ctrl+Shift+F | Toggles search pane, focuses `search-input`, updates active toolbar state. |

### Dialogs, settings, export, drag/drop and edge cases

| Test | Observed result |
|---|---|
| Options → Display: dark theme, 14 px, word wrap | Apply closes modal; `html`/`#app` theme dark; editor background `rgb(30,30,30)`; `.cm-content` gets `cm-lineWrapping`; font 14 px; settings persisted; toast "Settings applied". |
| Toolbar theme toggle | Immediately switches back to Light; editor background `rgb(255,255,225)`; stored theme light. |
| About dialog (quick tab switching) | About / License / Third-party notices tabs; quick clicks on License then Third-party notices end with the 28,919-char third-party notices text (race fixed with a sequence guard). |
| Keyboard Shortcuts | Modal opens with 17 shortcut rows. |
| Export to Project | Modal shows assembly, SDK-style checked, nested dirs unchecked; Export ZIP closes modal, toast "Exported HelloDecompiler.zip (44 KB)", status confirms. |
| Exported ZIP validation | Copied browser download (44,940 bytes) checked with `unzip`: 15 valid entries — `HelloDecompiler.csproj`, `.resx`, greeting/PNG resources, `Properties/AssemblyInfo.cs`, and 10 C# files. `.csproj` is SDK-style `net11.0`, LangVersion 14.0, references System.Collections/Threading/Console/Text.Json; `Program.cs` and `Greeter.cs` contain valid decompiled C#. |
| Invalid file via picker | `bad.dll` (not a PE) shows one error toast with `UnknownFileFormat` details; tree and active tab unchanged; status "Could not load bad.dll". |
| Invalid file via drag/drop | Drag overlay shown on dragenter, hidden on drop; `dropbad.dll` rejected with `ImageTooSmall` toast; roots unchanged. |
| Duplicate sample open | File → Open Sample while HelloDecompiler is loaded selects the existing assembly and shows "HelloDecompiler is already loaded."; no duplicate root or tab. |
| Close assembly from context menu | `ICSharpCode.Decompiler` root, its tabs and history removed; active tab falls back to Program; toast "Closed ICSharpCode.Decompiler". |
| Close All Tabs | Tabs cleared, editor/panel hidden, welcome empty state shown with Open / sample / shortcuts buttons; tree remains. |
| Ctrl+W | Closes active tab and shows empty state. |
| Resizer pointer drag + double-click | Inline `--left-width` moved from 190 to 240 px and persisted in `ilspy-web-left-width`; double-click reset to 300 px; `resizing` class cleared. |
| Tree keyboard navigation | ArrowDown moved selection from assembly to Metadata; ArrowRight expanded Metadata; ArrowRight moved to PE Headers; ArrowLeft returned to Metadata. |

## 4. Bugs found and fixed during testing

1. **`createCodeView` dropped its options argument** — status caret stayed empty and word wrap options were ignored. Fixed by forwarding `options` to `CodeView`; caret now reports `Ln 1, Col 1`.
2. **Tab language switch failed for member tabs** — descriptors stripped `member`/`type`; `buildCodeTabSpec` could not find the member when rebuilding for another language. Fixed by preserving references in descriptors and resolving from the record cache; `setLanguage` now handles per-tab language overrides and re-activates an existing language tab.
3. **Metadata tree did not expand** — `keyFor.peOverview` was missing, causing a render exception; `formatBytes` was not imported in `tree.js`. Added both and made `render()` restore the previous node map if rendering throws.
4. **Export dialog threw "Cannot set properties of null (setting 'disabled')"** — the Export ZIP button lives in the modal footer, not body. Handler now receives `{ dialog, body }` and finds the footer button correctly; export completes.
5. **About dialog race** — fast switching between About/License/Notices could show the wrong document when a slower fetch resolved last. Added a request sequence guard; verified third-party notices remains displayed.
6. **Duplicate assembly root when opening the same sample twice** — added already-loaded detection by file name; selects existing assembly instead.
7. **Stale `_framework` duplicates in preview** — old hashed runtime files inflated the bundle by ~5 MB. `bundle-web.mjs --framework` now clears `_framework` and strips `.br`/`.gz`; final framework is 39 files / 12.58 MiB.
8. **Dead tree expansion guard** — `tree.js` had `!FOLDER_KINDS.has(...) || true`, so `ArrowRight` treated every row as expandable. Replaced with an explicit `EXPANDABLE_KINDS` check; leaf rows no longer attempt to expand.
9. **Unused engine local** — removed unused `var info = entry.InfoJson;` in `src/ILSpy.WebEngine/Decompiler.cs` and rebuilt the engine.
10. **Bundled JS license notices missing from the site** — the minified bundle strips license comments, and notices were only in repository docs. Added `scripts/make-js-notices.mjs` (uses the esbuild metafile to collect LICENSE text from the 14 packages actually bundled), run by `build.sh`; `THIRD-PARTY-JS-LICENSES.txt` ships in `site/assets/` and the About dialog links to it.

## 4a. Automated regression test results

`npm test` (`scripts/test-regression.mjs`) serves `site/` on an ephemeral local port, once under `/webapps/ilspy/` and once at the domain root, and drives headless Chromium. Observed result: **18 passed, 0 failed**. Covered checks:

- Subpath startup: ILSpy boots under `/webapps/ilspy/`, auto-opens `HelloDecompiler`, assembly tree has at least 15 rows, `Program` is decompiled to C#, and every browser request URL stays under `/webapps/ilspy/`.
- Tree, decompilation and language switch: clicking `Greeter` decompiles it to C#, switching the toolbar language to `IL` produces IL (`.class`), switching back restores C#.
- Search: query `Greet` returns results.
- About dialog: exposes license, notices and the JS license link; fetching `assets/THIRD-PARTY-JS-LICENSES.txt` lists CodeMirror and Lezer notices.
- Project export: download is a ZIP containing `HelloDecompiler.csproj` (SDK-style `net11.0`) and `Program.cs` with decompiled C#.
- Invalid assembly upload is rejected without breaking loaded state.
- Root hosting: the same build boots at `/` without depending on `/webapps/ilspy/`.
- No uncaught page errors and no failed HTTP responses occurred during the run.

In minimal containers without desktop libraries or fonts, install the Chromium OS dependencies first (`npx playwright install-deps chromium`, or equivalent) so headless Chromium can launch.

## 5. Not verified in this environment

- Firefox and Safari (no browser available in the test environment). The app uses standard ES2022 modules, WebAssembly, fetch, Blob URLs and localStorage; .NET 11 browser-wasm requires a current browser. Automated regression coverage is Chromium-only.
- Interactive multi-hour sessions and memory ceilings; only the reported assemblies and export were exercised.
- Editing, writing or executing exported C# projects with a separate `dotnet build` (the ZIP structure and contents were validated, not compiled).

## 6. Deployment verification (AiWebPorts)

- **Main branch registration**: verified on GitHub `main` that ILSpy is registered in `sw.js`, `branches.json`, `js/branch-apps.js`, `js/data.js` (Apps list and GitHub Apps category), `js/apps/index.js` and `js/apps/branch.js`, with icon `assets/icons/app-ilspy.png` (40,231 bytes, SHA-256 `66bf0638191f98cf2427d72ad9d6294d2986a4b80a07a336c7d0afdc9ae8bdac`, a copy of `ilspy-256.png`). Concurrent edits to `main` twice removed ILSpy entries during the session; both were restored while keeping the other changes (commits `3b0e192` and `90ee364`) and the final state was rechecked after the `ILSpy` branch update. Temporary publish workflows removed themselves, so `.github` is absent from `main`.
- **Real AiWebPorts shell end-to-end**: served a local clone of `main` with Python's static server, opened it in the preview browser, unlocked the test account, and used Start → GitHub Apps → ILSpy tile. The tile opened window "ILSpy (GitHub)" with "GitHub live" and "GitHub branch · ILSpy/site · MIT"; its iframe loaded `/test-main/webapps/ilspy/index.html` (same path shape and service-worker proxy as production `/webapps/ilspy/index.html`) and the app auto-opened `HelloDecompiler` with decompiled `Program` and 18 tree rows. The test copy was removed afterward.
- **Deployment check script**: `npm run test:deployment` verifies the live GitHub `main` entries and `ILSpy` branch files (including `site/assets/THIRD-PARTY-JS-LICENSES.txt`, docs, scripts and site HTML) through raw GitHub/API URLs. See the final delivery report for the last observed run.

See [compatibility-matrix.md](compatibility-matrix.md) and [known-limitations.md](known-limitations.md) for scope.
