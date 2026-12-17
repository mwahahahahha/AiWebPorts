#!/usr/bin/env python3
"""Assemble the Python package set that runs angr 9.2.99 inside Pyodide.

What this script does:

1. Downloads pinned pure-Python wheels from PyPI (sha256 recorded in
   scripts/packages.lock.json on first run, verified afterwards).
2. Repacks three platform wheels whose native libraries are replaced by the
   WebAssembly side modules built by build_pyvex_wasm.py / build_capstone_wasm.py:
     * angr 9.2.99      (native unicorn helper angr_native.so removed)
     * pyvex 9.2.99     (pyvex/lib/libpyvex.so -> wasm side module)
     * capstone 5.0.0.post1 (capstone/lib/libcapstone.so -> wasm side module,
                             ctypes loader patched to not use distutils/pkg_resources)
3. Repacks two sdist-only pure-Python packages (CppHeaderParser, mulpyplexer).
4. Builds a small pure-Python psutil shim (angr imports psutil at import time).
5. Writes web/wheels/*.whl plus web/wheels/packages.json, the ordered install
   list used by the web app (micropip.install(urls, deps=False)).

Packages that Pyodide already provides from its own distribution are NOT
vendored here: cffi 2.0.0, numpy 2.4.6, protobuf 7.x and micropip.  They are
loaded with pyodide.loadPackage() before installing these wheels.
"""

import base64
import hashlib
import io
import json
import shutil
import sys
import tarfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
CACHE = BUILD / "cache"
WASM_OUT = BUILD / "wasm"
SHIMS = ROOT / "scripts" / "shims"
OUT = ROOT / "web" / "wheels"
LOCKFILE = ROOT / "scripts" / "packages.lock.json"

WHEEL_TAG = "py3-none-any"
GENERATOR = "angr-web-port build_python_wheels.py"

# (pypi name, version, exact filename, sha256 or None, generator line)
PURE_WHEELS = [
    ("archinfo", "9.2.99", "archinfo-9.2.99-py3-none-any.whl"),
    ("cle", "9.2.99", "cle-9.2.99-py3-none-any.whl"),
    ("claripy", "9.2.99", "claripy-9.2.99-py3-none-any.whl"),
    ("ailment", "9.2.99", "ailment-9.2.99-py3-none-any.whl"),
    ("sortedcontainers", "2.4.0", "sortedcontainers-2.4.0-py2.py3-none-any.whl"),
    ("cachetools", "6.2.1", "cachetools-6.2.1-py3-none-any.whl"),
    ("pyelftools", "0.32", "pyelftools-0.32-py3-none-any.whl"),
    ("pefile", "2024.8.26", "pefile-2024.8.26-py3-none-any.whl"),
    ("pycparser", "2.22", "pycparser-2.22-py3-none-any.whl"),
    ("sympy", "1.13.3", "sympy-1.13.3-py3-none-any.whl"),
    ("mpmath", "1.3.0", "mpmath-1.3.0-py3-none-any.whl"),
    ("networkx", "3.4.2", "networkx-3.4.2-py3-none-any.whl"),
    ("decorator", "5.2.1", "decorator-5.2.1-py3-none-any.whl"),
    ("pyformlang", "1.0.13", "pyformlang-1.0.13-py3-none-any.whl"),
    ("pydot", "4.0.1", "pydot-4.0.1-py3-none-any.whl"),
    ("pyparsing", "3.2.5", "pyparsing-3.2.5-py3-none-any.whl"),
    ("rich", "13.9.4", "rich-13.9.4-py3-none-any.whl"),
    ("markdown-it-py", "3.0.0", "markdown_it_py-3.0.0-py3-none-any.whl"),
    ("mdurl", "0.1.2", "mdurl-0.1.2-py3-none-any.whl"),
    ("pygments", "2.19.2", "pygments-2.19.2-py3-none-any.whl"),
    ("GitPython", "3.1.45", "gitpython-3.1.45-py3-none-any.whl"),
    ("gitdb", "4.0.12", "gitdb-4.0.12-py3-none-any.whl"),
    ("smmap", "5.0.2", "smmap-5.0.2-py3-none-any.whl"),
    ("dpkt", "1.9.8", "dpkt-1.9.8-py3-none-any.whl"),
    ("itanium-demangler", "1.1", "itanium_demangler-1.1-py3-none-any.whl"),
    ("nampa", "0.1.1", "nampa-0.1.1-py2.py3-none-any.whl"),
    ("future", "1.0.0", "future-1.0.0-py3-none-any.whl"),
    ("rpyc", "6.0.1", "rpyc-6.0.1-py3-none-any.whl"),
    ("plumbum", "1.9.0", "plumbum-1.9.0-py3-none-any.whl"),
    ("unique-log-filter", "0.1.0", "unique_log_filter-0.1.0-py3-none-any.whl"),
]

