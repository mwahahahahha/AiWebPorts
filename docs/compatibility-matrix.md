# Feature compatibility matrix

Legend: **Yes** = implemented and tested in the browser; **Partial** = core behavior works with a documented difference or subset; **No** = not available in this web port; **N/A** = not applicable to a browser.

## Assemblies and file handling

| Feature | Desktop ILSpy | Web port | Status | Notes |
|---|---|---|---|---|
| Open managed `.dll`, `.exe`, `.winmd`, `.netmodule` | Yes | Yes | **Yes** | File picker, drag and drop and multiple files. Invalid files show a detailed error toast and leave the tree unchanged. |
| Startup sample / recent files | Sample list, recent assemblies | Auto-loads `HelloDecompiler.dll`; empty-state sample buttons | **Partial** | Recent-file persistence is not implemented; bundled samples replace it. |
| Multiple loaded assemblies | Yes | Yes | **Yes** | Tested with `HelloDecompiler.dll` + `ICSharpCode.Decompiler.dll` (1,689 types). |
| Duplicate file protection | Selects/refuses already-loaded assembly | Selects existing assembly and shows "already loaded" | **Yes** | Matches by file name. |
| Close one assembly / close all | Yes | Yes | **Yes** | Removes its tabs and history entries; frees engine entry. |
| Open PDB / debug symbols | Yes (portable PDB) | No | **No** | Only PE assemblies are accepted; `showDebugInfo` only affects data already in the assembly. |
| Resolve framework / GAC assemblies | Yes (GAC, reference assemblies, NuGet, assembly folder) | Packed .NET 11.0.1 reference assemblies + loaded assemblies | **Partial** | 176 framework reference assemblies are packed into `refs/net11.0.pack`. Arbitrary local reference paths and NuGet feeds are unavailable; unresolved references decompile with ILSpy's metadata-only fallback. |
| Drag and drop files | Yes | Yes | **Yes** | Full-window overlay shown while dragging files. |
| Command-line arguments / file associations / shell integration | Yes | N/A | **N/A** | Browser sandbox has no command line or OS file associations. |

## Assembly explorer

| Feature | Desktop ILSpy | Web port | Status | Notes |
|---|---|---|---|---|
| Assembly → Metadata → PE/COFF headers, CLI header, data directories | Yes | Yes | **Yes** | Dos/Coff/Optional headers, Data Directories, Debug Directory, PE Headers overview with sections, CLI, heaps, tables. |
| Non-empty metadata tables + heaps | Yes | Yes | **Yes** | Tables labelled like `02 TypeDef (17)`; heap sizes shown (`#Strings`, `#US`, `#GUID`, `#Blob`). |
| Metadata table dump | Yes (tabbed grid) | Yes | **Yes** | Filter box and "Copy TSV". |
| References folder with resolved state | Yes | Yes | **Yes** | Resolved references show normal assembly icon + reference overlay; unresolved show warning icon. |
| Resources folder, embedded resources | Yes | Yes | **Yes** | Text, image (PNG) and `.resources` (decoded key/value text) previews; extract and copy. |
| Namespaces, nested types, compiler-generated types | Yes | Yes | **Yes** | Global namespace shown as `-`; types sorted with ILSpy icons and overlays. |
| Lazy-loaded member list | Yes | Yes | **Yes** | Backing fields, events, properties, constructors, methods, operators; access/static overlays. |
| Original ILSpy icons and overlay composition | Yes | Yes | **Yes** | 76 original SVGs + `NuGet.png`; base 80% top-left, overlays full-size in extension < static < access z-order. |
| Assembly explorer search/filter box | Yes | No | **No** | Use the Search pane instead. |
| Move Up/Down assembly ordering / remove from list gestures | Yes | No | **No** | Assemblies are listed in load order. |
| Save / export assembly list | Yes | No | **No** | Session-only list. |
| Double-click to expand/collapse nodes | Yes | Yes | **Yes** | Twisty or double-click toggles folders/types. |

## Decompilation

