# Porting strategy

## 1. Chosen approach: hybrid port (real engine in WebAssembly + browser-native shell)

ILSpy is split into a reusable .NET decompiler engine and an Avalonia desktop shell. The port compiles the real engine to WebAssembly and rebuilds only the shell with browser APIs.

```
┌────────────────────────────────────────────────────────────────────────────┐
│ Browser (static site under / or /webapps/ilspy/)                           │
│                                                                            │
│  index.html + styles.css + js/main.js  (menus, toolbar, tabs, dialogs)      │
│      ├─ tree.js        Assembly explorer tree (lazy members, metadata)     │
│      ├─ codeview.js    CodeMirror 6 editor (C# Lezer parser, custom IL)    │
│      ├─ metadata.js    PE headers overview + metadata table grid           │
│      ├─ search.js      Search pane (modes, query syntax, reveal)           │
│      ├─ dialogs.js     About / Options / Export / Shortcuts / modals       │
│      └─ engine.js      Boots .NET wasm, wraps [JSExport] calls             │
│                                                                            │
│  _framework/  dotnet.js + dotnet.native.wasm + Mono runtime + assemblies   │
│  refs/net11.0.pack   176 .NET 11 reference assemblies (ILSPREF1, 6.2 MB)  │
│  samples/            HelloDecompiler.dll, ICSharpCode.Decompiler.dll       │
│  icons/ assets/      original ILSpy SVGs, logo, notices                   │
└───────────────────────────────┬────────────────────────────────────────────┘
                                │ JSExport (synchronous, JSON strings / byte[])
┌───────────────────────────────▼────────────────────────────────────────────┐
│ ILSpy.WebEngine (src/ILSpy.WebEngine, compiled into the wasm bundle)       │
│  Program.cs        [JSExport] surface                                      │
│  Engine.cs         assembly registry, lifetimes, export dispatch           │
│  Resolver.cs       reference pack + loaded assemblies resolver             │
│  InfoBuilder.cs    types/members + CSharpAmbience labels + ILSpy icons     │
│  Decompiler.cs     CSharpDecompiler / ILLanguage / WholeProjectDecompiler  │
│  MetadataBrowser.cs PE/COFF/CLI headers, tables, heaps, table dumps        │
│  Search.cs         ILSpy-style query parser + type/member/token/resource   │
│  Settings.cs       JSON -> DecompilerSettings + C# language version        │
└───────────────────────────────┬────────────────────────────────────────────┘
                                │ project references (unmodified upstream source)
┌───────────────────────────────▼────────────────────────────────────────────┐
│ ICSharpCode.Decompiler 11.3 (netstandard2.0) + ICSharpCode.ILSpyX          │
│ Mono.Cecil, System.Reflection.Metadata, System.Collections.Immutable ...   │
└────────────────────────────────────────────────────────────────────────────┘
```

### Approach comparison

| Approach | Fit for ILSpy | Result |
|---|---|---|
| A. Direct compilation of the whole app | Engine compiles, Avalonia desktop UI does not target this static iframe use case | Engine compiled; UI not |
| B. Compatibility layer | Needed for filesystem/GAC resolution | `ILSPREF1` reference pack + in-memory loaded assembly resolver |
| C. Existing runtime | No ready browser runtime for the ILSpy desktop app | Not viable |
| D. Hybrid port | Real engine as WASM, JS/HTML shell, browser file/clipboard/storage APIs | **Chosen** |
| E. Partial rewrite | Only the shell and JSExport wrapper are rewritten | Applied together with D |
| F. Engine/project recovery | Not applicable (source is open and available) | Not used |

## 2. Engine wrapper design

