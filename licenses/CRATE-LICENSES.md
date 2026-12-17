# Dependency license report — Rust crates

This report lists the license of every Rust crate in the resolved dependency graph of the
patched binwalk 3.1.1 source (`rust/Cargo.lock`, generated with `cargo metadata --format-version 1 --locked`).
The second column marks crates that are linked into the `wasm32-wasip1` browser build
(`cargo tree --target wasm32-wasip1 -e normal --locked`).

- Resolved crates across all targets (including Windows-only and build dependencies): **138**
- Crates linked in the `wasm32-wasip1` normal dependency graph: **87**

All licenses are permissive (MIT, Apache-2.0, BSD-2/3-Clause, ISC/0BSD, Zlib, BSL-1.0,
Unlicense, bzip2-1.0.6) or weak-copyleft at the file level (MPL-2.0 for `colored`, used
unmodified). No GPL/AGPL code is linked. Crates with dual/triple licenses are used under
the MIT or Apache-2.0 option. Full license texts for the vendored components are in this
`licenses/` directory; crate sources are available from crates.io at the pinned versions.

| Crate | Version | License | In Wasm build |
|---|---|---|---|
| adler2 | 2.0.1 | 0BSD OR MIT OR Apache-2.0 | yes |
| adler32 | 1.2.0 | Zlib | yes |
| aes | 0.8.4 | MIT OR Apache-2.0 | yes |
| aho-corasick | 1.1.5 | Unlicense OR MIT | yes |
| android_system_properties | 0.1.6 | MIT OR Apache-2.0 | no |
| anstream | 1.0.0 | MIT OR Apache-2.0 | yes |
| anstyle | 1.0.14 | MIT OR Apache-2.0 | yes |
| anstyle-parse | 1.0.0 | MIT OR Apache-2.0 | yes |
| anstyle-query | 1.1.5 | MIT OR Apache-2.0 | yes |
| anstyle-wincon | 3.0.11 | MIT OR Apache-2.0 | no |
| async-trait | 0.1.92 | MIT OR Apache-2.0 | yes |
| autocfg | 1.5.1 | Apache-2.0 OR MIT | no |
| base64 | 0.22.1 | MIT OR Apache-2.0 | yes |
| binwalk | 3.1.1 | MIT | yes |
| bitflags | 1.3.2 | MIT/Apache-2.0 | no |
| block-buffer | 0.10.4 | MIT OR Apache-2.0 | yes |
| block-padding | 0.3.3 | MIT OR Apache-2.0 | yes |
| bumpalo | 3.20.3 | MIT OR Apache-2.0 | no |
| bytes | 1.12.1 | MIT | yes |
| bzip2 | 0.6.1 | MIT OR Apache-2.0 | yes |
| cbc | 0.1.2 | MIT OR Apache-2.0 | yes |
| cc | 1.4.2 | MIT OR Apache-2.0 | no |
| cfg-if | 1.0.4 | MIT OR Apache-2.0 | yes |
| chacha20 | 0.10.1 | MIT OR Apache-2.0 | yes |
| chrono | 0.4.45 | MIT OR Apache-2.0 | yes |
| cipher | 0.4.4 | MIT OR Apache-2.0 | yes |
| clap | 4.6.6 | MIT OR Apache-2.0 | yes |
| clap_builder | 4.6.6 | MIT OR Apache-2.0 | yes |
| clap_derive | 4.6.4 | MIT OR Apache-2.0 | yes |
| clap_lex | 1.1.0 | MIT OR Apache-2.0 | yes |
| colorchoice | 1.0.5 | MIT OR Apache-2.0 | yes |
| colored | 3.1.1 | MPL-2.0 | yes |
| core-foundation-sys | 0.8.7 | MIT OR Apache-2.0 | no |
| cpufeatures | 0.2.17 | MIT OR Apache-2.0 | no |
| cpufeatures | 0.3.0 | MIT OR Apache-2.0 | no |
| crc32-v2 | 0.0.5 | MIT | yes |
| crc32c | 0.6.8 | Apache-2.0/MIT | yes |
| crc32fast | 1.5.0 | MIT OR Apache-2.0 | yes |
| crypto-common | 0.1.7 | MIT OR Apache-2.0 | yes |
| defmt | 1.1.1 | MIT OR Apache-2.0 | no |
| defmt-macros | 1.1.1 | MIT OR Apache-2.0 | no |
| defmt-parser | 1.0.0 | MIT OR Apache-2.0 | no |
| delink | 0.1.0 | MIT (vendored; see licenses/DELINK_LICENSE) | yes |
| digest | 0.10.7 | MIT OR Apache-2.0 | yes |
| entropy | 0.4.3 | MIT | yes |
| env_filter | 2.0.0 | MIT OR Apache-2.0 | yes |
| env_logger | 0.11.11 | MIT OR Apache-2.0 | yes |
| find-msvc-tools | 0.1.10 | MIT OR Apache-2.0 | no |
| flate2 | 1.1.9 | MIT OR Apache-2.0 | yes |
| futures-core | 0.3.34 | MIT OR Apache-2.0 | no |
| futures-task | 0.3.34 | MIT OR Apache-2.0 | no |
| futures-util | 0.3.34 | MIT OR Apache-2.0 | no |
| generic-array | 0.14.7 | MIT | yes |
| getrandom | 0.4.3 | MIT OR Apache-2.0 | yes |
| heck | 0.5.0 | MIT OR Apache-2.0 | yes |
| hermit-abi | 0.5.2 | MIT OR Apache-2.0 | no |
| hex | 0.4.3 | MIT OR Apache-2.0 | yes |
| hmac | 0.12.1 | MIT OR Apache-2.0 | yes |
| iana-time-zone | 0.1.65 | MIT OR Apache-2.0 | no |
| iana-time-zone-haiku | 0.1.2 | MIT OR Apache-2.0 | no |
| inout | 0.1.4 | MIT OR Apache-2.0 | yes |
| is_terminal_polyfill | 1.70.2 | MIT OR Apache-2.0 | yes |
| itoa | 1.0.18 | MIT OR Apache-2.0 | yes |
| jiff | 0.2.35 | Unlicense OR MIT | yes |
| jiff-core | 0.1.0 | Unlicense OR MIT | yes |
| jiff-static | 0.2.35 | Unlicense OR MIT | no |
| jobserver | 0.1.35 | MIT OR Apache-2.0 | no |
| js-sys | 0.3.104 | MIT OR Apache-2.0 | no |
| libbz2-rs-sys | 0.2.5 | bzip2-1.0.6 | yes |
| libc | 0.2.189 | MIT OR Apache-2.0 | yes |
| liblzma | 0.4.8 | MIT OR Apache-2.0 | yes |
| liblzma-sys | 0.4.8 | MIT OR Apache-2.0 | yes |
| log | 0.4.33 | MIT OR Apache-2.0 | yes |
| md5 | 0.7.0 | Apache-2.0/MIT | yes |
| md5 | 0.8.1 | Apache-2.0 OR MIT | yes |
| memchr | 2.8.3 | Unlicense OR MIT | yes |
| miniz_oxide | 0.8.9 | MIT OR Zlib OR Apache-2.0 | yes |
| num-traits | 0.2.19 | MIT OR Apache-2.0 | yes |
| num_cpus | 1.17.0 | MIT OR Apache-2.0 | yes |
| once_cell | 1.21.4 | MIT OR Apache-2.0 | no |
| once_cell_polyfill | 1.70.2 | MIT OR Apache-2.0 | no |
| pin-project-lite | 0.2.17 | Apache-2.0 OR MIT | no |
| pkg-config | 0.3.33 | MIT OR Apache-2.0 | no |
| portable-atomic | 1.15.0 | Apache-2.0 OR MIT | no |
| portable-atomic-util | 0.2.7 | Apache-2.0 OR MIT | no |
| proc-macro2 | 1.0.107 | MIT OR Apache-2.0 | yes |
| quote | 1.0.47 | MIT OR Apache-2.0 | yes |
| r-efi | 6.0.0 | MIT OR Apache-2.0 OR LGPL-2.1-or-later | no |
| rand | 0.10.2 | MIT OR Apache-2.0 | yes |
| rand_core | 0.10.1 | MIT OR Apache-2.0 | yes |
| regex | 1.13.1 | MIT OR Apache-2.0 | yes |
| regex-automata | 0.4.18 | MIT OR Apache-2.0 | yes |
| regex-syntax | 0.8.11 | MIT OR Apache-2.0 | yes |
| rustc_version | 0.4.1 | MIT OR Apache-2.0 | no |
| rustversion | 1.0.23 | MIT OR Apache-2.0 | no |
| same-file | 1.0.6 | Unlicense/MIT | yes |
| semver | 1.0.28 | MIT OR Apache-2.0 | no |
| serde | 1.0.229 | MIT OR Apache-2.0 | yes |
| serde_core | 1.0.229 | MIT OR Apache-2.0 | yes |
| serde_derive | 1.0.229 | MIT OR Apache-2.0 | yes |
| serde_json | 1.0.151 | MIT OR Apache-2.0 | yes |
| sha1 | 0.10.7 | MIT OR Apache-2.0 | yes |
| sha2 | 0.10.9 | MIT OR Apache-2.0 | yes |
| sha256 | 1.6.0 | MIT OR Apache-2.0 | yes |
| shlex | 2.0.1 | MIT OR Apache-2.0 | no |
| simd-adler32 | 0.3.10 | MIT | yes |
| slab | 0.4.12 | MIT | no |
| strsim | 0.11.1 | MIT | yes |
| subtle | 2.6.1 | BSD-3-Clause | yes |
| syn | 2.0.119 | MIT OR Apache-2.0 | no |
| syn | 3.0.3 | MIT OR Apache-2.0 | yes |
| termsize | 0.1.9 | MIT | yes |
| thiserror | 2.0.20 | MIT OR Apache-2.0 | yes |
| thiserror-impl | 2.0.20 | MIT OR Apache-2.0 | yes |
| threadpool | 1.8.1 | MIT/Apache-2.0 | yes |
| typenum | 1.20.1 | MIT OR Apache-2.0 | yes |
| unicode-ident | 1.0.24 | (MIT OR Apache-2.0) AND Unicode-3.0 | yes |
| utf8parse | 0.2.2 | Apache-2.0 OR MIT | yes |
| uuid | 1.24.0 | Apache-2.0 OR MIT | yes |
| version_check | 0.9.5 | MIT/Apache-2.0 | no |
| walkdir | 2.5.0 | Unlicense/MIT | yes |
| wasm-bindgen | 0.2.127 | MIT OR Apache-2.0 | no |
| wasm-bindgen-macro | 0.2.127 | MIT OR Apache-2.0 | no |
| wasm-bindgen-macro-support | 0.2.127 | MIT OR Apache-2.0 | no |
| wasm-bindgen-shared | 0.2.127 | MIT OR Apache-2.0 | no |
| winapi | 0.3.9 | MIT/Apache-2.0 | no |
| winapi-i686-pc-windows-gnu | 0.4.0 | MIT/Apache-2.0 | no |
| winapi-util | 0.1.11 | Unlicense OR MIT | no |
| winapi-x86_64-pc-windows-gnu | 0.4.0 | MIT/Apache-2.0 | no |
| windows-core | 0.62.2 | MIT OR Apache-2.0 | no |
| windows-implement | 0.60.2 | MIT OR Apache-2.0 | no |
| windows-interface | 0.59.3 | MIT OR Apache-2.0 | no |
| windows-link | 0.2.1 | MIT OR Apache-2.0 | no |
| windows-result | 0.4.1 | MIT OR Apache-2.0 | no |
| windows-strings | 0.5.1 | MIT OR Apache-2.0 | no |
| windows-sys | 0.61.2 | MIT OR Apache-2.0 | no |
| xxhash-rust | 0.8.18 | BSL-1.0 | yes |
| zmij | 1.0.23 | MIT | yes |
