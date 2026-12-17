# Technical report — ILSpy source investigation

## 1. Source under study

- Repository: https://github.com/icsharpcode/ILSpy
- Pinned commit: `fd8145aba2898f53241ee4551a0f557bc4ce6b70`
- License: MIT (`LICENSE`, Copyright (c) 2011-2025 AlphaSierraPapa for the ILSpy team)
- Product investigated: ILSpy desktop (Avalonia), the `ICSharpCode.Decompiler` engine and the shared `ICSharpCode.ILSpyX` platform library.
- Engine version reported at runtime by the port: ILSpy 11.3 (.NET 11.0.1 browser-wasm runtime, `ICSharpCode.Decompiler` assembly version 11.3.0.0).

## 2. Languages, frameworks and build system

| Area | Findings |
|---|---|
| Primary language | C# — about 1,960 `.cs` files in the checkout (excluding `bin`/`obj`). |
| Other languages | Visual Basic (`~21 .vb`, test/legacy fixtures), IL assembly (`~93 .il` test inputs), PowerShell scripts (`~21 .ps1`), JavaScript/HTML (Mermaid diagram helper in `ICSharpCode.ILSpyX`), XML/XAML/AXAML. |
| Desktop UI framework | Avalonia (`Avalonia`, `Avalonia.Desktop`, compiled bindings; 29 `.axaml` views in `ILSpy/ILSpy`), targeting `net10.0` desktop RIDs (win-x64/arm64, linux-x64/arm64, osx-arm64). |
| Engine framework | `ICSharpCode.Decompiler` targets `netstandard2.0`; `ICSharpCode.ILSpyX` is the cross-platform platform layer. Both are UI-independent class libraries and are directly reusable. |
| Build system | MSBuild / .NET SDK, `global.json` pins SDK `11.0.100` (`rollForward: major`, prerelease allowed). Central package versions via `Directory.Packages.props`, NuGet lock files and `TreatWarningsAsErrors=true` repo-wide. Solution files (`*.slnx` / `*.slnf`). |
| Key engine dependencies | `System.Reflection.Metadata`, `System.Collections.Immutable`, `Mono.Cecil`, `Humanizer` (via ICSharpCode.Decompiler), `System.Text.Json`; desktop shell adds Avalonia, AvaloniaEdit, System.Composition (MEF), etc. |

The repository also contains satellite projects that are not part of the desktop ILSpy window: `ICSharpCode.BamlDecompiler`, `ICSharpCode.ILSpyCmd`, PowerShell module, Visual Studio add-in (`ILSpy.AddIn.VS2022`), installer (`ILSpy.Installer`), ReadyToRun tooling and test suites.

## 3. Platform-specific APIs and browser implications

| Desktop concern | Desktop implementation | Browser replacement in this port |
|---|---|---|
| Windowing and docking | Avalonia windows, docks, tab pages, `App.axaml` themes | Browser-native HTML/CSS/JS shell: menus, toolbar, split tree/editor, tab strip, omnibar, search pane, status bar, modals |
| File open / save | Native file dialogs, drag-drop, command line arguments, recent files | `<input type=file>` picker, HTML5 drag/drop overlay, bundled sample URLs, download anchors + Blob URLs |
| Assembly resolution | GAC/framework directories, NuGet feeds, reference assemblies, user assembly list | `ILSPREF1` pack of .NET 11.0.1 reference assemblies registered at boot; other loaded assemblies; embedded resources; no local disk/GAC/network resolution |
| Settings | XML/JSON settings in user profile, option pages | `localStorage` (`ilspy-web-settings-v1`, `ilspy-web-left-width`) |
| Code editor | AvaloniaEdit with `.xshd` syntax definitions and C# custom highlighter | CodeMirror 6 + `@replit/codemirror-lang-csharp`; IL uses a custom StreamLanguage tokenizer; colors driven by CSS variables copied from ILSpy palettes |
| Themes | Avalonia light/dark resource dictionaries, `SyntaxColorPalettes.cs` | CSS custom properties on `#app` and `<html data-theme>`; light and dark palettes (window/tree/toolbar borders/editor/syntax colors) |
| Clipboard / downloads | System clipboard, SaveFileDialog | `navigator.clipboard` with `execCommand('copy')` fallback; Blob download anchors |
| Threading | Background decompilation tasks and UI thread marshaling | Engine exports are synchronous and run on the browser main thread; the UI yields with `requestAnimationFrame` + `setTimeout` (`nextPaint()`) before long calls so loading indicators render |
| Process / command line / plugins | Startup arguments, MEF plugins, ILSpyCmd | Not available in browser; core app only |
| Networking / audio | Desktop has no core audio; optional NuGet feeds/updates | No audio; no external network calls at runtime (all assets local except optional outbound GitHub links) |

## 4. Graphics, input, storage and asset formats