- **`Program.cs`** exposes 12 `[JSExport]` functions: `GetAppInfo`, `RegisterReferencePack`, `LoadAssembly`, `RemoveAssembly`, `ClearAssemblies`, `GetTypeMembers`, `Decompile`, `Search`, `GetMetadata`, `DumpMetadataTable`, `GetResourceText`, `ExtractResource`, `ExportProject`.
- **Synchronous calls**: JSExport calls return strings (JSON) or `byte[]` (marshaled as `Uint8Array`). The UI updates a loading indicator, awaits `nextPaint()` (two frames) and then calls the engine so spinners are visible before a long main-thread decompile.
- **Assembly registry**: `Engine.cs` keeps an in-memory list of `AssemblyEntry` objects (`PEFile`, `DecompilerTypeSystem`, type maps, members cache, search index). Assemblies are never written to disk.
- **Reference resolution**: `Resolver.cs` implements `IAssemblyResolver` over (1) 176 .NET 11.0.1 reference assemblies unpacked from `refs/net11.0.pack` into memory and (2) other loaded assemblies. `ICSharpCode.Decompiler` falls back to its own metadata-only resolution when a reference is missing. `AssemblyResolver` reports resolved/unresolved status shown in the References folder and assembly info.
- **Decompilation**: `Decompiler.cs` calls `CSharpDecompiler` for assembly/namespace/type/member scopes, `ICSharpCode.Decompiler.IL.ILReader`/`ILDisassembler` style output through `ICSharpCode.Decompiler`'s IL language for IL, and `WholeProjectDecompiler` + `ZipArchive` for project export. Settings are built from the UI JSON via `SettingsFactory` using real `DecompilerSettings` properties and `CSharp.LanguageVersion`.
- **Tree labels and icons**: `InfoBuilder.cs` uses `CSharpAmbience`/`ILSpy`-style formatting and produces ILSpy icon names and overlays (accessibility + static + extension), including nested types and compiler-generated members. The UI composites overlays the same way as ILSpy's `LayeredImage` (base 80% top-left; overlays full-size, extension below static below access in z-order).
- **Metadata browser**: `MetadataBrowser.cs` reads DOS/COFF/Optional headers, CLI header, data directories, sections, debug directory, non-empty ECMA-335 tables and heap sizes. `DumpMetadataTable` uses `System.Reflection.Metadata` row enumeration with cached row counts and limit handling.
- **Search**: `Search.cs` implements ILSpy-like query parsing (whitespace terms, `+` required, `-` excluded, `=` exact, `~` fuzzy, `/regex/`, quotes, `inassembly:`, `innamespace:`, prefixes `t:`, `m:`, `md:`, `f:`, `p:`, `e:`, `n:`, `@:`, `a:`, `r:`, `tm:`), scores and returns up to 500 results, including token search and scope filtering. Constant/literal mode `C` returns a clear "not supported" message.
- **No upstream edits**: upstream `ICSharpCode.Decompiler` and `ICSharpCode.ILSpyX` are referenced as project references without source changes. The only addition to the upstream tree is the separate `ILSpy.WebEngine` project.

## 3. Browser shell design

