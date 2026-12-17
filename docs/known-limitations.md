# Known limitations

This port preserves the real ILSpy decompiler engine and the visual identity, but it is a browser-native shell, not the Avalonia desktop binary. The following limitations are known.

## Engine and platform

1. **Main-thread decompilation.** JSExport calls are synchronous inside the browser's WebAssembly instance. Large types block the UI until decompilation finishes (for example, `CSharpDecompiler` takes about 3.5 s and returns 101,007 characters). Loading overlays render before the call, but there is no progress bar or cancel button during a call.
2. **Memory ceiling.** The .NET wasm app uses a single linear memory with a 2 GB maximum; large assemblies remain in memory until their assembly is closed. Extremely large or numerous assemblies may hit browser memory limits.
3. **No PDB loading.** Only managed PE files (`.dll`, `.exe`, `.winmd`, `.netmodule`) are accepted. Portable PDBs cannot be opened, so debug-info options only apply to embedded/native debug data.
4. **Limited reference resolution.** The browser has no GAC, NuGet cache, or filesystem assembly folders. Reference resolution uses the packed .NET 11.0.1 reference assemblies (`refs/net11.0.pack`) and other loaded assemblies. Unknown references fall back to metadata-only resolution, so some decompiled code may differ from desktop ILSpy with full reference paths or NuGet packages.
5. **Single-threaded wasm runtime.** There is no COOP/COEP setup and no multithreaded engine; performance and startup time depend on the browser and device.
6. **Startup work.** Every session downloads/loads the .NET runtime (~12.6 MiB framework), the 6.2 MB reference pack and the sample DLL; browsers cache HTTP resources, but the engine is reinitialized per page load.
7. **Browser support.** Verified only in the Chromium-based preview browser. Firefox and Safari with current WebAssembly support are expected to work but were not tested. Very old browsers without WebAssembly or ES2022 modules are unsupported.

## Features not ported

- **Constant/literal search (mode C)** returns a clear "not supported in this web port" message. Other search modes and query syntax are implemented.
- **Languages beyond C# and IL** (VB, F#, C++/CLI, BAML/XAML decompilation) are not available.
- **Plugins/MEF extensions, ILSpyCmd, assembly comparison, analyze mode, BAML decompiler, bookmarks, tab drag-reordering, split editor panes, assembly explorer filter box, Save As for a single document, opening files from disk references, recent-file list, printing** are not included.
- **UI localization**: the web UI is English-only; upstream localized `.resx`/`.wxl` resources were not ported.
- **Advanced desktop settings**: only core decompiler options and display options shown in Options are persisted. Some desktop-only settings (recent files, assembly search paths, language mappings, external tools, etc.) do not exist here.
- **System theme following**: light/dark is an explicit toggle; there is no "follow OS theme" mode.
- **Whole project export** downloads a ZIP archive instead of writing a folder. The default for "Use SDK-style project format" is ON in the web port (the task brief for this port explicitly asked for that override; desktop ILSpy defaults differ).
- **No service worker of its own**: offline use relies on browser HTTP caching or the optional AiWebPorts branch cache.

## Visual and behavioral differences

- The shell is reconstructed with HTML/CSS/CodeMirror rather than Avalonia/AvaloniaEdit. Layout conventions, palettes and original SVG icons match ILSpy closely, but pixel-level Avalonia metrics, docking animations, native menus and editor internals differ.
- CodeMirror 6 provides editing, folding, search and cursor movement; it is not AvaloniaEdit. There are no ILSpy-specific editor features such as custom folding regions beyond brace folding or syntax-aware brace matching beyond CodeMirror's defaults.
- Original `ILSpy-Large.ico` and the extracted 256×256 PNG are used; the separate desktop packaging icons (`ILSpy.ico`, `ILSpy.icns`, `ILSpy.pdn`) are not shipped.
- Icons are the original ILSpy SVGs without retinting. On the dark theme their light/dark contrast is lower than on the light theme because upstream ships one icon set for both.
- Tree rows show ILSpy-style signatures (for example `Main(string[]) : void`), which can be longer than desktop's compact labels in a narrow pane; labels truncate with a title tooltip.
- Status bar messages reflect the most recent action; switching between already-open tabs does not reset the previous action text.
- On narrow viewports (≤720 px) the left pane is forced to about 190 px by CSS, while the user's resized width stays stored for wider windows.
- The About dialog loads the copied upstream notices; it does not fetch live GitHub release notes or update checks.
- The port is a static site and does not include the desktop app's auto-update, NuGet feeds or GitHub integration beyond links.

## Assets intentionally not reused

- Avalonia `.axaml` views, desktop packaging files (`ILSpy.ico`, `ILSpy.icns`, `ILSpy.pdn`, macOS plist), localized resources and test fixtures are not needed by the browser port and are not redistributed. See [asset-inventory.md](asset-inventory.md) for the complete reuse/not-reused table.
