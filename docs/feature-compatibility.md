# Feature compatibility report

Legend:
- **Verified** — exercised in the running browser app (Chromium preview) and/or by `npm test` as noted.
- **Engine-verified** — covered by `tests/engine-regression.mjs` against the same engine; UI path exists.
- **Implemented, not individually verified** — code is present and builds; not separately exercised in the browser test session.
- **Partial** — useful subset works; desktop behaviour differs.
- **Unavailable** — cannot work in a browser sandbox; disabled with an explanation in the UI.

## 1. Engine and capture formats

| Feature | Status | Evidence / notes |
| --- | --- | --- |
| Wireshark dissection engine | **Verified** | Engine reports Wireshark 5.0.0, 3,154 protocols, 7 standard columns. |
| Original Wireshark display-filter engine | **Verified** | `http` → 4 packets (4, 18, 27, 38); `http.request` → 2 packets; `udp.srcport == 3445` → 49/99 TFTP packets. `npm test` covers validation and autocomplete. |
| Read Wireshark capture formats (PCAP, PCAPNG, CAP, etc.) | **Verified (samples)** | Loaded PCAP and PCAPNG samples: `http.cap`, `dhcp.pcap`, `dns_port.pcap`, `tftp_rrq.pcap`, `http2-16-ssl.pcapng`. Wiretap handles any format Wireshark supports, subject to memory limits. |
| Standard packet-list columns | **Verified** | No., Time, Source, Destination, Protocol, Length, Info from Wireshark. |
| Custom column configuration | **Unavailable** | Only the seven standard Wireshark columns are shown; no column editor. |
| Name resolution toggle / GeoIP | **Unavailable** | Engine defaults only. |
| Lua dissector loading UI | **Unavailable** | Worker dispatch supports `addPlugin`/`reloadLuaPlugins`; no UI is exposed. |
| Live packet capture | **Unavailable** | Browser sandbox has no capture driver access. Capture menu entries are disabled with the text “Live capture needs native OS capture drivers”. |

## 2. Menus and dialogs

