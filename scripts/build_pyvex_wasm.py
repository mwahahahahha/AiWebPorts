#!/usr/bin/env python3
"""Build libpyvex.so (WebAssembly side module) for pyvex 9.2.99 with Emscripten.

The original pyvex source is downloaded unchanged, then two small portability
patches are applied so VEX understands wasm32 as a 32-bit little-endian host:

  * vex/pub/libvex_basictypes.h: define VEX_HOST_WORDSIZE 4 / VEX_REGPARM for __wasm32__
  * pyvex_c/pyvex.c: use VexArchX86 as the host architecture for __wasm32__

VEX uses setjmp/longjmp, so everything is compiled with -fwasm-exceptions and
-sSUPPORT_LONGJMP=wasm (Wasm exception handling).  The result is loaded at
runtime by pyvex.native through cffi.dlopen() inside Pyodide.

Output: build/wasm/libpyvex.so
"""

import concurrent.futures
import hashlib
import json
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
PYVEX_VERSION = "9.2.99"
PYVEX_SDIST_SHA256 = "cb7d084772fe6e0400da02649a29e4224cf5fd41f6eedb879f41249349ad8219"

PATCH_BASICTYPES_OLD = """/* The following 4 work OK for Linux. */
#if defined(__x86_64__) || defined(_WIN64)
#   define VEX_HOST_WORDSIZE 8
#   define VEX_REGPARM(_n) /* */
"""
PATCH_BASICTYPES_NEW = """/* The following 4 work OK for Linux. */
#if defined(__wasm32__)
#   define VEX_HOST_WORDSIZE 4
#   define VEX_REGPARM(_n) /* */

#elif defined(__x86_64__) || defined(_WIN64)
#   define VEX_HOST_WORDSIZE 8
#   define VEX_REGPARM(_n) /* */
"""

PATCH_PYVEX_OLD = """\tvta.arch_guest          = VexArch_INVALID; // to be assigned later
#if __amd64__ || _WIN64
\tvta.arch_host = VexArchAMD64;
"""
PATCH_PYVEX_NEW = """\tvta.arch_guest          = VexArch_INVALID; // to be assigned later
#if defined(__wasm32__)
\tvta.arch_host = VexArchX86;
#elif __amd64__ || _WIN64
\tvta.arch_host = VexArchAMD64;
"""


def log(*args):
    print(*args, flush=True)


def find_emcc():
    candidates = [os.environ.get("EMCC"), shutil.which("emcc")]
    # Convenience for the development sandbox where the SDK lives in /tmp/tools.
    candidates.append("/tmp/tools/emsdk/upstream/emscripten/emcc")
    for cand in candidates:
        if cand and Path(cand).exists():
            return str(cand)
    sys.exit("emcc not found. Install Emscripten (5.0.x) and source emsdk_env.sh, or set EMCC.")


def download(url, dest: Path, sha256=None):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not dest.exists():
        log(f"downloading {url}")
        with urllib.request.urlopen(url, timeout=120) as r, open(dest, "wb") as f:
            shutil.copyfileobj(r, f)
    digest = hashlib.sha256(dest.read_bytes()).hexdigest()
    if sha256 and digest != sha256:
        sys.exit(f"sha256 mismatch for {dest.name}: got {digest}, expected {sha256}")
    return dest


def resolve_pypi(name, version, suffix):
    with urllib.request.urlopen(f"https://pypi.org/pypi/{name}/{version}/json", timeout=60) as r:
        meta = json.load(r)
    for entry in meta["urls"]:
        if entry["filename"].endswith(suffix):
            return entry["url"], entry["digests"]["sha256"], entry["filename"]
    sys.exit(f"no {suffix} file found for {name} {version}")