- **Graphics**: vector icons (SVG), application icons (ICO/ICNS/PDN), PNG package icons, Avalonia XAML drawing. No 3D, shaders, sprites, audio, music, video, particles, level data, skeletons, animations or bundled fonts exist in the repository.
- **Input**: mouse, keyboard, context menus, drag and drop, clipboard.
- **Storage**: settings, recent files/lists, assembly list. In the browser only settings and panel width persist; assemblies are re-opened per session.
- **Assets found upstream**:
  - 76 SVG UI icons in `ILSpy/ILSpy/Assets/Icons/` plus `NuGet.png` (origin table in `Assets/README.md`, mostly VS 2017 Image Library/Icon Pack, with ILSpy-authored combinations).
  - App icons: `ILSpy-Large.ico` (256 px multi-size), `ILSpy.ico`, `ILSpy.icns`, `ILSpy.pdn`, macOS `Info.plist`.
  - Text/docs: `LICENSE`, `doc/ILSpyAboutPage.txt`, `doc/third-party-notices.txt`.
  - Syntax definitions: `CSharp-Mode.xshd`, `ILAsm-Mode.xshd`, `Asm-Mode.xshd`, `XML-Mode.xshd`; palettes in `Themes/SyntaxColorPalettes.cs`.
  - UI definitions: 29 `.axaml` files; localization resources (`Properties/Resources.resx`, installer `.wxl`, add-in `.resx`).
  - Test fixtures (images, `.resources`, XML) and unrelated projects.

The full inventory, hashes, provenance and reuse decisions are in [asset-inventory.md](asset-inventory.md), generated by `scripts/asset_inventory.py`.

## 5. Existing tools and strategies considered

| Candidate | Assessment | Decision |
|---|---|---|
| **.NET WebAssembly (`dotnet publish` for `net11.0-browser`) with `[JSExport]`** | Official toolchain available locally (.NET 11.0.101 + wasm-tools). `ICSharpCode.Decompiler` targets `netstandard2.0` and compiles without source changes; Mono.Cecil and System.Reflection.Metadata work in the browser-wasm runtime. | **Chosen for the engine and resolver.** |
| **Blazor WebAssembly** | Would ship the same engine, but adds a Razor component model and renderer we do not need; JS interop for CodeMirror and fine-grained desktop-like chrome is simpler with plain JSExport plus a JS shell. | Not used. |
| **Avalonia Browser** | Would attempt to reuse the desktop Avalonia views. The desktop project targets `net10.0` desktop RIDs and depends on desktop-specific windowing, docking, native dialogs and server GC tuning. Browser Avalonia adds a large Skia/WebGL stack and is a poor fit for embedding into the AiWebPorts iframe window. It was rejected earlier in the investigation. | Rejected; browser-native shell instead. |
| **Uno Platform / SkiaSharp / Silk.NET** | Extra rendering stacks or incomplete support for the Avalonia desktop code; none avoids a UI rewrite. | Not used. |
| **CLI wrappers (ILSpyCmd), CheerpJ, Mono interpreter, server-side decompilation** | Would not run the real desktop UX locally or would need a server; the requirement is a static client-side site. | Not used. |
| **CodeMirror 6** | Mature browser editor with C# Lezer grammar (`@replit/codemirror-lang-csharp`), search, folding, wrapping, virtualization, CSS-variable theming. | **Chosen for the code view.** |
| **esbuild** | Fast single-file ESM bundling of the JS shell and CodeMirror dependencies. | **Chosen for frontend bundling.** |
| **Upstream assets** | 76 SVG icons + NuGet icon, `ILSpy-Large.ico`, About/license/notices, `.xshd` palettes can be reused under MIT. | **Reused** byte-for-byte (logo frame extracted to PNG). |

Existing browser projects were found and assessed during the investigation:

- **Kirill Osenkov's ILSpy.Browser** (source: [ljcollins25/ILSpy `browser` branch](https://github.com/ljcollins25/ILSpy/tree/browser); published in [Ref12 webbox](https://ref12.github.io/webbox/ilspy/)) — runs Avalonia ILSpy on .NET WebAssembly. It proves the engine/runtime route works in a browser, but keeps the Avalonia/Skia WebAssembly UI stack and is not integrated into AiWebPorts. Its public listing also confirms the workload-free `net11.0-browser` build approach.
- **Kluzo** ([kluzo.net](https://kluzo.net/)) — hosted client-side WebAssembly .NET decompiler and assembly browser that states it is powered by ILSpy. It is a hosted service, not an open reusable frontend source, and its feature set does not include the AiWebPorts shell integration or ILSpy project export.

Neither project is a drop-in fit for the requirement to ship the port source, static site and AiWebPorts app registration as one deliverable. The chosen route therefore compiles the real engine from upstream source and rebuilds the Avalonia shell with web primitives and a JSExport bridge; the existing projects serve as feasibility and behavior references.

## 6. Technical conclusions

1. ILSpy's value is its decompiler engine, and that engine is portable .NET code with no desktop UI dependency.
2. The desktop shell is Avalonia-specific and must be replaced, not compiled, for a static browser app that sits inside an iframe window.
3. A hybrid architecture preserves the most original functionality: real `ICSharpCode.Decompiler` + `ICSharpCode.ILSpyX` compiled to browser WebAssembly, with a thin C# JSExport wrapper and a browser-native UI using original assets and palettes.
4. The browser lacks a GAC/NuGet filesystem, so a packed set of .NET reference assemblies plus the loaded assemblies is required for accurate type resolution.
5. All original visual identity assets needed by the port (icons, logo, notices) are MIT-licensed upstream and can be preserved without replacement art.