# z3-solver ships a real Emscripten wheel for the Pyodide 314 ABI; install as-is.
Z3_WHEEL = ("z3-solver", "5.3.3.0", "z3_solver-5.3.3.0-py3-none-pyemscripten_2026_0_wasm32.whl")

# Platform wheels that get repacked as py3-none-any after native code is replaced.
ANGR_WHEEL = ("angr", "9.2.99", "angr-9.2.99-py3-none-manylinux2014_x86_64.whl")
PYVEX_WHEEL = ("pyvex", "9.2.99", "pyvex-9.2.99-py3-none-manylinux2014_x86_64.whl")
CAPSTONE_WHEEL = ("capstone", "5.0.0.post1", "capstone-5.0.0.post1-py3-none-manylinux1_x86_64.manylinux_2_5_x86_64.whl")

SDIST_WHEELS = [
    # (pypi name, version, sdist filename, package name, package version, file map inside sdist)
    (
        "CppHeaderParser", "2.7.4", "CppHeaderParser-2.7.4.tar.gz", "CppHeaderParser", "2.7.4",
        {"CppHeaderParser/__init__.py": "CppHeaderParser/__init__.py",
         "CppHeaderParser/CppHeaderParser.py": "CppHeaderParser/CppHeaderParser.py"},
    ),
    (
        "mulpyplexer", "0.09", "mulpyplexer-0.09.tar.gz", "mulpyplexer", "0.09",
        {"mulpyplexer.py": "mulpyplexer.py", "LICENSE": "mulpyplexer-0.09.dist-info/LICENSE"},
    ),
]

# Packages loaded from the Pyodide distribution before installing the wheels.
# bitstring 4.4.0 comes with Pyodide and pulls bitarray 3.8.1; angr 9.2.99 needs bitstring<5.
PYODIDE_PACKAGES = ["micropip", "cffi", "numpy", "protobuf", "bitstring"]

INSTALL_ORDER_HEAD = ["pycparser", "archinfo", "pyvex", "capstone", "z3-solver", "cle", "ailment", "claripy"]


def log(*args):
    print(*args, flush=True)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_lock():
    if LOCKFILE.exists():
        return json.loads(LOCKFILE.read_text())
    return {}


def save_lock(lock):
    LOCKFILE.write_text(json.dumps(dict(sorted(lock.items())), indent=2) + "\n")


def resolve_pypi(name, version, filename):
    url = f"https://pypi.org/pypi/{name}/{version}/json"
    with urllib.request.urlopen(url, timeout=60) as r:
        meta = json.load(r)
    for entry in meta["urls"]:
        if entry["filename"] == filename:
            return entry["url"], entry["digests"]["sha256"]
    sys.exit(f"file {filename} not found for {name} {version} on PyPI")


