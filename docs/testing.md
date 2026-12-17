# Testing results

## 1. Automated engine regression tests

Command: `npm test` (`node tests/engine-regression.mjs`).

Environment: Node.js v24.22.1, Linux sandbox, `@goodtools/wiregasm@2.1.0` (Wireshark 5.0.0 WebAssembly engine, ESM entry used by the browser bundle), sample captures in `public/samples/`.

Latest run — **18/18 passed**:

```
Wireshark Web engine regression tests
Node v24.22.1 · @goodtools/wiregasm 2.1.0 · sample captures in public/samples

Engine initialised in 380 ms

  PASS  engine reports Wireshark 5.0.0 and seven packet-list columns
  PASS  protocol registry contains 3,154 protocols including toggleable HTTP
  PASS  preference modules expose the HTTP dissector and its boolean preferences
  PASS  http.cap loads with 43 packets and standard summary metadata
  PASS  unfiltered packet list returns frame 1 and frame 4 with real Wireshark columns
  PASS  display filter "http" matches packets 4, 18, 27 and 38
  PASS  display filter validation and autocomplete report engine results
  PASS  frame 4 dissection exposes the HTTP protocol tree and follow candidates
  PASS  frame 38 exposes packet, reassembled TCP and decoded UTF-8 data sources
  PASS  Follow HTTP Stream returns peers, directions and reassembled payloads
  PASS  Follow TCP Stream returns all 15 TCP payloads for the same conversation
  PASS  TCP conversations and endpoints from Wireshark taps
  PASS  Export Objects (HTTP) finds both objects and downloads the original bytes
  PASS  I/O Graph returns 31 one-second packet buckets totalling 43 packets
  PASS  changing an HTTP preference persists, reloads and restores cleanly
  PASS  disabling and re-enabling the HTTP protocol changes dissection
  PASS  bundled sample captures load with the expected packet counts
  PASS  TFTP export objects reconstruct the transferred file

18/18 tests passed.
```

The test checks assertion-level behaviour: exact packet numbers, column values, peer addresses/ports, payload byte counts, HTTP/TCP follow payload contents, object sizes (3,608 B and 18,070 B), downloaded HTML/XML/TFTP content, preference round-trip, protocol toggle fallback to TCP, and packet counts for all five samples.

## 2. Build and type checks

| Check | Result |
| --- | --- |
| `npm run build` (`vue-tsc --noEmit && vite build`) | Passed (see final check in repository history; outputs listed below) |
| Production output | `dist/index.html` (0.85 kB), worker JS (166.73 kB), CSS (61.20 kB), main JS (251.98 kB), plus copied `icons/`, `logo/`, `licenses/`, `samples/`, `engine/` |
| Total `dist/` size | ~23 MB (dominated by 21.5 MB `wiregasm.wasm.gz` + 0.5 MB `wiregasm.data.gz`) |
| Worker bundle audit | No bare `ws`/`fs` imports after Node stub aliasing |
| Asset validation (`npm run assets`) | 114 files, 22,309,498 bytes, 0 failures; all signatures valid, SVGs parse, samples have libpcap/pcapng magic |

## 3. Browser verification (real app in Chromium preview)

The Vite dev server (`npm run dev`, port 3000) was opened through the preview browser at the signed preview URL and driven with Playwright scripts. No console errors were recorded during the session.

### Startup and welcome
- Engine downloaded, inflated and initialised in the worker; status showed **“Wireshark 5.0.0 dissection engine ready · 3,154 protocols loaded”**.
- Welcome page rendered the original outlined WIRESHARK logo (`wslogo-outlined.svg`, 415×130 natural size), original icons, sample cards, privacy card and quick shortcuts.
- Reloaded the entire page: welcome returned, engine initialised again, and five recent captures persisted in IndexedDB (`http.cap`, `dhcp.pcap`, `tftp_rrq.pcap`, `dns_port.pcap`, `http2-16-ssl.pcapng`).
- Clicking a recent capture reopened `http.cap` with 43 packets.

### Captures and dissections
- `http.cap` — 43 packets, TCP/HTTP, HTTP/XML response packet 38; full protocol tree including 14 reassembled TCP segments.
- `dhcp.pcap` — 4 packets, DHCP Discover/Offer/Request/ACK via file picker.
- `dns_port.pcap` — 2 packets, DNS queries on UDP port 65333.
- `tftp_rrq.pcap` — 99 packets, TFTP read request and data blocks.
- `http2-16-ssl.pcapng` — 24 packets, TCP/TLSv1.2; packet 6 is a TLS Client Hello over IPv6/IPv4.
- Packet 38 byte tabs: Packet (478 B), Reassembled TCP (18,364 B), Decoded UTF-8 text (18,070 B); reassembled data begins `HTTP/1.1 200 OK`, decoded text begins `<?xml version="1.0"`.

### Filters, find and navigation
- Filter `http` → 4 rows (`4, 18, 27, 38`), status “Displayed: 4 (9.3%)”.
- Filter `http.request` from Find → 2 rows, selected packet 4.
- Invalid `tcp.port ==` → “Unexpected end of filter expression.”; clearing restores 43.
- Autocomplete suggests `http2`/`http3`; Enter applies the filter (Tab accepts a suggestion).
- Find string `GET /pagead` → packet 18; hex `47 45 54` → packet 4 with wrap notice; regex `HTTP/\d\.\d 200 OK` → packet 27 with wrap; invalid regex `[` stays in dialog with readable error; Find Next repeats the hex search → packet 18.
- Go to Packet 999 → “This capture has 43 packets.”; Go to Packet 38 selects frame 38.
- Shortcuts: Ctrl+F opens Find, Escape closes, Ctrl+G opens Go to Packet with focus, Ctrl+/ focuses filter, Ctrl+E expands all 68 tree rows, Ctrl+Shift+E collapses to 6.