- **Layout and chrome**: menu bar (File, View, Language, Help), toolbar with original icons and text labels, resizable left "Assemblies" pane, tab strip, omnibar breadcrumbs with Copy button, editor/panel host, empty welcome state, bottom-docked search pane, status bar (caret position, language, assembly count, engine/runtime), toasts, custom context menu, drag/drop overlay, modal dialogs.
- **Palettes**: light window `#F0F0F0`, pane `#FFFFFF`, editor `#FFFFE1`, tab strip `#ECECEC`, active tab `#007ACC` with white text, omnibar `#F3F3F3`, selection `rgba(0,122,204,.20)` with `#005A9E` border; dark window `#252526`, pane/editor `#1E1E1E`, toolbar `#2D2D30`, borders `#3F3F46`, blue active tab; syntax colors from `CSharp-Mode.xshd` (light) and `SyntaxColorPalettes.cs` (dark) mapped to CSS variables (`--syn-*`).
- **Tree**: flat rendered rows with depth styling, virtualization not needed for typical assemblies; lazy member loading per type; special rows for PE headers, tables, heaps, references, resources, namespaces, nested types and members; keyboard arrows/Enter and context menu.
- **Tabs**: kinds `code` (C#/IL), `metadataOverview`, `metadataTable`, `resource`, `reference`; content-keyed deduplication; per-tab CodeMirror state; middle-click and close buttons; history stack with back/forward buttons and Alt+Left/Right.
- **Editor**: CodeMirror 6 with C# syntax highlighting, custom IL StreamLanguage, brace folding, line wrapping compartment, active line, selection colors, search panel (Ctrl+F), clipboard support and cursor reporting.
- **Dialogs**: About (About / License / Third-party notices loaded from copied upstream text files), Options (Decompiler and Display tabs), Export to Project (assembly choice, SDK-style and nested namespace options, progress and ZIP download), Keyboard Shortcuts, plus generic modal infrastructure with focus trap and Esc handling.
- **Settings**: `localStorage` key `ilspy-web-settings-v1` (theme, language, fontSize, editorFont, wordWrap, csharpVersion, decompiler options, SDK-style export default ON — an intentional web deviation from desktop's default, nested namespace dirs OFF) and `ilspy-web-left-width`.
- **Boot**: the app loads .NET wasm, registers the reference pack, then fetches and auto-opens `HelloDecompiler.dll` → `Program`, with a progress overlay and error reporting. If auto-load fails, the empty state still lets the user open files.
- **Relative URLs only**: `new URL('_framework/dotnet.js', document.baseURI)`, `refs/net11.0.pack`, `samples/...`, `icons/...`, `assets/...` all resolve under the current app path, verified both at `/` and `/webapps/ilspy/`.

## 4. Asset strategy

- 76 original ILSpy SVG icons + `NuGet.png` copied byte-for-byte.
- `ILSpy-Large.ico` copied byte-for-byte as `favicon.ico` and `ilspy.ico`; its 256×256 RGBA frame extracted losslessly to `ilspy-256.png` (used in the welcome/About UI and as the AiWebPorts app icon).
- About text, MIT license and third-party notices copied byte-for-byte and shown in the About dialog.
- No replacement icons or generated art were needed. `.xshd` files are not loaded at runtime; their color tokens are mirrored in CSS variables.
- Details and hashes: [asset-inventory.md](asset-inventory.md).

## 5. Build and deployment pipeline

1. `scripts/build-engine.sh`:
   - clones `https://github.com/icsharpcode/ILSpy.git` at `fd8145aba2898f53241ee4551a0f557bc4ce6b70` into `.build/ILSpy` (or checks out the pinned commit in an existing working tree),
   - copies `src/ILSpy.WebEngine` into the upstream tree,
   - runs `dotnet publish ... -c Release -o .build/publish` (`net11.0-browser`, no debug symbols, wasm-tools).
2. `scripts/bundle-web.mjs --out site --framework .build/publish/wwwroot/_framework`:
   - esbuild bundles `src/web/js/main.js` (CodeMirror 6) into `site/app.js` (~610 KB minified),
   - copies `index.html`, `app.css`, `icons/`, `assets/`, `samples/`, `refs/`,
   - replaces `site/_framework` with only the 39 plain runtime files (`.br`/`.gz` are stripped because GitHub Pages/raw proxy and the AiWebPorts service worker do not use precompressed side files).
3. `build.sh` orchestrates the above and optionally rebuilds the sample or skips the engine build.
4. Deployment in AiWebPorts: branch `ILSpy` contains `site/` plus the source/scripts/docs tree; `main` registers `PROXY_APPS.ilspy = { branch: 'ILSpy', root: 'site' }`, a `branches.json` entry, the `branch-apps.js` fallback catalog entry, the `APPS.ilspy` Start-menu data entry, and the app icon `assets/icons/app-ilspy.png`.

## 6. Performance and memory choices

- Release WebAssembly with `DebugType=none`, `EventSourceSupport=false`, `MetricsSupport=false`, `UseSystemResourceKeys=true`, invariant culture off (needed for decompiler output) and no precompressed duplicates.
- Final site: 129 files, ~24 MB on disk; `_framework` 12.6 MiB, reference pack 6.2 MB, decompiler sample 3.1 MB, icons/assets/shell < 1.5 MB.
- Most decompilations finish in tens to hundreds of milliseconds; the 101,007-character `CSharpDecompiler` type takes ~3.5 s on the test machine. CodeMirror virtualizes large documents so only visible lines are in the DOM.
- All assemblies stay in WASM memory until closed; the Close Assembly action calls `RemoveAssembly` to free the engine entry and revokes resource blob URLs for its tabs.
