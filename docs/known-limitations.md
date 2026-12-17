# Known limitations

This port uses the real Wireshark 5.0.0 dissection engine and preserves a large part of Wireshark's desktop workflow. The gaps below are real and intentional; they are listed so users are not misled.

## 1. Browser platform limits

- **No live packet capture.** Browsers cannot access network interfaces or capture drivers. The Capture menu shows an explanation and disabled Start/Stop/Options/Capture Filters items. Open saved capture files instead.
- **Memory ceiling.** Capture bytes, dissected frames and decoded data sources live in browser memory (plus the ~76 MB uncompressed WASM module). Very large captures (hundreds of megabytes / millions of packets) may hit tab memory limits or become slow. The packet list is virtualised, but full-capture operations (filtering, I/O graph, export dissections) still depend on the engine and memory.
- **First load is ~22 MB compressed.** `wiregasm.wasm.gz` (21.5 MB) and `wiregasm.data.gz` (0.5 MB) are fetched and inflated once, then stored in the Cache API. Private browsing or strict storage policies may prevent caching, causing a re-download on reload.
- **Requires a modern browser.** Module Web Workers, WebAssembly, `DecompressionStream('gzip')`, Cache API and IndexedDB are required (current Chrome/Edge/Firefox/Safari). Very old browsers show an engine load error.
- **One capture per tab.** There are no multiple capture windows/tabs inside the app; open another browser tab for another capture. Download-based saving replaces native Save dialogs.

## 2. Reduced preference and protocol support

- **Only a subset of preference types is editable.** Preferences supports booleans, unsigned integers, strings, enums and ranges. UAT tables, colour selectors, filename/directory prefs and dissector-table prefs are displayed as read-only/unsupported where present.
- **Engine preferences are session-scoped.** Changes to protocol preferences and Enabled Protocols apply immediately and survive capture reloads, but are **not persisted across a full page reload**. Desktop Wireshark writes them to a preferences file. Appearance/UI preferences (theme, font size, layout, time format, colourise, pane ratio) and display-filter history *are* persisted in localStorage; recent captures persist in IndexedDB.
- **No preference import/export or configuration profiles.** Only the default profile exists.
- **No colour-rule editor, custom columns, column-width editor, name-resolution settings, Decode As, time shift, or UAT editors.** The app uses Wireshark's default columns, default name resolution and built-in colour rules.
- **Lua plugins cannot be added from the UI.** The worker exposes `addPlugin` and `reloadLuaPlugins`, but no plugin manager is provided.

## 3. Behaviour differences from desktop Wireshark

- **Ignored packets stay in the list.** Marking a packet ignored dims it (`.ignored`), but there is no “Show ignored packets” toggle, so the row is not hidden.
- **Export Packet Dissections supports plain text, JSON and CSV** with all/displayed/selected ranges. Desktop Wireshark's extra export options (e.g. packet summary/range variants beyond these, PSML/PDML variants) are not all exposed. The JSON format follows the engine's `frame.layers` structure, which can include renamed duplicate protocol keys (for example `tcp_2` when a packet has two TCP roots). The text export mirrors the protocol tree with tab indentation.
- **Find Packet** searches protocol-tree labels, raw bytes or packet-list columns. It is not a full port of every desktop search option (e.g. “Multiple occurrences”, “Character set” choices, “YAML” scope are absent). Display-filter mode applies the filter and selects the next match.
- **Packet comments cannot be edited.**
- **Copy actions rely on the browser clipboard.** If Clipboard API permission is blocked, the fallback may fail; the app reports success/failure by toast. Read-back could not be verified in the preview browser.
- **Conversations/Endpoints/Export Objects** use Wireshark taps. Taps require protocol names supported by the engine; error messages from the engine (e.g. “conv tcp not found” for an unsupported/lower-case protocol) are shown in the dialog. Available tabs are fixed to Ethernet, IPv4, IPv6, TCP, UDP and HTTP/TFTP/SMB/DICOM/IMF export objects.
- **Follow streams** are verified for HTTP and TCP. Other follow protocols depend on the engine returning follow candidates; the context menu lists what the engine reports for the selected packet.
- **Time display formats** are limited to relative, delta, UTC and local. Custom absolute formats and time reference precision options follow the desktop defaults.
- **No packet-list keyboard cursor model identical to Qt.** Roving selection works through Go menu/shortcuts and row clicks; the protocol tree has arrow-key navigation.
- **Protocol Preferences context entries use the labels supplied by the engine** (e.g. “User Datagram Protocol, Src Port”), and open the Preferences dialog at the matching module.

## 4. UI and visual limits

- **Close visual approximation, not pixel-identical Qt.** The shell reproduces Wireshark's layout, icons, menus, colours and typography closely, but is an independent Vue implementation. Some icons/controls differ in size/spacing from Qt.
- **Welcome page is an addition**, not present in desktop Wireshark; it provides sample captures, recents and privacy information.
- **Responsive layout is basic.** Below 760 px, layout 2 stacks details above bytes, some header text hides, and the toolbar scrolls horizontally. Tables/dialogs may need horizontal scrolling on very narrow screens.
- **No printing, no native menu bar integration, no OS drag-out.**
- **The Wireshark logo wordmark** uses the outlined layer of the upstream `wslogo.svg`; the original font-dependent text layer is disabled because desktop fonts are unavailable in browsers. In dark theme the logo is inverted with a CSS filter.

## 5. Unverified areas

See [testing.md](testing.md#4-not-tested--not-verified) for the list of implemented features that were not individually exercised (cross-browser testing, drag-and-drop, clipboard read-back, large-capture performance, DICOM/IMF objects, SMB objects, Prepare as Filter, Zoom, Local Time, System theme) and for the Chromium-only test scope.