### Row and details tools
- Length column sort: ascending (first length 60), descending (first length 558, packet 62), third click restores capture order.
- Mark/unmark: row class `marked`, status “Marked packet 10” / “Unmarked packet 10”.
- Time reference on packet 10: `0.000000 *`, earlier frame `-0.000033`, later frames relative; unset restored `0.121564`.
- Ignore/unignore toggles `.ignored` class; packet stays visible (documented difference).
- UDP tree expanded to 14 rows; selecting “Source Port: 3445” highlights 4 bytes; clicking a byte selects the matching field (“Source: AbitComputer…”).
- Details context menu: Apply as Filter → Selected produced `udp.srcport == 3445`, 49/99 packets displayed; Protocol Preferences → UDP opened Preferences on the UDP module; Copy → Field Value showed the success toast.

### Dialogs and exports
- Follow HTTP Stream: peers 145.254.160.237:3372 (479 B request) and 65.208.228.223:80 (18.36 kB response); ASCII, Hex Dump (1,179 rows), C Array (1,571 rows) and Raw (3 chunks) views work.
- Conversations: TCP 2 conversations / 41 packets / 24.81 kB; IPv4 3 / 43 / 25.09 kB; IPv6/UDP tabs present.
- Endpoints: TCP 4 endpoints / 82 packets / 49.63 kB with Tx/Rx columns.
- Export Objects: HTTP 2 objects / 21.68 kB (ads HTML, `download.html` 18.1 kB); TFTP 1 object / 24.60 kB (`rfc1350.txt`); SMB empty state message.
- I/O Graph: initial 31-bucket chart with y ticks 0–10 and x ticks 0.00s–30s; adding a filter series drew a second line; Bytes mode drew bars; pointer tooltip appears.
- Export Packet Dissections downloads:
  - CSV (displayed, all 43 packets): `http-packets.csv`, 5,226 bytes, 44 lines, header `No.,Time,Source,Destination,Protocol,Length,Info`.
  - JSON (selected packet 38): `http-dissection.json`, 162,584 bytes; array length 1, `sort: [38]`, layers `frame, eth, ip, tcp, tcp_2, http, xml`; real fields (`http.response.line`, `http.content_type`, etc.).
  - Text (selected packet 38): `http-dissection.txt`, 45,039 bytes, 1,292 lines, starts “Frame 38: Packet, 478 bytes on wire…”.
  - Saved copies are kept under `docs/exports/` as evidence.
- Save As produced `http.cap` with SHA-256 identical to the bundled sample.
- Preferences: HTTP module lists 7 real preferences; toggling `desegment_headers` false marked 1 pending change, Apply closed the dialog, showed “1 preference applied. Reloading the capture…”, reloaded the capture with the filter preserved, and reopening Preferences showed `desegment_headers` false; toggling it back and applying restored `true` and reloaded again.
- Enabled Protocols: 3,154 of 3,154 protocols, search `http` → 11 matches; disabling HTTP and applying showed frame 4 falling back to TCP; re-enabling showed HTTP again.
- About, Keyboard Shortcuts and Capture File Properties dialogs open and show expected content.

### Appearance and layout
- Dark theme (`data-theme="dark"`, body rgb(18,21,26)) screenshot stored as `docs/screenshots/tftp-dark.png`; switching back to Light restores the light palette.
- Time Display Format UTC and delta verified as described above; switching back restores relative.
- Layouts 1, 3, 4 and 2 verified by pane presence and `.workspace.layout-N` class; layout 2 stacks vertically in the narrow preview viewport due to the ≤760 px media query.

### Screenshots
- `docs/screenshots/welcome.png` — 1280×800 welcome page after logo fix.
- `docs/screenshots/http-capture.png` — 1280×800 `http.cap` with packet 4 selected.
- `docs/screenshots/tftp-dark.png` — narrow dark-theme TFTP capture (before the responsive stacking tweak; layout 2 appears side-by-side at 500 px in that earlier capture).

## 4. Not tested / not verified

- **Browsers:** All browser checks ran in the provided Chromium preview. Firefox and Safari were not run; the code relies on standard APIs (module workers, WebAssembly, `DecompressionStream`, Cache API, IndexedDB, Clipboard API) supported by current versions, but cross-browser behaviour is unverified.
- **Drag-and-drop file opening:** handlers exist, but tests used the file picker; synthetic drag-drop was not exercised.
- **Clipboard read-back:** `navigator.clipboard.readText()` timed out in the preview browser (permission/focus restriction), so clipboard content was not independently verified; only the app's success toast was observed.
- **Memory and performance benchmarks:** no formal measurements of startup time, peak WASM memory, or large-capture (multi-hundred-MB) behaviour were made. Engine init in Node was ~0.4–0.6 s; browser engine load includes ~22 MB download/inflate.
- **DICOM/IMF export objects, SMB with actual objects, Prepare as Filter, Zoom, Local Time, System theme, Colourise toggle, column/row keyboard navigation in list, bytes context menu, frame-jump/URL links, pane dragging, File menu Open Recent (welcome recents tested):** implemented but not individually exercised in the browser session.
- **Printing / native dialogs / live capture:** impossible or intentionally not implemented.

## 5. Reproduce

```sh
npm ci
npm test
npm run build
npm run preview   # or: npm run dev
```

Open the preview URL, click the HTTP sample card, then repeat the checks in section 3. Browser test artifacts and screenshots are in `docs/screenshots/` and `docs/exports/`.