| Menu item | Status | Evidence / notes |
| --- | --- | --- |
| **File → Open…** | **Verified** | File chooser opened `dhcp.pcap`: 4 packets, DHCP Discover/Offer/Request/ACK dissections. |
| File → Open Recent | **Implemented, not individually verified (File menu); welcome recents verified** | Welcome page recent list reopened `http.cap` after a full page reload (IndexedDB persisted five captures). The File menu exposes the same list from the same store, but that menu entry was not separately clicked. |
| File → Open Sample Capture | **Verified** | All five bundled samples opened from the welcome cards. |
| File → Save As… | **Verified** | Saved `http.cap`; SHA-256 equals the original sample (`25a72bdf…60d`, 25,803 bytes). |
| File → Export Packet Dissections | **Verified** | CSV (all 43 displayed packets, 44 lines, 5,226 bytes), JSON (selected packet 38, 162,584 bytes, layers `frame,eth,ip,tcp,tcp_2,http,xml`), plain text (selected packet 38, 1,292 lines, 45,039 bytes). All/displayed/selected ranges implemented. |
| File → Export Objects (HTTP) | **Verified** | 2 objects, 21.68 kB: ad HTML (packet 27, 3,608 B) and `download.html` (packet 38, 18,070 B). `npm test` downloads and validates bytes. |
| File → Export Objects (TFTP) | **Verified** | 1 object: `rfc1350.txt` (24.6 kB, packet 98). `npm test` downloads and checks content. |
| File → Export Objects (SMB) | **Verified (empty case)** | Shows “No SMB objects were found.” for captures with none. |
| File → Export Objects (DICOM, IMF) | **Engine-verified (tap exists)** | Tabs and tap dispatch are implemented; no DICOM/IMF sample was available to test. |
| File → Capture File Properties | **Verified** | Shows file name, type, size, encapsulation, packet count, first/last times, hash/summary actions. |
| File → Close | **Verified** | Returns to welcome page and updates recents. |
| **Edit → Find Packet…** | **Verified** | String in list → packet 18; hex in bytes → packet 4 with wrap notice; regex in details (`HTTP/\d\.\d 200 OK`) → packet 27; display-filter find (`http.request`) applied the filter (2 packets) and selected packet 4. Invalid regex stays in dialog with a clear error. |
| Edit → Find Next / Find Previous | **Verified (Next), shared code for Previous** | Find Next repeated the last hex search and selected packet 18. |
| Edit → Mark / Unmark Packet | **Verified** | Row gets `.marked` styling; status shows “Marked/Unmarked packet N”. |
| Edit → Ignore / Unignore Packet | **Partial** | Packet is toggled and dimmed (`.ignored`); unlike desktop Wireshark the ignored packet stays in the list because there is no “Show ignored packets” toggle. |
| Edit → Set / Unset Time Reference | **Verified** | Frame 10 set: time cell shows `0.000000 *`, earlier frame −0.000033, later frames relative; unset restores original times. |
| Edit → Preferences… | **Partial, Verified** | Appearance page plus engine preference tree (868 protocol modules, e.g. HTTP, UDP). Boolean, unsigned integer, string, enum and range editors are implemented. HTTP `desegment_headers` was toggled, applied, capture reloaded, confirmed persisted in-session, then reverted. Unsupported/complex preference types (UAT tables, colors, filenames, dissector tables) are not editable. |
| **View → Colorize Packet List** | **Implemented, not individually verified** | Toggles Wireshark colouring rules; screenshots show default colourising active. |
| View → Time Display Format | **Verified** | Relative, delta and UTC formats switch column header/values correctly (e.g. UTC `2013-05-01 12:24:11.972852`, delta `0.104391`); Local Time shares the formatter but was not separately checked. |
| View → Layout (1–4) | **Verified** | Layout 1 hides details/bytes; layout 3 shows list+details; layout 4 shows list+bytes; layout 2 shows all three. Below 760 px layout 2 stacks details over bytes. |
| View → Zoom In / Out / Reset | **Implemented, not individually verified** | Adjusts the UI font-size variable; shortcuts Ctrl+ +/−/0 are wired. |
| View → Expand All / Collapse All | **Verified** | Ctrl+E expanded the TFTP packet tree to 68 rows; Ctrl+Shift+E collapsed back to 6 rows. |
| View → Theme (Light / Dark / System) | **Verified (Light, Dark)** | Dark theme switches `data-theme="dark"`, dark backgrounds and logo inversion; light restores. System follows `prefers-color-scheme`. |
| **Go → Go to Packet…** | **Verified** | Rejects 999 with “This capture has 43 packets.”; packet 38 selected with correct dissection. Ctrl+G opens and focuses the input. |
| Go → First / Last / Next / Previous Packet | **Implemented** | Uses the same selection code as row clicks and Go to Packet; shortcuts Ctrl+Home/End/Up/Down are wired but were not individually pressed in the browser test. |
| **Capture** menu | **Unavailable by design** | Start/Stop/Restart/Options/Capture Filters/Refresh Interfaces are disabled with a header explaining that native capture drivers are required. Open Capture File works. |
| Analyze → Focus Display Filter | **Verified** | Ctrl+/ focuses the filter input. |
| Analyze → Enabled Protocols… | **Verified** | 3,154 protocols listed/loaded lazily; search `http` → 11 matches. Disabling `http` and applying reloaded the capture and changed packet 4's protocol column from HTTP to TCP; re-enabling restored HTTP. `npm test` repeats the toggle. |
| Analyze → Follow (HTTP, TCP) | **Verified (HTTP), Engine-verified (TCP)** | HTTP stream: peers `145.254.160.237:3372` / `65.208.228.223:80`, 479 B request and 18.36 kB response; ASCII, Hex Dump (1,179 rows), C Array (1,571 rows) and Raw (3 chunks) views worked. `npm test` validates HTTP (3 payloads) and TCP (15 payloads) follow streams. |
| Analyze → Conversations | **Verified** | TCP tab: 2 conversations, 41 packets, 24.81 kB; IPv4: 3 conversations, 43 packets, 25.09 kB; tabs Ethernet/IPv4/IPv6/TCP/UDP; selecting a conversation prepares a filter and disables Follow when not applicable. |
| Analyze → Endpoints | **Verified** | TCP tab: 4 endpoints, 82 packets, 49.63 kB with Tx/Rx columns and sorting. |
| Analyze → I/O Graph | **Verified** | Starts with a 31-bucket “Packets · all packets” series summing to 43; adding a filtered series draws a second line; switching to Bytes draws bars; hover tooltip appears. `npm test` checks 31 buckets and filtered byte series. |
| Analyze → Apply as Filter | **Verified** | Details context menu on UDP source port applied `udp.srcport == 3445` (49/99 packets displayed). |
| Analyze → Prepare as Filter | **Implemented, not individually verified** | Sets filter text without applying. |
| Analyze → Protocol Preferences | **Verified** | Context menu lists protocols in the packet; choosing UDP opens Preferences directly on the UDP module (6 real prefs). |
| Statistics → Conversations / Endpoints / I/O Graph | **Verified** | Same working dialogs as Analyze entries. |
| Statistics → Export Objects | **Verified** | Same working dialog as File → Export Objects. |
| Help → About Wireshark Web | **Verified** | Shows Wireshark 5.0.0, Wiregasm 2.1.0, 3,154 protocols, GPL notice and licence links. |
| Help → Keyboard Shortcuts | **Verified** | Dialog opens with grouped shortcut list. |

