#!/usr/bin/env python3
"""Build the compact RetDec support pack used by the browser port.

The upstream RetDec v5.0 support package (retdec-support 2019-03-08) is about
1.1 GB unpacked.  Almost all of that is the optional `static-code` YARA
database (1.09 GB of precompiled `.yarac` files for statically linked library
signatures).  The browser port keeps the rest of the original support data:

  * decompiler-config.json (staticSignPaths emptied)
  * support/generic/types/*.json          (library type information)
  * support/generic/yara_patterns/signsrch (crypto/signsrch signatures)
  * support/generic/yara_patterns/tools  (compiler/packer/installer rules)
  * support/ordinals/{arm,x86}           (WinAPI ordinal tables)
  * support/LICENSE, version.txt, version-yarac.txt

The YARA rules are compiled from the RetDec v5.0 source tree with a native
`yarac` built from the same YARA 4.2.0-rc1 source as the WebAssembly libyara.
The compiled `.yarac` files are byte-identical to the ones in the stock
RetDec v5.0 release.

The result is `web/engine/support.tar.gz`, which the Web Worker fetches and
unpacks into Emscripten's MEMFS at /retdec/share/retdec/.

Usage:
    build_support_pack.py --retdec-source /path/to/retdec --yarac /path/to/yarac
    build_support_pack.py --source /path/to/share/retdec   # stock/extracted tree
"""

import argparse
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = ROOT / "web" / "engine"
DEFAULT_CONFIG = ROOT / "engine" / "support" / "decompiler-config.json"

SUPPORT_URL = (
    "https://github.com/avast/retdec-support/releases/download/"
    "2019-03-08/retdec-support_2019-03-08.tar.xz"
)
SUPPORT_SHA256 = "629351609bca0f4b8edbd4e53789192305256aeb908e953f5546e121a911d54e"
SUPPORT_VERSION = "2019-03-08"
SUPPORT_ARCHIVE_NAME = "retdec-support_2019-03-08.tar.xz"

RETDEC_TAG = "v5.0"
RETDEC_COMMIT = "53e55b4b26e9b843787f0e06d867441e32b1604e"