def fetch_pypi(name, version, filename, lock):
    dest = CACHE / filename
    url, known_sha = resolve_pypi(name, version, filename)
    pinned = lock.get(filename)
    if pinned and pinned != known_sha:
        sys.exit(f"lock mismatch for {filename}: lock {pinned} vs PyPI {known_sha}")
    if not dest.exists():
        log(f"downloading {filename}")
        with urllib.request.urlopen(url, timeout=300) as r, open(dest, "wb") as f:
            shutil.copyfileobj(r, f)
    digest = sha256_file(dest)
    if digest != known_sha:
        sys.exit(f"sha256 mismatch for {filename}: got {digest}, PyPI says {known_sha}")
    lock[filename] = digest
    return dest


def wheel_record(files):
    lines = []
    for name in sorted(files):
        data = files[name]
        if name.endswith("/"):
            lines.append(f"{name},,")
            continue
        digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()
        lines.append(f"{name},sha256={digest},{len(data)}")
    lines.append("RECORD,,")
    return "\n".join(lines) + "\n"


def write_wheel(dest: Path, dist_info: str, files: dict, name: str, version: str, requires=None, license_name=None):
    """files: {archive path: bytes}; dist_info like 'angr-9.2.99.dist-info'."""
    files = dict(files)
    metadata = [
        "Metadata-Version: 2.1",
        f"Name: {name}",
        f"Version: {version}",
        "Summary: WebAssembly/Pyodide repack for the angr browser port",
    ]
    if license_name:
        metadata.append(f"License: {license_name}")
    for req in requires or []:
        metadata.append(f"Requires-Dist: {req}")
    files[f"{dist_info}/METADATA"] = ("\n".join(metadata) + "\n").encode()
    files[f"{dist_info}/WHEEL"] = (
        "Wheel-Version: 1.0\n"
        f"Generator: {GENERATOR}\n"
        "Root-Is-Purelib: true\n"
        f"Tag: {WHEEL_TAG}\n"
    ).encode()
    files[f"{dist_info}/RECORD"] = wheel_record(files).encode()
    dest.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for arc in sorted(files):
            z.writestr(arc, files[arc])
    log(f"wrote {dest.name} ({dest.stat().st_size} bytes)")


def read_wheel(path: Path) -> dict:
    files = {}
    with zipfile.ZipFile(path) as z:
        for info in z.infolist():
            if info.is_dir():
                continue
            files[info.filename] = z.read(info)
    return files


def dist_info_name(wheel_name: str) -> str:
    base = wheel_name[:-4]
    parts = base.split("-")
    return parts[0] + "-" + parts[1] + ".dist-info"


# Python 3.14 removed weakref._IterationGuard, which angr 9.2.99 imports in
# angr/misc/weakpatch.py (a workaround for old weakref copy behaviour that was
# dropped upstream in angr 9.3).  CPython 3.14 handles copies correctly, so the
# module becomes a no-op.
WEAKPATCH_PY314 = """# Patched for the angr browser port (Pyodide CPython 3.14).
# CPython 3.14 removed weakref._IterationGuard and fixed weakref container
# copies in the standard library, so angr's old backport is not needed.
from weakref import WeakKeyDictionary, WeakValueDictionary  # noqa: F401
"""


def repack_angr(src: Path, dest: Path):
    files = read_wheel(src)
    old_info = dist_info_name(ANGR_WHEEL[2])
    new_info = "angr-9.2.99.dist-info"
    out = {}
    for arc, data in files.items():
        if arc == "angr/lib/angr_native.so":
            continue  # ELF helper only used by the unicorn engine, which is not shipped
        if arc == f"{old_info}/WHEEL":
            continue
        if arc.startswith(old_info + "/"):
            arc = new_info + arc[len(old_info):]
        out[arc] = data
    if "from weakref import WeakValueDictionary, WeakKeyDictionary, _IterationGuard" not in out["angr/misc/weakpatch.py"].decode():
        sys.exit("angr/misc/weakpatch.py changed; update the Python 3.14 patch")
    out["angr/misc/weakpatch.py"] = WEAKPATCH_PY314.encode()
    write_wheel(dest, new_info, out, "angr", "9.2.99", license_name="BSD-2-Clause")