## 3. Packet list, details and bytes

| Feature | Status | Evidence / notes |
| --- | --- | --- |
| Packet list selection and keyboard/mouse navigation | **Verified (mouse), Partial (keyboard)** | Clicking rows updates list, details, bytes and status bar; virtualised list scrolls 43–99 packet captures. Column/row keyboard navigation in the list was not individually exercised (Go menu shortcuts and protocol-tree arrow keys were tested). |
| Column sorting | **Verified** | Clicking Length sorts ascending (first 60), descending (first 558), third click restores capture order. |
| Display filter bar | **Verified** | Enter applies (autocomplete is accepted with Tab); invalid `tcp.port ==` shows “Unexpected end of filter expression.”; clear button restores all rows; history and suggestions (HTTP/HTTP2/HTTP3) present. |
| Wireshark colour rules | **Verified** | Green/blue/purple rules visible in HTTP screenshot and returned by engine `bg`/`fg`. |
| Packet row context menu | **Verified** | Mark/Ignore/Time Reference/Apply as Filter/Prepare as Filter/Conversation Filter/Follow/Copy/Protocol Preferences; Follow submenu lists HTTP and TCP. |
| Protocol tree | **Verified** | Multiple top-level layers (Frame, Ethernet, IPv4, TCP, HTTP / UDP, TFTP, DHCP, DNS, TLS); expandable tree; selecting a field highlights bytes; arrow-key tree navigation implemented. |
| Details context menu | **Verified** | Copy submenu (Field Value / Field Name / Full Label / As Filter; “Field value copied to the clipboard.” toast), Apply/Prepare as Filter, Expand/Collapse All Fields, Protocol Preferences. Clipboard read-back could not be checked in the preview browser (permission), so only the app's success toast was confirmed. |
| Packet bytes data sources | **Verified** | Frame 38 exposes `Packet (478 bytes)`, `Reassembled TCP (18364 bytes)`, `Decoded UTF-8 text (18070 bytes)`; tabs switch content and reset selection. |
| Byte views | **Verified** | Hex + ASCII, Hex Dump, ASCII and C Array views; switching works on the 18,364-byte reassembled stream. |
| Field ↔ byte highlighting | **Verified** | Selecting UDP Source Port highlights 4 bytes; clicking a byte selects the matching protocol field (Source MAC) and highlights it. |
| Bytes context menu | **Engine/UI implemented, not individually exercised** | Copy selected byte, hex dump, hex string, text/base64 data source, protocol preferences. |
| Frame jumps and URL links in tree | **Implemented** | `framenum` nodes jump to referenced frames; `http://`/`https://` URL nodes open in a new tab with `noopener`. |

## 4. Welcome page and shell

| Feature | Status | Evidence / notes |
| --- | --- | --- |
| Engine load status and retry | **Verified** | “Wireshark 5.0.0 dissection engine ready · 3,154 protocols loaded”; loading state shows one-time download message. |
| Open capture file button | **Verified** | File picker works. |
| Drag-and-drop overlay | **Implemented, not browser-tested** | Window-level drag/drop handlers and overlay exist; file picker path was tested instead. |
| Sample captures | **Verified** | HTTP (43), DNS (2), DHCP (4), TFTP (99), TLS 1.2 handshake (24). |
| Recent captures | **Verified** | Persist in IndexedDB across reload; show size, packet count and relative time; removable/clearable. |
| Responsive layout | **Verified** | At ≤760 px the header hides secondary text and layout 2 stacks details and bytes vertically; toolbar scrolls horizontally. |
| About/footer/licence links | **Verified** | External links to wireshark.org and GitHub Wiregasm use `rel="noopener"`. |

## 5. Not implemented (desktop features without web equivalent)

- Live capture, capture filters, interface list, capture options.
- Colour filter editor, custom columns/column widths editor, name resolution settings, decode-as dialogs, time shift, packet comment editing, protocol-specific UAT/table editors.
- Lua plugin manager, profiles, import/export of preferences.
- “Show ignored packets” toggle (ignored packets are dimmed but remain visible).
- Printing, native menu integration, multiple capture windows/tabs (one capture per browser tab).
- Engine preferences and protocol toggles are not saved across a full page reload (UI appearance preferences are saved).