INCLUDE_PREFIXES = (
    "generic/types/",
    "generic/yara_patterns/signsrch/",
    "generic/yara_patterns/tools/",
    "ordinals/",
)
INCLUDE_META = ("LICENSE", "version.txt", "version-yarac.txt")
EXCLUDE_PREFIXES = ("generic/yara_patterns/static-code/",)
ARCHIVE_PREFIXES = ("generic/types/",)
ARCHIVE_META = ("LICENSE", "version.txt")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def download_support(dest: Path) -> Path:
    if dest.exists() and sha256_file(dest) == SUPPORT_SHA256:
        print("Using cached support archive: %s" % dest)
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    print("Downloading %s ..." % SUPPORT_URL)
    req = urllib.request.Request(SUPPORT_URL, headers={"User-Agent": "retdec-web-port"})
    h = hashlib.sha256()
    total = 0
    with urllib.request.urlopen(req, timeout=120) as resp, tmp.open("wb") as out:
        while True:
            chunk = resp.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)
            h.update(chunk)
            total += len(chunk)
            if total % (32 * 1024 * 1024) < 1024 * 1024:
                print("  %d MiB ..." % (total // (1024 * 1024)), flush=True)
    digest = h.hexdigest()
    if digest != SUPPORT_SHA256:
        tmp.unlink(missing_ok=True)
        raise SystemExit(
            "support archive checksum mismatch: got %s, expected %s"
            % (digest, SUPPORT_SHA256)
        )
    tmp.replace(dest)
    print("Downloaded %d bytes (checksum OK)" % total)
    return dest


def normalize_archive_name(name: str) -> str:
    name = name.replace("\\", "/").lstrip("./")
    for prefix in ("share/retdec/support/", "support/"):
        if name.startswith(prefix):
            name = name[len(prefix):]
            break
    parts = [p for p in name.split("/") if p not in ("", ".")]
    if any(p == ".." for p in parts):
        raise SystemExit("unsafe path in support archive: %s" % name)
    return "/".join(parts)


def is_needed(rel: str) -> bool:
    if any(rel.startswith(p) for p in EXCLUDE_PREFIXES):
        return False
    if rel in INCLUDE_META:
        return True
    return any(rel.startswith(p) for p in INCLUDE_PREFIXES)


def copy_from_directory(src: Path, stage: Path) -> bool:
    """Copy a stock/extracted support tree.  Returns True if it was complete."""
    if (src / "share" / "retdec" / "support").is_dir():
        support = src / "share" / "retdec" / "support"
    elif (src / "support" / "generic").is_dir():
        support = src / "support"
    elif (src / "generic").is_dir():
        support = src
    else:
        raise SystemExit("cannot find a RetDec support directory under %s" % src)

    dst_support = stage / "support"
    dst_support.mkdir(parents=True, exist_ok=True)
    for meta in INCLUDE_META:
        f = support / meta
        if f.is_file():
            shutil.copy2(f, dst_support / meta)
    complete = True
    for prefix in INCLUDE_PREFIXES:
        source_dir = support / prefix.rstrip("/")
        if not source_dir.is_dir():
            complete = False
            continue
        shutil.copytree(source_dir, dst_support / prefix.rstrip("/"))
    print("Copied selected support files from %s" % support)
    return complete


def extract_from_archive(archive: Path, stage: Path) -> None:
    """Extract only types + metadata from the upstream support archive."""
    dst_support = stage / "support"
    dst_support.mkdir(parents=True, exist_ok=True)
    print("Streaming %s (skipping static-code and YARA rules) ..." % archive)
    selected = 0
    with tarfile.open(archive, "r|xz") as tar:
        for member in tar:
            if not (member.isfile() or member.isdir()):
                continue
            rel = normalize_archive_name(member.name)
            rel_dir = rel.rstrip("/")
            if not rel:
                continue
            needed = rel_dir in ARCHIVE_META or any(
                rel.startswith(p) for p in ARCHIVE_PREFIXES
            )
            if not needed:
                continue
            if member.isdir():
                (dst_support / rel).mkdir(parents=True, exist_ok=True)
                continue
            target = dst_support / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            src = tar.extractfile(member)
            if src is None:
                continue
            with src, target.open("wb") as out:
                shutil.copyfileobj(src, out, length=1024 * 1024)
            selected += 1
    if selected == 0:
        raise SystemExit("no support files found in %s" % archive)
    print("Extracted %d selected files" % selected)


def yarac_version(yarac: Path) -> str:
    out = subprocess.check_output([str(yarac), "--version"], text=True).strip()
    if not out:
        raise SystemExit("could not determine yarac version from %s" % yarac)
    return out.splitlines()[0].strip()


def stage_from_retdec_source(retdec_source: Path, yarac: Path, stage: Path) -> str:
    support = retdec_source / "support"
    if not (support / "ordinals").is_dir():
        raise SystemExit("missing %s/ordinals" % support)
    if not (support / "yara_patterns").is_dir():
        raise SystemExit("missing %s/yara_patterns" % support)
    if not yarac.is_file():
        raise SystemExit("yarac not found: %s" % yarac)

    dst_support = stage / "support"
    dst_support.mkdir(parents=True, exist_ok=True)
    shutil.copytree(support / "ordinals", dst_support / "ordinals")

    version = yarac_version(yarac)
    (dst_support / "version-yarac.txt").write_text(version, encoding="utf-8")

    compiled = 0
    for group in ("signsrch", "tools"):
        src_group = support / "yara_patterns" / group
        if not src_group.is_dir():
            raise SystemExit("missing %s" % src_group)
        for yara_file in sorted(src_group.rglob("*.yara")):
            rel = yara_file.relative_to(src_group).with_suffix(".yarac")
            target = dst_support / "generic" / "yara_patterns" / group / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(
                [str(yarac), "-w", str(yara_file), str(target)],
                check=True,
                stdout=subprocess.DEVNULL,
            )
            compiled += 1
    if compiled == 0:
        raise SystemExit("no YARA rules found under %s/yara_patterns" % support)
    print("Compiled %d YARA rules from %s with yarac %s" % (compiled, support, version))
    return version


def build_tar(stage: Path, out_path: Path) -> tuple:
    files = sorted(p for p in stage.rglob("*") if p.is_file())
    tmp = out_path.with_suffix(out_path.suffix + ".tmp")
    uncompressed = 0
    with tmp.open("wb") as raw:
        with gzip.GzipFile(
            filename="", mode="wb", fileobj=raw, compresslevel=9, mtime=0
        ) as gz:
            with tarfile.open(
                fileobj=gz, mode="w", format=tarfile.USTAR_FORMAT
            ) as tar:
                for path in files:
                    arcname = path.relative_to(stage).as_posix()
                    info = tar.gettarinfo(str(path), arcname=arcname)
                    info.uid = 0
                    info.gid = 0
                    info.uname = ""
                    info.gname = ""
                    info.mtime = 0
                    info.mode = 0o644
                    with path.open("rb") as f:
                        tar.addfile(info, f)
                    uncompressed += info.size
    tmp.replace(out_path)
    return len(files), uncompressed, out_path.stat().st_size


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source",
        type=Path,
        default=None,
        help="stock/extracted retdec-support/share/retdec directory (complete tree)",
    )
    parser.add_argument(
        "--retdec-source",
        type=Path,
        default=None,
        help="RetDec v5.0 source tree (for support/ordinals and support/yara_patterns)",
    )
    parser.add_argument(
        "--yarac",
        type=Path,
        default=None,
        help="native yarac binary built from YARA 4.2.0-rc1 (default: /tmp/wasm-deps/bin/yarac)",
    )
    parser.add_argument(
        "--archive-cache",
        type=Path,
        default=Path("/tmp") / SUPPORT_ARCHIVE_NAME,
        help="where to cache the downloaded upstream archive",
    )
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    args = parser.parse_args()

    if not args.config.is_file():
        raise SystemExit("config file not found: %s" % args.config)
    config = json.loads(args.config.read_text(encoding="utf-8"))
    params = config.get("decompParams", {})
    if params.get("staticSignPaths"):
        raise SystemExit(
            "%s must have decompParams.staticSignPaths = [] for the browser build"
            % args.config
        )

    args.out.mkdir(parents=True, exist_ok=True)
    yarac_version_used = None
    with tempfile.TemporaryDirectory(prefix="retdec-support-stage-") as td:
        stage = Path(td)
        shutil.copy2(args.config, stage / "decompiler-config.json")

        complete = False
        if args.source is not None:
            if not args.source.exists():
                raise SystemExit("source not found: %s" % args.source)
            if args.source.is_dir():
                complete = copy_from_directory(args.source, stage)
            else:
                extract_from_archive(args.source, stage)
        else:
            archive = download_support(args.archive_cache)
            extract_from_archive(archive, stage)

        if not complete:
            if args.retdec_source is None:
                raise SystemExit(
                    "the upstream support archive has no YARA rules or ordinals; "
                    "pass --retdec-source /path/to/retdec (and --yarac)"
                )
            yarac = args.yarac
            if yarac is None:
                candidates = [
                    Path("/tmp/wasm-deps/bin/yarac"),
                    ROOT / "engine" / "bin" / "yarac",
                ]
                for candidate in candidates:
                    if candidate.is_file():
                        yarac = candidate
                        break
            if yarac is None:
                raise SystemExit(
                    "native yarac not found; pass --yarac (build it with build-deps-wasm.sh)"
                )
            yarac_version_used = stage_from_retdec_source(
                args.retdec_source.resolve(), yarac.resolve(), stage
            )

        out_tar = args.out / "support.tar.gz"
        count, uncompressed, compressed = build_tar(stage, out_tar)

    sha = sha256_file(out_tar)
    manifest = {
        "format": 1,
        "archive": out_tar.name,
        "archiveSha256": sha,
        "archiveBytes": compressed,
        "uncompressedBytes": uncompressed,
        "fileCount": count,
        "upstreamSupportVersion": SUPPORT_VERSION,
        "upstreamSupportUrl": SUPPORT_URL,
        "upstreamSupportSha256": SUPPORT_SHA256,
        "mountPath": "/retdec/share/retdec",
        "included": [
            "decompiler-config.json",
            "support/LICENSE",
            "support/version.txt",
            "support/version-yarac.txt",
            "support/generic/types/",
            "support/generic/yara_patterns/signsrch/",
            "support/generic/yara_patterns/tools/",
            "support/ordinals/",
        ],
        "excluded": [
            {
                "path": "support/generic/yara_patterns/static-code/",
                "reason": "1.09 GB precompiled statically-linked library signature database; optional post-processing signatures, omitted to keep the static web build small.",
            }
        ],
        "config": {
            "source": "RetDec v5.0 src/retdec-decompiler/decompiler-config.json",
            "staticSignPaths": [],
        },
        "buildInputs": {
            "retdecTag": RETDEC_TAG,
            "retdecCommit": RETDEC_COMMIT,
            "yaracVersion": yarac_version_used,
            "yaraVersion": "4.2.0-rc1",
        },
    }
    manifest_path = args.out / "support-manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        "Wrote %s: %d files, %.2f MiB raw -> %.2f MiB gzip (sha256 %s)"
        % (
            out_tar,
            count,
            uncompressed / (1024 * 1024),
            compressed / (1024 * 1024),
            sha[:16],
        )
    )
    print("Wrote %s" % manifest_path)


if __name__ == "__main__":
    main()
