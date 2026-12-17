# Asset license and attribution report

## 1. Summary

| Component | License | Copyright / attribution | Redistributed in this port? |
|---|---|---|---|
| binwalk 3.1.1 source (upstream commit `26713972e3f9f52dc37d4a421c4554b0bd9e82ef`) | MIT | © 2024 devttys0 | Yes — patched Rust source in `rust/`, compiled Wasm engine, `LICENSE` / `licenses/UPSTREAM_BINWALK_LICENSE` |
| `delink` crate (vendored at `rust/vendor/delink`) | MIT | © 2024 devttys0 | Yes — `licenses/DELINK_LICENSE` |
| Upstream test inputs (`web/samples/*.bin`, 10 files) | MIT (same repository license) | © 2024 devttys0 | Yes — unmodified |
| `demo-firmware.bin` (generated from upstream inputs) | MIT (derived) | Port-generated; inputs © 2024 devttys0 | Yes |
| `@bjorn3/browser_wasi_shim` 0.4.2 (bundled as `web/vendor/wasi-shim.js`) | MIT OR Apache-2.0 | © browser_wasi_shim contributors | Yes — `licenses/BROWSER_WASI_SHIM_LICENSE-MIT` and `-APACHE` |
| Rust crates from crates.io (`Cargo.lock`) | Mostly MIT/Apache-2.0; others listed below | respective crate authors | Yes — compiled into `binwalk.wasm`; full table in `licenses/CRATE-LICENSES.md` |
| Web UI, favicon, inline SVG icons, 5×7 bitmap font | MIT (same as project) | Created for this port | Yes |
| Screenshots in `docs/screenshots/` | MIT | Captured from this port's UI | Yes |
| Rust toolchain, WASI SDK 35, esbuild 0.28.2, Node.js | Build-time tools only | respective projects | No (not shipped) |
| External extractor utilities (7zz, sasquatch, unyaffs, …) | own licenses | respective projects | No (never bundled by upstream or this port) |

## 2. Upstream license check

`binwalk-src/LICENSE` (copied to `LICENSE` and `licenses/UPSTREAM_BINWALK_LICENSE`):

```
MIT License

Copyright (c) 2024 devttys0

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, ...
```

The MIT license covers the source code and the test inputs in the same repository (no separate
asset license file exists upstream). The port keeps the original copyright notice in `LICENSE`
and in the compiled engine's source archive. MIT requires that the copyright notice and
permission notice accompany copies; both are included.

## 3. Vendored / bundled third-party code

### 3.1 delink

`rust/vendor/delink` is a copy of the `delink` crate used by upstream binwalk
(`delink = { git = ... }` removed in favor of a local path). Its `LICENSE` is MIT,
© 2024 devttys0. One modification was made: `sha256 = { version = "1.5.0", default-features = false }`
in `vendor/delink/Cargo.toml` to avoid pulling a Tokio runtime into the Wasm build. The MIT
license permits modification and redistribution; the notice is shipped as
`licenses/DELINK_LICENSE`.

### 3.2 browser_wasi_shim

`web/vendor/wasi-shim.js` is an esbuild bundle of `@bjorn3/browser_wasi_shim@0.4.2` (plus its
bundled dependencies, if any, included in the same bundle). The package is dual-licensed
MIT OR Apache-2.0; both texts are shipped in `licenses/`. The bundle is minified but otherwise
unmodified and contains no added code.

### 3.3 Rust crates (linked into the Wasm engine)

`licenses/CRATE-LICENSES.md` lists all 138 resolved crates and marks the 87 linked in the
`wasm32-wasip1` build. Notable non-MIT/Apache licenses among the 87 linked crates:

| Crate | License | Compliance note |
|---|---|---|
| `colored` | MPL-2.0 | Used unmodified as a dependency; MPL-2.0 is file-level copyleft and does not affect the MIT-licensed binwalk source. No source modifications were made to `colored`. |
| `subtle` | BSD-3-Clause | Permissive; notice retained in crate metadata/package. |
| `xxhash-rust` | BSL-1.0 | Permissive. |
| `adler32` | Zlib | Permissive. |
| `libbz2-rs-sys` | bzip2-1.0.6 | Permissive; requires notice retention (crate source/lock pins it). |
| `miniz_oxide` | MIT OR Zlib OR Apache-2.0 | Used under MIT/Apache-2.0 option. |
| `unicode-ident` | (MIT OR Apache-2.0) AND Unicode-3.0 | Permissive with Unicode notice. |
| `adler2` | 0BSD OR MIT OR Apache-2.0 | Permissive. |
| `ahash`/`getrandom`/etc. | MIT OR Apache-2.0 | Permissive. |

No GPL, AGPL or SSPL code is present in the dependency graph or the shipped Wasm module.
Crate license IDs are listed in `licenses/CRATE-LICENSES.md`; full per-crate copyright and
license texts are **not** bundled in this repository. Crates are not vendored; exact versions
are pinned in `rust/Cargo.lock` and can be obtained from crates.io. For a formal redistribution
bundle, generate full notices with `cargo vendor --locked` or `cargo about` (or copy each
crate's license files) together with `binwalk.wasm` to satisfy the MIT/Apache/BSD/Zlib/BSL
notice requirements.

### 3.4 Toolchain components linked into the Wasm module

The Rust standard library, `wasi-libc` and compiler-builtins are linked into
`binwalk.wasm`. They are licensed MIT/Apache-2.0 WITH LLVM-exception (Rust and wasi-libc), which
permits binary redistribution; attribution is provided here and in the source archive.

## 4. Assets that cannot be redistributed

None were found in scope. The only upstream "assets" are test inputs under the repository's MIT
license. The 19 external utilities referenced by extractor definitions are not part of the
repository, are not redistributed, and are not downloaded at runtime.

## 5. Attribution in the app

- The footer and About panel link to upstream `https://github.com/ReFirmLabs/binwalk` and the
  AiWebPorts repository, and state the MIT license.
- `README.md`, `LICENSE` and `licenses/` are included in the branch and in the downloadable source
  archive.