def repack_pyvex(src: Path, dest: Path, lib: Path):
    files = read_wheel(src)
    old_info = dist_info_name(PYVEX_WHEEL[2])
    new_info = "pyvex-9.2.99.dist-info"
    out = {}
    for arc, data in files.items():
        if arc == f"{old_info}/WHEEL":
            continue
        if arc.startswith(old_info + "/"):
            arc = new_info + arc[len(old_info):]
        if arc == "pyvex/lib/libpyvex.so":
            data = lib.read_bytes()
        out[arc] = data
    assert "pyvex/lib/libpyvex.so" in out
    # Patch library lookup so the wheel-relative lib/ directory is checked first
    # (avoids pkg_resources / filesystem scanning in Pyodide).
    native = out["pyvex/native.py"].decode()
    old = '    base_dir = os.path.dirname(__file__)\n    attempt = os.path.join(base_dir, library)\n    if os.path.isfile(attempt):\n        return attempt\n'
    new = '    base_dir = os.path.dirname(__file__)\n    attempt = os.path.join(base_dir, "lib", library)\n    if os.path.isfile(attempt):\n        return attempt\n    attempt = os.path.join(base_dir, library)\n    if os.path.isfile(attempt):\n        return attempt\n'
    if old not in native:
        sys.exit("pyvex/native.py changed; update _locate_lib patch")
    out["pyvex/native.py"] = native.replace(old, new, 1).encode()
    write_wheel(dest, new_info, out, "pyvex", "9.2.99", license_name="GPL-2.0-only")


CAPSTONE_PATCH_OLD = """_path_list = [os.getenv('LIBCAPSTONE_PATH', None),
              pkg_resources.resource_filename(__name__, 'lib'),
              join(split(__file__)[0], 'lib'),
              '',
              distutils.sysconfig.get_python_lib(),
              "/usr/local/lib/" if sys.platform == 'darwin' else '/usr/lib64']"""
CAPSTONE_PATCH_NEW = """_path_list = [os.getenv('LIBCAPSTONE_PATH', None),
              join(split(__file__)[0], 'lib'),
              '']"""


def repack_capstone(src: Path, dest: Path, lib: Path):
    files = read_wheel(src)
    old_info = dist_info_name(CAPSTONE_WHEEL[2])
    new_info = "capstone-5.0.0.post1.dist-info"
    out = {}
    for arc, data in files.items():
        if arc in ("capstone/lib/libcapstone.a", "capstone/lib/libcapstone.so"):
            continue
        if arc == f"{old_info}/WHEEL":
            continue
        if arc.startswith(old_info + "/"):
            arc = new_info + arc[len(old_info):]
        out[arc] = data
    out["capstone/lib/libcapstone.so"] = lib.read_bytes()
    init = out["capstone/__init__.py"].decode()
    old_imports = "import distutils.sysconfig\nimport pkg_resources\n"
    if old_imports not in init or CAPSTONE_PATCH_OLD not in init:
        sys.exit("capstone/__init__.py changed; update the ctypes loader patch")
    init = init.replace(old_imports, "", 1).replace(CAPSTONE_PATCH_OLD, CAPSTONE_PATCH_NEW, 1)
    # Keep .so extension list unchanged; the patched _path_list only searches the wheel.
    out["capstone/__init__.py"] = init.encode()
    write_wheel(dest, new_info, out, "capstone", "5.0.0.post1", license_name="BSD-3-Clause")


