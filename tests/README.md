# Tests

The test scripts run the **actual browser Wasm engine** (`web/wasm/binwalk.wasm.gz`)
through the same vendored WASI shim the web app uses (`web/vendor/wasi-shim.js`),
and compare it against the **native** build of the same patched Rust source.

## Files

- `wasi-harness.mjs` — loads `binwalk.wasm.gz` (raw or gzip) and runs it in Node
  with an in-memory WASI filesystem; returns stdout, stderr, exit code and the
  resulting file tree.
- `differential.mjs` — the regression suite. It compares, for every upstream test
  input (`tests/inputs/*.bin` at upstream commit `26713972e3`):
  1. table scan output (`binwalk input.bin`),
  2. JSON log (`binwalk -l log.json -q input.bin`),
  3. extraction tree and messages (`binwalk -e -d out input.bin`),
  and then checks extra feature parity: `-L` (signature list), entropy
  (`-E -l entropy.json -p entropy.png`, including JSON blocks and PNG bytes),
  `-a` (search all signatures), include `-y` / exclude `-x`, carve `-c`,
  quiet `-q` and custom extraction directory `-d`.

## Run locally

```bash
# 1. Fetch the pinned upstream source + test inputs
scripts/fetch-test-inputs.sh upstream

# 2. Build both targets of the patched source (see docs/build-and-deploy.md)
export WASI_SDK_PATH=/path/to/wasi-sdk-35.0-x86_64-linux
scripts/build-wasm.sh                                   # writes web/wasm/binwalk.wasm.gz
(cd rust && cargo build --release --locked)             # writes rust/target/release/binwalk

# 3. Run the parity suite
BINWALK_UPSTREAM="$PWD/upstream" node tests/differential.mjs
```

Optional filter: `node tests/differential.mjs arcadyan` runs only matching inputs.

Environment variables:
- `BINWALK_NATIVE` (default `rust/target/release/binwalk`)
- `BINWALK_WASM` (default `web/wasm/binwalk.wasm.gz`)
- `BINWALK_UPSTREAM` (default `upstream`)

## Expected result

All upstream inputs pass scan, JSON and extraction comparisons, plus the extra
feature checks. Inputs whose extraction needs an external utility (for example
`squashfs.bin`, which needs `sasquatch`, or `yaffs2.bin`, which needs `unyaffs`)
are reported as `PARTIAL`: every file the Wasm build extracted must match the
native build byte-for-byte, and files that only exist in the native tree come
from external tools that cannot run in a browser.

The web UI was also tested in a real Chromium browser with Playwright; see
`docs/testing-results.md` for the list of browser checks and artifacts.
