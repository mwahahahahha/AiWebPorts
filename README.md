# Wireshark Web

**Wireshark for the browser.** This port runs the real **Wireshark 5.0.0** protocol dissection engine — compiled from C to WebAssembly by [Wiregasm](https://github.com/good-tools/wiregasm) — inside a browser Web Worker, with a browser-native Wireshark desktop layout (packet list, protocol details, byte panes), original Wireshark artwork and local-only capture handling.

- Source branch: `Wireshark` in [`mwahahahahha/AiWebPorts`](https://github.com/mwahahahahha/AiWebPorts/tree/Wireshark)
- Static build output: `web/` on that branch (rebuilt by GitHub Actions)
- Entry in the AiWebPorts Windows 11 shell: **GitHub Apps → Wireshark** (`webapps/wireshark/index.html`)
- License: **GPL-2.0-or-later** (see [LICENSE](LICENSE) and [NOTICE](NOTICE))

![Wireshark Web welcome page](docs/screenshots/welcome.png)

![Wireshark Web dissecting http.cap](docs/screenshots/http-capture.png)

## What works

- **Real Wireshark engine**: display filters (with validation, autocomplete and history), full protocol trees, 3,154 registered protocols, 3+ data sources per packet (packet bytes, reassembled TCP, decoded text).
- **Original file formats**: opens PCAP, PCAPNG, CAP and every other capture format that Wireshark's wiretap library reads. Engine and samples are identical to what desktop Wireshark 5.0 uses.
- **Wireshark desktop layout**: File/Edit/View/Go/Capture/Analyze/Statistics/Help menus, toolbar, filter bar, resizable packet list / packet details / packet bytes panes, layouts 1–4, light/dark/system themes, 4 time display formats, colourising rules from Wireshark, column sorting, packet ignore/mark/time reference.
- **Tools**: Follow HTTP/TCP/UDP streams (ASCII, Hex Dump, C Array, Raw), Conversations and Endpoints (Ethernet, IPv4, IPv6, TCP, UDP), I/O Graph (packets/bytes/bits, filters, zoom), Export Objects (HTTP, TFTP, SMB, DICOM, IMF), Export Packet Dissections (plain text, JSON, CSV), Save As, Capture File Properties, Find Packet (string, hex, regex, display filter), Go to Packet, Enabled Protocols, Protocol Preferences, Find Next/Previous, context menus (Copy, Apply as Filter, Prepare as Filter, Protocol Preferences, Follow).
- **Welcome page**: drag-and-drop or file picker, five bundled real captures, recent captures saved in IndexedDB, engine status.
- **Local by design**: captures never leave the browser; engine binaries are fetched once and cached with the Cache API. No CDN, no server-side processing.

See [docs/feature-compatibility.md](docs/feature-compatibility.md) for the itemised status (including what is *not* available) and [docs/known-limitations.md](docs/known-limitations.md) for the honest gaps.

## Quick start

Requirements: **Node.js 22 or newer** (Node 24 tested) and npm. A modern browser with WebAssembly, `DecompressionStream` and Web Workers (current Chrome, Edge, Firefox, Safari).

```sh
npm ci                 # install pinned dependencies
npm run dev            # Vite dev server on http://localhost:3000
npm run build          # type-check + production build into dist/
npm run preview        # serve dist/ on http://localhost:4173
npm test               # engine regression tests (18 checks)
npm run assets         # validate assets and regenerate docs/asset-manifest.json
```

`predev` and `prebuild` automatically:

1. derive the font-independent `public/logo/wslogo-outlined.svg` from the upstream `wslogo.svg` (`scripts/derive-logo.mjs`), and
2. copy the pinned `@goodtools/wiregasm` engine files into `public/engine/` (`scripts/sync-engine.mjs`).

`public/engine/` is generated and gitignored; the GitHub Actions workflow regenerates it and publishes the build into `web/`.

## Architecture

```
┌──────────────────────────── Browser tab ─────────────────────────────┐
│  Vue 3 + TypeScript UI (src/)                                        │
│  App shell · menus · dialogs · packet list / details / bytes panes  │
│        │ serialized request queue                                    │
│        ▼                                                             │
│  Web Worker (src/engine/wiregasm.worker.ts)                          │
│  @goodtools/wiregasm 2.1.0 · Wireshark 5.0.0 compiled to WASM       │
│  (wasm 21.5 MB gz + Wireshark data 0.5 MB gz, inflated once, cached) │
│        │ embind vectors copied to plain JS and freed                 │
│        ▼                                                             │
│  Main thread receives plain objects: rows, protocol trees, base64    │
│  data sources, stream payloads, taps, preferences                   │
└──────────────────────────────────────────────────────────────────────┘
```

- **Engine isolation**: the ~76 MB uncompressed WebAssembly module runs in a module worker; the UI stays responsive while packets are dissected.
- **Asset strategy**: all 98 SVG icons, logos, and five sample captures are original upstream files reused verbatim. The only transformation is enabling the outlined-path layer of the original Wireshark logo so it renders without desktop fonts.
- **Static hosting ready**: Vite `base: './'`, hash-free relative URLs, no server code; works at a domain root or under a sub-path (GitHub Pages, Cloudflare Pages, Netlify, Vercel, or the AiWebPorts service-worker proxy).

## Repository layout (branch `Wireshark`)

```
index.html                  Vite entry (source)
src/                        Vue 3 + TypeScript application and worker
public/                     Original assets (icons, logo, samples, licences)
scripts/                    build/asset scripts (engine sync, logo derivation, manifest)
tests/                      engine regression tests (Node)
docs/                       reports, screenshots, exported test artifacts, asset manifest
.github/workflows/          build + commit web/ on push to Wireshark
web/                        generated production build (committed by Actions)
```

## Documentation

| Document | Contents |
| --- | --- |
| [Technical report](docs/technical-report.md) | Upstream source investigation, languages, engine, build system and platform APIs |
| [Porting strategy](docs/porting-strategy.md) | Tools evaluated, approaches compared, chosen hybrid architecture |
| [Feature compatibility](docs/feature-compatibility.md) | Every major feature, implementation status and verification notes |
| [Testing results](docs/testing.md) | Automated + browser test evidence and unverified areas |
| [Known limitations](docs/known-limitations.md) | Honest list of missing or reduced desktop features |
| [Asset inventory](docs/asset-inventory.md) | Every reused asset, source path, hash and validation |
| [Full asset table](docs/asset-inventory-table.md) | Generated per-file inventory (114 entries) |
| [Asset licences & attribution](docs/asset-licenses.md) | Licence findings for Wireshark, Wiregasm, icons, samples, dependencies |
| [Build & deploy](docs/build-and-deploy.md) | Build workflow, branch layout, static hosting and AiWebPorts integration |
| [Asset manifest (JSON)](docs/asset-manifest.json) | Machine-readable inventory with SHA-256 hashes |

## Credits and licence

Wireshark Web is a derivative work of [Wireshark](https://www.wireshark.org/) and [Wiregasm](https://github.com/good-tools/wiregasm), and is distributed under the **GNU General Public License version 2 or (at your option) any later version**. Wireshark is a registered trademark of the Wireshark Foundation; this independent browser port is not affiliated with or endorsed by the Wireshark Foundation. See [NOTICE](NOTICE) and [docs/asset-licenses.md](docs/asset-licenses.md).