def build_sdist_wheels(lock):
    produced = []
    for pypi_name, version, sdist_name, pkg, pkg_ver, filemap in SDIST_WHEELS:
        sdist = fetch_pypi(pypi_name, version, sdist_name, lock)
        out = {}
        with tarfile.open(sdist) as tf:
            members = {m.name.split("/", 1)[1]: m for m in tf.getmembers() if "/" in m.name and m.isfile()}
            for src_rel, arc in filemap.items():
                if src_rel not in members:
                    sys.exit(f"{src_rel} missing in {sdist_name}")
                out[arc] = tf.extractfile(members[src_rel]).read()
        dist_info = f"{pkg}-{pkg_ver}.dist-info"
        dest = OUT / f"{pkg}-{pkg_ver}-{WHEEL_TAG}.whl"
        write_wheel(dest, dist_info, out, pkg, pkg_ver, license_name="BSD-2-Clause" if pkg == "mulpyplexer" else "BSD")
        produced.append(dest.name)
    return produced


def build_psutil_shim():
    src = SHIMS / "psutil" / "__init__.py"
    out = {"psutil/__init__.py": src.read_bytes(), "psutil/py.typed": b""}
    version = "5.9.8+wasm.1"
    dest = OUT / f"psutil-{version}-{WHEEL_TAG}.whl"
    write_wheel(dest, f"psutil-{version}.dist-info", out, "psutil", version)
    return dest.name


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    for stale in OUT.glob("*.whl"):
        stale.unlink()
    lock = load_lock()

    libpyvex = WASM_OUT / "libpyvex.so"
    libcapstone = WASM_OUT / "libcapstone.so"
    for lib in (libpyvex, libcapstone):
        if not lib.exists():
            sys.exit(f"{lib} is missing; run scripts/build_pyvex_wasm.py and scripts/build_capstone_wasm.py first")

    ordered = []

    def emit(src_path, filename):
        shutil.copyfile(src_path, OUT / filename)
        ordered.append(filename)

    # 1. pure wheels
    for name, version, filename in PURE_WHEELS:
        src = fetch_pypi(name, version, filename, lock)
        emit(src, filename)

    # 2. z3-solver (Emscripten wheel from PyPI)
    z3_src = fetch_pypi(*Z3_WHEEL, lock)
    emit(z3_src, Z3_WHEEL[2])

    # 3. repacked wheels
    angr_src = fetch_pypi(*ANGR_WHEEL, lock)
    repack_angr(angr_src, OUT / "angr-9.2.99-py3-none-any.whl")
    ordered.append("angr-9.2.99-py3-none-any.whl")

    pyvex_src = fetch_pypi(*PYVEX_WHEEL, lock)
    repack_pyvex(pyvex_src, OUT / "pyvex-9.2.99-py3-none-any.whl", libpyvex)
    ordered.append("pyvex-9.2.99-py3-none-any.whl")

    capstone_src = fetch_pypi(*CAPSTONE_WHEEL, lock)
    repack_capstone(capstone_src, OUT / "capstone-5.0.0.post1-py3-none-any.whl", libcapstone)
    ordered.append("capstone-5.0.0.post1-py3-none-any.whl")

    # 4. sdist repacks and psutil shim
    ordered.extend(build_sdist_wheels(lock))
    ordered.append(build_psutil_shim())

    # 5. install order: important packages first, then everything else
    def sort_key(fn):
        for i, prefix in enumerate(INSTALL_ORDER_HEAD):
            if fn.startswith(prefix.replace("-", "_") + "-") or fn.startswith(prefix + "-"):
                return (i, fn)
        return (len(INSTALL_ORDER_HEAD), fn)

    ordered = sorted(set(ordered), key=sort_key)
    missing = [f for f in ordered if not (OUT / f).exists()]
    if missing:
        sys.exit(f"missing wheels: {missing}")

    manifest = {
        "python": "3.14",
        "pyodide": "314.0.8",
        "pyodidePackages": PYODIDE_PACKAGES,
        "wheels": ordered,
        "totalBytes": sum((OUT / f).stat().st_size for f in ordered),
    }
    (OUT / "packages.json").write_text(json.dumps(manifest, indent=2) + "\n")
    save_lock(lock)
    log(f"{len(ordered)} wheels, {manifest['totalBytes'] / 1e6:.1f} MB total -> {OUT}")


if __name__ == "__main__":
    main()