| Feature | Desktop ILSpy | Web port | Status | Notes |
|---|---|---|---|---|
| C# decompilation (assembly, namespace, type, member) | Yes | Yes | **Yes** | Real `ICSharpCode.Decompiler` 11.3. Example: `Greeter` 147 ms, `Program` 192 ms, `CSharpDecompiler` 3.46 s / 101,007 chars. |
| IL disassembly | Yes | Yes | **Yes** | IL output for the same scopes (`Program` 9,167 chars in ~25 ms). |
| Language switching C# ↔ IL | Yes | Yes | **Yes** | Toolbar/menu switches the active code tab in place or activates an existing tab of that language. |
| Context-menu "Decompile as C#/IL" | Yes | Yes | **Yes** | Opens/focuses the tab with that language override. |
| C# language versions (1.0 … Latest / 14.0) | Yes | Yes | **Yes** | 18 versions in Options and toolbar; verified C# 7.3 output differs (explicit types, nullable attributes). |
| Decompiler settings (lambdas, async, iterators, expression trees, auto-properties/events, enum values, fold braces, expand member definitions, debug info, using declarations, dead code/stores) | Yes | Yes | **Yes** | Mapped to real `DecompilerSettings` properties in Options → Decompiler. |
| `F5` refresh active node / reload options | Yes | Yes | **Yes** | Re-decompiles with current options and language. |
| Additional languages (VB, F#, C++/CLI, BAML) | Some via ILSpy/BAML add-ons | No | **No** | Only C# and IL are offered. |
| PDB debug info integration | Yes | No | **No** | No PDB loading. |
| Decompile ready-to-run / BAML / XAML resources | Yes (BAML add-in) | No | **No** | BAMLDecompiler is not part of the engine wrapper. |
| Multi-file / whole assembly export to project ZIP | Yes | Yes | **Yes** | `WholeProjectDecompiler`; SDK-style `.csproj` (default ON in the web UI), resources copied, ZIP downloaded and verified (15 files, 44,940 bytes). |
| Whole project to folder on disk | Yes | No (ZIP download instead) | **Partial** | Browsers cannot write folders; ZIP is downloaded. |
| Assembly compare / analyze / metadata-as-C# | Yes | No | **No** | Not included in the port. |
| Save decompiled code to file | Yes | Via ZIP export or copy | **Partial** | There is no per-tab "Save As"; use Copy or Export to Project. |

## Search

| Feature | Desktop ILSpy | Web port | Status | Notes |
|---|---|---|---|---|
| Type & member, type, member, method, field, property, event, namespace, token, assembly, resource modes | Yes | Yes | **Yes** | Modes TM/T/M/MD/F/P/E/N/@/A/R. |
| Constant/literal search (mode C) | Yes | No | **No** | Mode is listed and returns a clear "not supported in this web port" message. |
| Query syntax: terms, `+`, `-`, `=`, `~`, `/regex/`, quotes, `inassembly:`, `innamespace:`, mode prefixes | Yes | Yes | **Yes** | Implemented in `Search.cs`; max 500 results. |
| Scope selector (all assemblies / one assembly) | Yes | Yes | **Yes** | Dropdown in the search pane. |
| Reveal result in tree and open tab | Yes | Yes | **Yes** | Expands assembly/namespace/type path, selects the row, opens the decompiled tab. |
| OmniBar quick search | Yes | No | **No** | Search pane only. |

## Code view and navigation

| Feature | Desktop ILSpy | Web port | Status | Notes |
|---|---|---|---|---|
| C# syntax highlighting, IL highlighting | Yes | Yes | **Yes** | CodeMirror 6 C# grammar; custom IL tokenizer; light/dark colors from ILSpy palettes. |
| Line numbers, active line, brace folding | Yes | Yes | **Yes** | CodeMirror defaults + custom IL brace folding. |
| Find in document (Ctrl+F) | Yes | Yes | **Yes** | CodeMirror search panel. |
| Word wrap, font size, font family | Yes | Yes | **Yes** | Options → Display; applies immediately. Font choices are browser-safe stacks (monospace/Cascadia/Consolas/Courier/System UI). |
| Tabbed documents, close tab/all tabs, middle-click close | Yes | Yes | **Yes** | Close All Tabs shows the welcome state. |
| Back / forward history, Alt+←/→ | Yes | Yes | **Yes** | Toolbar and shortcuts; history is pruned when an assembly closes. |
| Breadcrumb / omnibar navigation + Copy | Yes | Yes | **Yes** | Crumbs jump to assembly/namespace/type/member; Copy copies whole document. |
| Tree keyboard navigation | Yes | Yes | **Yes** | Arrows, Enter, Home/End, expand/collapse. |
| Tab drag-reorder / split views | Yes | No | **No** | Tabs are fixed in open order; single editor pane. |
| Bookmarks | Yes | No | **No** | Not ported. |

## Appearance, dialogs and settings

| Feature | Desktop ILSpy | Web port | Status | Notes |
|---|---|---|---|---|
| Light theme | Yes | Yes | **Yes** | ILSpy light palette (`#F0F0F0`, `#FFFFE1` editor, `#007ACC` active tab). |
| Dark theme | Yes | Yes | **Yes** | ILSpy dark palette (`#252526`, `#1E1E1E`, `#2D2D30`). |
| System theme sync | Yes | No | **No** | Explicit light/dark toggle only. |
| Original ILSpy logo, About text, MIT license, third-party notices | Yes | Yes | **Yes** | About dialog tabs load the copied upstream files. |
| Options dialog | Yes | Yes | **Partial** | Core decompiler/display options are present; advanced Avalonia/ILSpy options (recent files, language mappings, assembly search paths, etc.) are not. |
| Keyboard shortcuts dialog | Yes | Yes | **Yes** | 17 shortcuts listed. |
| Persisted settings | Yes | Yes | **Yes** | `localStorage`; includes panel width. |
| UI localization | Many languages | English only | **No** | Upstream localized resources were not ported. |
| Plugins / MEF extensions | Yes | No | **No** | Static single-app port. |

## Platform and non-functional

| Feature | Desktop ILSpy | Web port | Status | Notes |
|---|---|---|---|---|
| Windows / Linux / macOS desktop app | Yes | N/A | **N/A** | Runs in modern browsers instead. |
| Static hosting (GitHub Pages, Cloudflare Pages, Netlify, Vercel) | N/A | Yes | **Yes** | Pure static files, relative paths, no server or COOP/COEP. |
| AiWebPorts branch proxy `/webapps/ilspy/` | N/A | Yes | **Yes** | Verified through a subpath test server (`/webapps/ilspy/index.html`); registered in `main` via `PROXY_APPS`. |
| Offline after first load | N/A | Via browser/service-worker cache | **Partial** | No app-specific service worker; AiWebPorts optional branch cache can cache the files. |
| Browser support | N/A | Modern Chromium/Firefox/Safari with WebAssembly | **Partial** | Verified in the Chromium-based preview browser. Not yet run in Firefox or Safari. |
| Performance on huge assemblies | Desktop multi-threaded | Single main-thread WASM | **Partial** | `CSharpDecompiler` (101k chars) ~3.5 s; no cancellation for an in-progress engine call. |
| Memory | Native heap | WASM linear memory (2 GB max) | **Partial** | Large assemblies stay resident until closed. |
