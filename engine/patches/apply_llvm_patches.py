#!/usr/bin/env python3
"""Apply the small LLVM 8 fork patches needed for the WebAssembly build.

Usage:
    python3 engine/patches/apply_llvm_patches.py /path/to/llvm

The patches are idempotent:
  * llvmbuild/main.py: do not require the Interpreter component when no native
    target is built (the wasm build has LLVM_TARGETS_TO_BUILD="").
  * lib/Support/Unix/Path.inc: treat Emscripten's virtual filesystem as local
    instead of calling statfs/statvfs on it.
"""

import pathlib
import sys


def replace_once(path: pathlib.Path, old: str, new: str, marker: str) -> None:
    text = path.read_text(encoding="utf-8")
    if marker in text:
        print("already patched: %s" % path)
        return
    if old not in text:
        raise SystemExit("patch anchor not found in %s:\n%s" % (path, old[:500]))
    path.write_text(text.replace(old, new, 1), encoding="utf-8")
    print("patched: %s" % path)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Usage: %s /path/to/llvm" % sys.argv[0])
    root = pathlib.Path(sys.argv[1]).resolve()
    if not (root / "utils/llvm-build/llvmbuild/main.py").is_file():
        raise SystemExit("not an LLVM source tree: %s" % root)

    replace_once(
        root / "utils/llvm-build/llvmbuild/main.py",
        """    else:
        engine_group.required_libraries.append('Interpreter')
""",
        """    else:
        # RetDec WASM: no native target is built, so leave Engine empty
        # instead of referencing the unavailable Interpreter component.
        pass
""",
        "# RetDec WASM: no native target is built",
    )

    replace_once(
        root / "lib/Support/Unix/Path.inc",
        """static bool is_local_impl(struct STATVFS &Vfs) {
#if defined(__linux__) || defined(__GNU__)
""",
        """static bool is_local_impl(struct STATVFS &Vfs) {
#if defined(__EMSCRIPTEN__)
  // Emscripten's virtual filesystems are always local.
  (void)Vfs;
  return true;
#elif defined(__linux__) || defined(__GNU__)
""",
        "Emscripten's virtual filesystems are always local.",
    )


if __name__ == "__main__":
    main()
