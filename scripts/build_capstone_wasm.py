#!/usr/bin/env python3
"""Build libcapstone.so (WebAssembly side module) for Capstone 5.0 with Emscripten.

Only the architectures that angr/archinfo actually drive are compiled:
X86, ARM, AArch64, MIPS, PowerPC, SYSZ (s390x) and RISCV.  The C sources and
the public API are unmodified Capstone 5.0; the module is linked as an
Emscripten side module (SIDE_MODULE=2) exporting the 20 public cs_* symbols
that the Capstone Python binding calls through ctypes.

Output: build/wasm/libcapstone.so
"""

import concurrent.futures
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
CACHE = BUILD / "cache"
WORK = BUILD / "work"
WASM_OUT = BUILD / "wasm"

CAPSTONE_TAG = "5.0"
CAPSTONE_TARBALL_URL = f"https://github.com/capstone-engine/capstone/archive/refs/tags/{CAPSTONE_TAG}.tar.gz"
CAPSTONE_TARBALL_SHA256 = "df24344407baa7415eeb006f742afc9b92cd33abf2c4c120a6e97cfb376882dc"

# arch source directory -> preprocessor define used by Capstone's CMake build
ARCHS = {
    "X86": "CAPSTONE_HAS_X86",
    "ARM": "CAPSTONE_HAS_ARM",
    "AArch64": "CAPSTONE_HAS_ARM64",
    "Mips": "CAPSTONE_HAS_MIPS",
    "PowerPC": "CAPSTONE_HAS_POWERPC",
    "SystemZ": "CAPSTONE_HAS_SYSZ",
    "RISCV": "CAPSTONE_HAS_RISCV",
}

EXPORTS = [
    "cs_close", "cs_disasm", "cs_disasm_iter", "cs_errno", "cs_free",
    "cs_group_name", "cs_insn_group", "cs_insn_name", "cs_malloc",
    "cs_op_count", "cs_op_index", "cs_open", "cs_option", "cs_reg_name",
    "cs_reg_read", "cs_reg_write", "cs_regs_access", "cs_strerror",
    "cs_support", "cs_version",
]


def log(*args):
    print(*args, flush=True)


def find_emcc():
    candidates = [os.environ.get("EMCC"), shutil.which("emcc"), "/tmp/tools/emsdk/upstream/emscripten/emcc"]
    for cand in candidates:
        if cand and Path(cand).exists():
            return str(cand)
    sys.exit("emcc not found. Install Emscripten (5.0.x) and source emsdk_env.sh, or set EMCC.")


def download(url, dest: Path, sha256=None):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not dest.exists():
        log(f"downloading {url}")
        with urllib.request.urlopen(url, timeout=180) as r, open(dest, "wb") as f:
            shutil.copyfileobj(r, f)
    digest = hashlib.sha256(dest.read_bytes()).hexdigest()
    if sha256 and digest != sha256:
        sys.exit(f"sha256 mismatch for {dest.name}: got {digest}, expected {sha256}")
    return dest


def main():
    emcc = find_emcc()
    log("using emcc:", emcc)
    tarball = download(CAPSTONE_TARBALL_URL, CACHE / f"capstone-{CAPSTONE_TAG}.tar.gz", CAPSTONE_TARBALL_SHA256)
    WORK.mkdir(parents=True, exist_ok=True)
    src = WORK / f"capstone-{CAPSTONE_TAG}"
    if src.exists():
        shutil.rmtree(src)
    with tarfile.open(tarball) as tf:
        tf.extractall(WORK)

    cmake_text = (src / "CMakeLists.txt").read_text()
    sources = set()
    for m in re.finditer(r"[A-Za-z0-9_./-]+\.(?:c|cpp)", cmake_text):
        tok = m.group(0)
        if tok.startswith(("tests/", "suite/", "test_", "cstool", "cstest")):
            continue
        if tok.startswith("arch/"):
            parts = tok.split("/")
            if parts[1] not in ARCHS:
                continue
        if (src / tok).exists():
            sources.add(tok)

    objdir = BUILD / "obj_capstone"
    if objdir.exists():
        shutil.rmtree(objdir)
    objdir.mkdir(parents=True)

    defs = ["-D" + define for define in ARCHS.values()]
    cflags = [
        "-O2", "-fPIC", "-std=gnu99", "-Iinclude",
        "-DCAPSTONE_USE_SYS_DYN_MEM", "-DCAPSTONE_SHARED",
        "-fwasm-exceptions", *defs,
        "-Wno-unknown-attributes", "-Wno-unused-command-line-argument",
        "-Wno-format", "-Wno-deprecated-non-prototype", "-Wno-unused-but-set-variable",
        "-Wno-parentheses", "-Wno-pointer-sign",
    ]

    def compile_one(rel):
        out = objdir / (rel.replace("/", "_") + ".o")
        r = subprocess.run([emcc, "-c", *cflags, rel, "-o", str(out)], cwd=src, capture_output=True, text=True)
        return rel, r.returncode, r.stderr

    log(f"compiling {len(sources)} Capstone C sources")
    failures = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as pool:
        for rel, rc, err in pool.map(compile_one, sorted(sources)):
            if rc != 0 or not (objdir / (rel.replace("/", "_") + ".o")).exists():
                failures.append((rel, err[-1500:]))
    if failures:
        for rel, err in failures[:5]:
            log(f"FAILED {rel}\n{err}")
        sys.exit(f"{len(failures)} compile failures")

    WASM_OUT.mkdir(parents=True, exist_ok=True)
    exports_file = WASM_OUT / "capstone_exports.txt"
    exports_file.write_text("\n".join("_" + s for s in EXPORTS) + "\n")

    out_so = WASM_OUT / "libcapstone.so"
    objs = sorted(str(p) for p in objdir.glob("*.o"))
    cmd = [
        emcc, "-O2", "-fPIC", "-fwasm-exceptions",
        "-sSIDE_MODULE=2", f"-sEXPORTED_FUNCTIONS=@{exports_file}",
        "-sSUPPORT_LONGJMP=wasm", "-sWASM_BIGINT=1", "-Wl,--no-entry",
        "-o", str(out_so), *objs,
    ]
    log("linking", out_so.name)
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        log(r.stdout[-3000:])
        log(r.stderr[-3000:])
        sys.exit("link failed")
    log(f"built {out_so} ({out_so.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