def main():
    emcc = find_emcc()
    log("using emcc:", emcc)

    url, sha, fname = resolve_pypi("pyvex", PYVEX_VERSION, ".tar.gz")
    if PYVEX_SDIST_SHA256 and sha != PYVEX_SDIST_SHA256:
        log(f"warning: PyPI sha256 {sha} differs from pinned {PYVEX_SDIST_SHA256}")
    sdist = download(url, CACHE / fname, PYVEX_SDIST_SHA256)

    src = WORK / f"pyvex-{PYVEX_VERSION}"
    if src.exists():
        shutil.rmtree(src)
    WORK.mkdir(parents=True, exist_ok=True)
    with tarfile.open(sdist) as tf:
        tf.extractall(WORK)

    # ---- portability patches -------------------------------------------------
    bt = src / "vex/pub/libvex_basictypes.h"
    text = bt.read_text()
    if PATCH_BASICTYPES_OLD not in text:
        sys.exit("cannot find expected text in libvex_basictypes.h; source changed?")
    bt.write_text(text.replace(PATCH_BASICTYPES_OLD, PATCH_BASICTYPES_NEW, 1))

    pc = src / "pyvex_c/pyvex.c"
    text = pc.read_text()
    if PATCH_PYVEX_OLD not in text:
        sys.exit("cannot find expected text in pyvex.c; source changed?")
    pc.write_text(text.replace(PATCH_PYVEX_OLD, PATCH_PYVEX_NEW, 1))

    # ---- guest offsets header (generated on the host with gcc) --------------
    log("generating vex/pub/libvex_guest_offsets.h with host gcc")
    subprocess.run(
        ["make", "-f", "Makefile-gcc", "MULTIARCH=1", "DEBUG=1", "CC_NATIVE=gcc", "pub/libvex_guest_offsets.h"],
        cwd=src / "vex",
        check=True,
        stdout=subprocess.DEVNULL,
    )

    # ---- source list (same objects as pyvex setup.py) -------------------------
    common_mk = (src / "vex/common.mk").read_text()

    def getlist(name):
        m = re.search(name + r"\s*=\s*((?:.*\\\n)*.*)", common_mk)
        if not m:
            sys.exit(f"cannot parse {name} from vex/common.mk")
        return re.findall(r"([\w/]+)\.o", m.group(1))

    sources = ["vex/" + x + ".c" for x in getlist("NORMAL_OBJS")]
    sources.append("vex/priv/multiarch_main_main.c")
    sources += ["pyvex_c/" + x + ".c" for x in ("pyvex", "logging", "analysis", "postprocess")]

    objdir = BUILD / "obj_pyvex"
    if objdir.exists():
        shutil.rmtree(objdir)
    objdir.mkdir(parents=True)

    cflags = [
        "-O2", "-fPIC", "-std=gnu99", "-DPYVEX",
        "-Ivex/pub", "-Ivex/priv", "-Ipyvex_c",
        "-fwasm-exceptions", "-sSUPPORT_LONGJMP=wasm",
        "-Wno-unknown-attributes", "-Wno-unused-command-line-argument",
    ]

    def compile_one(rel):
        out = objdir / (rel.replace("/", "_") + ".o")
        r = subprocess.run([emcc, "-c", *cflags, rel, "-o", str(out)], cwd=src, capture_output=True, text=True)
        return rel, r.returncode, r.stderr

    log(f"compiling {len(sources)} VEX/pyvex C sources")
    jobs = os.cpu_count() or 4
    failures = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=jobs) as pool:
        for rel, rc, err in pool.map(compile_one, sources):
            if rc != 0 or not (objdir / (rel.replace("/", "_") + ".o")).exists():
                failures.append((rel, err[-1500:]))
    if failures:
        for rel, err in failures[:5]:
            log(f"FAILED {rel}\n{err}")
        sys.exit(f"{len(failures)} compile failures")

    # ---- export list ---------------------------------------------------------
    exports_src = (ROOT / "scripts" / "pyvex_exports.txt").read_text().split()
    exports = []
    for sym in exports_src:
        exports.append(sym if sym.startswith("_") else "_" + sym)
    WASM_OUT.mkdir(parents=True, exist_ok=True)
    exports_file = WASM_OUT / "pyvex_exports.txt"
    exports_file.write_text("\n".join(exports) + "\n")

    # ---- link side module ----------------------------------------------------
    out_so = WASM_OUT / "libpyvex.so"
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
