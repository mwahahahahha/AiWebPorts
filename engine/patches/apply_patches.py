#!/usr/bin/env python3
"""Apply the RetDec WebAssembly port patches to a RetDec v5.0 source tree.

Usage:
    python3 engine/patches/apply_patches.py /path/to/retdec

The patches are intentionally small and idempotent:
  * Emscripten runtime integration (binary path, memory-limit no-ops, timeout).
  * Prebuilt WebAssembly dependency wiring (LLVM, Capstone, YARA).
  * Removal of the OpenSSL/Authenticode dependency from fileformat, replaced
    with a self-contained MD5/SHA-1/SHA-256 implementation.
  * Build switches needed for a browser-worker build.
"""

import pathlib
import sys


def read(path: pathlib.Path) -> str:
    return path.read_text(encoding="utf-8")


def write(path: pathlib.Path, text: str) -> None:
    path.write_text(text, encoding="utf-8")


def replace_once(path: pathlib.Path, old: str, new: str, marker: str) -> None:
    """Replace one occurrence; skip when the patch was already applied."""
    text = read(path)
    if marker in text:
        return
    if old not in text:
        raise SystemExit(
            "patch anchor not found in %s:\n%s" % (path, old[:500])
        )
    write(path, text.replace(old, new, 1))


def patch_utils(root: pathlib.Path) -> None:
    binary_path = root / "src/utils/binary_path.cpp"
    replace_once(
        binary_path,
        """fs::path getThisBinaryPath()
{
\tstd::size_t dirPathSize = 0;""",
        """fs::path getThisBinaryPath()
{
#ifdef __EMSCRIPTEN__
\t// The WebAssembly build mounts the virtual installation under /retdec.
\treturn "/retdec/bin/retdec-decompiler";
#endif
\tstd::size_t dirPathSize = 0;""",
        "return \"/retdec/bin/retdec-decompiler\";",
    )
    replace_once(
        binary_path,
        """fs::path getThisBinaryDirectoryPath()
{
\tstd::size_t dirPathSize = 0;""",
        """fs::path getThisBinaryDirectoryPath()
{
#ifdef __EMSCRIPTEN__
\treturn "/retdec/bin/";
#endif
\tstd::size_t dirPathSize = 0;""",
        "return \"/retdec/bin/\";",
    )

    memory = root / "src/utils/memory.cpp"
    replace_once(
        memory,
        """#ifdef OS_WINDOWS
\t#include <windows.h>
#elif defined(OS_MACOS) || defined(OS_BSD)""",
        """#if defined(__EMSCRIPTEN__)
\t// Browser memory limits are managed by the WebAssembly runtime.
#elif defined(OS_WINDOWS)
\t#include <windows.h>
#elif defined(OS_MACOS) || defined(OS_BSD)""",
        "// Browser memory limits are managed by the WebAssembly runtime.",
    )
    replace_once(
        memory,
        """#ifdef OS_POSIX
\t#include <sys/resource.h>
#endif""",
        """#if defined(OS_POSIX) && !defined(__EMSCRIPTEN__)
\t#include <sys/resource.h>
#endif""",
        "#if defined(OS_POSIX) && !defined(__EMSCRIPTEN__)",
    )
    replace_once(
        memory,
        """#if defined(OS_POSIX) && !defined(OS_MACOS)

/**
* @brief Implementation of @c limitSystemMemory() on POSIX-compliant systems.
*/""",
        """#if defined(OS_POSIX) && !defined(OS_MACOS) && !defined(__EMSCRIPTEN__)

/**
* @brief Implementation of @c limitSystemMemory() on POSIX-compliant systems.
*/""",
        "&& !defined(__EMSCRIPTEN__)\n\n/**\n* @brief Implementation of @c limitSystemMemory() on POSIX-compliant systems.",
    )
    replace_once(
        memory,
        """#else

/*
* @brief Implementation of @c getTotalSystemMemory() on Linux.
*/
std::size_t getTotalSystemMemoryOnLinux() {""",
        """#elif !defined(__EMSCRIPTEN__)

/*
* @brief Implementation of @c getTotalSystemMemory() on Linux.
*/
std::size_t getTotalSystemMemoryOnLinux() {""",
        "#elif !defined(__EMSCRIPTEN__)\n\n/*\n* @brief Implementation of @c getTotalSystemMemory() on Linux.",
    )
    replace_once(
        memory,
        """#elif defined(OS_BSD)
\treturn getTotalSystemMemoryOnBSD();
#else
\treturn getTotalSystemMemoryOnLinux();
#endif
}""",
        """#elif defined(OS_BSD)
\treturn getTotalSystemMemoryOnBSD();
#elif defined(__EMSCRIPTEN__)
\treturn 0;
#else
\treturn getTotalSystemMemoryOnLinux();
#endif
}""",
        "#elif defined(__EMSCRIPTEN__)\n\treturn 0;",
    )
    replace_once(
        memory,
        """bool limitSystemMemory(std::size_t limit) {
	if (limit == 0) {
		return false;
	}

#ifdef OS_WINDOWS
	return limitSystemMemoryOnWindows(limit);
#elif defined(OS_MACOS)
	return limitSystemMemoryOnMacOS(limit);
#elif defined(OS_BSD)
	return limitSystemMemoryOnBSD(limit);
#else
	return limitSystemMemoryOnLinux(limit);
#endif
}""",
        """bool limitSystemMemory(std::size_t limit) {
#ifdef __EMSCRIPTEN__
	// rlimit(2) is not available in the browser. The Wasm heap limit is
	// enforced by the runtime and by the tab's memory budget.
	(void)limit;
	return true;
#else
	if (limit == 0) {
		return false;
	}

#ifdef OS_WINDOWS
	return limitSystemMemoryOnWindows(limit);
#elif defined(OS_MACOS)
	return limitSystemMemoryOnMacOS(limit);
#elif defined(OS_BSD)
	return limitSystemMemoryOnBSD(limit);
#else
	return limitSystemMemoryOnLinux(limit);
#endif
#endif
}""",
        "The Wasm heap limit is",
    )
    replace_once(
        memory,
        """bool limitSystemMemoryToHalfOfTotalSystemMemory() {
	auto totalSize = getTotalSystemMemory();""",
        """bool limitSystemMemoryToHalfOfTotalSystemMemory() {
#ifdef __EMSCRIPTEN__
	return true;
#else
	auto totalSize = getTotalSystemMemory();""",
        "bool limitSystemMemoryToHalfOfTotalSystemMemory() {\n#ifdef __EMSCRIPTEN__",
    )
    replace_once(
        memory,
        """	return limitSystemMemory(totalSize / 2);
}""",
        """	return limitSystemMemory(totalSize / 2);
#endif
}""",
        "return limitSystemMemory(totalSize / 2);\n#endif\n}",
    )

    string_h = root / "include/retdec/utils/string.h"
    replace_once(
        string_h,
        """// We assume that the largest supported character size is 32 bits.
using WideCharType = std::uint32_t;""",
        """// We assume that the largest supported character size is 32 bits.
#ifdef __EMSCRIPTEN__
// libc++ has no std::char_traits<unsigned int>; char32_t is 32-bit and supported.
using WideCharType = char32_t;
#else
using WideCharType = std::uint32_t;
#endif""",
        "using WideCharType = char32_t;",
    )


    utils_cmake = root / "src/utils/CMakeLists.txt"
    replace_once(
        utils_cmake,
        "\t${RETDEC_DEPS_DIR}/whereami/whereami/whereami.c\n)",
        "\t${WHEREAMI_SOURCE}\n)",
        "${WHEREAMI_SOURCE}",
    )
    replace_once(
        utils_cmake,
        "add_library(utils STATIC\n",
        """# whereami.c has no Emscripten platform branch; binary_path.cpp is patched.
if(RETDEC_WASM)
\tset(WHEREAMI_SOURCE "")
else()
\tset(WHEREAMI_SOURCE "${RETDEC_DEPS_DIR}/whereami/whereami/whereami.c")
endif()

add_library(utils STATIC
""",
        "set(WHEREAMI_SOURCE",
    )


def patch_retdec_main(root: pathlib.Path) -> None:
    main = root / "src/retdec-decompiler/retdec-decompiler.cpp"
    replace_once(
        main,
        """\t\tstd::stringstream buffer;
\t\tif (config.parameters.isTimeout())
\t\t{
\t\t\tstd::packaged_task<""",
        """\t\tstd::stringstream buffer;
#ifdef __EMSCRIPTEN__
\t\t// The browser build is single-threaded: a std::thread timeout cannot
\t\t// be enforced. Timeouts are handled by the Web Worker wrapper instead.
\t\tret = decompile(config, po);
#else
\t\tif (config.parameters.isTimeout())
\t\t{
\t\t\tstd::packaged_task<""",
        "The browser build is single-threaded",
    )
    replace_once(
        main,
        """\t\telse
\t\t{
\t\t\tret = decompile(config, po);
\t\t}
\t}
\tcatch (const std::runtime_error& e)""",
        """\t\telse
\t\t{
\t\t\tret = decompile(config, po);
\t\t}
#endif
\t}
\tcatch (const std::runtime_error& e)""",
        "#endif\n\t}\n\tcatch (const std::runtime_error& e)",
    )

    cmake = root / "src/retdec-decompiler/CMakeLists.txt"
    replace_once(
        cmake,
        """set_target_properties(retdec-decompiler
\tPROPERTIES OUTPUT_NAME "retdec-decompiler"
)""",
        """if(RETDEC_WASM)
\tset_target_properties(retdec-decompiler
\t\tPROPERTIES OUTPUT_NAME "retdec"
\t)
else()
\tset_target_properties(retdec-decompiler
\t\tPROPERTIES OUTPUT_NAME "retdec-decompiler"
\t)
endif()""",
        'PROPERTIES OUTPUT_NAME "retdec"',
    )


def patch_llvmir2hll(root: pathlib.Path) -> None:
    """Provide explicit instantiations for a template defined in a .cpp file.

    RetDec relies on GCC instantiating ArithmExprEvaluator::castConstPair<>
    from a definition that appears after its uses; Clang (Emscripten) emits an
    undefined symbol for the other translation units. Explicit instantiation
    gives the same symbols under both compilers.
    """
    evaluator = root / "src/llvmir2hll/evaluator/arithm_expr_evaluator.cpp"
    replace_once(
        evaluator,
        """template<typename ConstType>
std::optional<std::pair<ShPtr<ConstType>, ShPtr<ConstType>>> ArithmExprEvaluator::
\t\tcastConstPair(const ConstPair &constPair) {
\tShPtr<ConstType> firstConst(cast<ConstType>(constPair.first));
\tShPtr<ConstType> secConst(cast<ConstType>(constPair.second));
\tif (!firstConst || !secConst) {
\t\treturn std::nullopt;
\t} else {
\t\treturn std::make_pair(firstConst, secConst);
\t}
}""",
        """template<typename ConstType>
std::optional<std::pair<ShPtr<ConstType>, ShPtr<ConstType>>> ArithmExprEvaluator::
\t\tcastConstPair(const ConstPair &constPair) {
\tShPtr<ConstType> firstConst(cast<ConstType>(constPair.first));
\tShPtr<ConstType> secConst(cast<ConstType>(constPair.second));
\tif (!firstConst || !secConst) {
\t\treturn std::nullopt;
\t} else {
\t\treturn std::make_pair(firstConst, secConst);
\t}
}

// Explicit instantiations for translation units that call castConstPair<>()
// (template definition is in this .cpp file, as in upstream RetDec).
template std::optional<std::pair<ShPtr<ConstBool>, ShPtr<ConstBool>>>
ArithmExprEvaluator::castConstPair<ConstBool>(const ConstPair &);
template std::optional<std::pair<ShPtr<ConstInt>, ShPtr<ConstInt>>>
ArithmExprEvaluator::castConstPair<ConstInt>(const ConstPair &);
template std::optional<std::pair<ShPtr<ConstFloat>, ShPtr<ConstFloat>>>
ArithmExprEvaluator::castConstPair<ConstFloat>(const ConstPair &);""",
        "// Explicit instantiations for translation units that call castConstPair",
    )


def patch_fileformat(root: pathlib.Path) -> None:
    cmake = root / "src/fileformat/CMakeLists.txt"
    replace_once(
        cmake,
        """find_package(OpenSSL 1.0.1 REQUIRED)
""",
        """if(RETDEC_WASM)
\t# OpenSSL and authenticode-parser are replaced in the WebAssembly build.
\t# Hash helpers live in wasm_crypto.cpp; certificate parsing is skipped.
\tset(FILEFORMAT_CRYPTO_SRC "${RETDEC_WASM_DIR}/wasm_crypto.cpp")
else()
\tfind_package(OpenSSL 1.0.1 REQUIRED)
\tset(FILEFORMAT_CRYPTO_SRC "utils/crypto.cpp")
endif()
""",
        "FILEFORMAT_CRYPTO_SRC",
    )
    replace_once(
        cmake,
        "\tutils/crypto.cpp\n",
        "\t${FILEFORMAT_CRYPTO_SRC}\n",
        "${FILEFORMAT_CRYPTO_SRC}",
    )
    replace_once(
        cmake,
        """\tPRIVATE
\t\tretdec::deps::tlsh
\t\tretdec::deps::stb
\t\tretdec::deps::authenticode
\t\tOpenSSL::Crypto
)""",
        """\tPRIVATE
\t\tretdec::deps::tlsh
\t\tretdec::deps::stb
)
if(NOT RETDEC_WASM)
\ttarget_link_libraries(fileformat
\t\tPRIVATE
\t\t\tretdec::deps::authenticode
\t\t\tOpenSSL::Crypto
\t)
endif()""",
        "if(NOT RETDEC_WASM)\n\ttarget_link_libraries(fileformat",
    )

    certificate = root / "src/fileformat/types/certificate_table/certificate.cpp"
    replace_once(
        certificate,
        """#include <openssl/pem.h>
#include <openssl/x509.h>
""",
        """#ifndef RETDEC_WASM
#include <openssl/pem.h>
#include <openssl/x509.h>
#endif
""",
        "#ifndef RETDEC_WASM\n#include <openssl/pem.h>",
    )

    pe = root / "src/fileformat/file_format/pe/pe_format.cpp"
    replace_once(
        pe,
        """#include <authenticode-parser/authenticode.h>
""",
        """#ifndef RETDEC_WASM
#include <authenticode-parser/authenticode.h>
#endif
""",
        "#ifndef RETDEC_WASM\n#include <authenticode-parser/authenticode.h>",
    )
    replace_once(
        pe,
        """static std::string time_to_string(std::time_t time)""",
        """#ifndef RETDEC_WASM
static std::string time_to_string(std::time_t time)""",
        "#ifndef RETDEC_WASM\nstatic std::string time_to_string",
    )
    replace_once(
        pe,
        """/**
 * Load certificates.
 */
void PeFormat::loadCertificates()
{
\tconst SecurityDirectory& securityDir = file->securityDir();""",
        """#endif // !RETDEC_WASM

/**
 * Load certificates.
 */
void PeFormat::loadCertificates()
{
#ifdef RETDEC_WASM
\t// Authenticode verification is not built in the WebAssembly port.
\t// The certificate table itself is still left intact in the binary.
\treturn;
#else
\tconst SecurityDirectory& securityDir = file->securityDir();""",
        "Authenticode verification is not built in the WebAssembly port.",
    )
    replace_once(
        pe,
        """\t\t\tcertificateTable->isOutsideImage = false;
\t\t\tbreak;
\t\t}
\t}
}

/**
 * Load thread-local storage information
 */""",
        """\t\t\tcertificateTable->isOutsideImage = false;
\t\t\tbreak;
\t\t}
\t}
#endif // !RETDEC_WASM
}

/**
 * Load thread-local storage information
 */""",
        "certificateTable->isOutsideImage = false;\n\t\t\tbreak;\n\t\t}\n\t}\n#endif // !RETDEC_WASM",
    )


WASM_LLVM_CMAKE = r"""# RetDec WebAssembly port: prebuilt LLVM 8 libraries.
set(RETDEC_WASM_DEPS "$ENV{RETDEC_WASM_DEPS}" CACHE PATH "Prebuilt wasm dependencies")
if(NOT RETDEC_WASM_DEPS)
    message(FATAL_ERROR "RETDEC_WASM_DEPS must point to the prebuilt wasm dependency prefix")
endif()

set(LLVM_INSTALL_DIR "${RETDEC_WASM_DEPS}")
add_library(llvm INTERFACE)
add_library(retdec::deps::llvm ALIAS llvm)
target_include_directories(llvm SYSTEM INTERFACE "${RETDEC_WASM_DEPS}/include")

set(LLVM_LIB_LIST
    LLVMDebugInfoDWARF LLVMBitWriter LLVMIRReader LLVMObject LLVMBinaryFormat
    LLVMInstCombine LLVMSupport LLVMDemangle LLVMipo LLVMAsmParser
    LLVMBitReader LLVMMCParser LLVMCodeGen LLVMScalarOpts LLVMTransformUtils
    LLVMAnalysis LLVMTarget LLVMCore LLVMMC LLVMPasses
)
foreach(LLVM_LIB ${LLVM_LIB_LIST})
    target_link_libraries(llvm INTERFACE
        "-Wl,--start-group" "${RETDEC_WASM_DEPS}/lib/lib${LLVM_LIB}.a" "-Wl,--end-group"
    )
endforeach()
"""

WASM_CAPSTONE_CMAKE = r"""# RetDec WebAssembly port: prebuilt Capstone 5 libraries.
set(RETDEC_WASM_DEPS "$ENV{RETDEC_WASM_DEPS}" CACHE PATH "Prebuilt wasm dependencies")
if(NOT RETDEC_WASM_DEPS)
    message(FATAL_ERROR "RETDEC_WASM_DEPS must point to the prebuilt wasm dependency prefix")
endif()

add_library(capstone INTERFACE)
add_library(retdec::deps::capstone ALIAS capstone)
target_include_directories(capstone SYSTEM INTERFACE "${RETDEC_WASM_DEPS}/include")
target_link_libraries(capstone INTERFACE "${RETDEC_WASM_DEPS}/lib/libcapstone.a")
"""

WASM_YARA_CMAKE = r"""# RetDec WebAssembly port: prebuilt YARA 4.2 libraries.
set(RETDEC_WASM_DEPS "$ENV{RETDEC_WASM_DEPS}" CACHE PATH "Prebuilt wasm dependencies")
if(NOT RETDEC_WASM_DEPS)
    message(FATAL_ERROR "RETDEC_WASM_DEPS must point to the prebuilt wasm dependency prefix")
endif()

add_library(libyara INTERFACE)
add_library(retdec::deps::libyara ALIAS libyara)
target_include_directories(libyara SYSTEM INTERFACE "${RETDEC_WASM_DEPS}/include")
target_link_libraries(libyara INTERFACE "${RETDEC_WASM_DEPS}/lib/libyara.a")
"""

WASM_AUTHENTICODE_CMAKE = r"""# RetDec WebAssembly port: Authenticode parsing is disabled.
add_library(authenticode INTERFACE)
add_library(retdec::deps::authenticode ALIAS authenticode)
"""


def patch_deps(root: pathlib.Path) -> None:
    write(root / "deps/llvm/CMakeLists.txt", WASM_LLVM_CMAKE)
    write(root / "deps/capstone/CMakeLists.txt", WASM_CAPSTONE_CMAKE)
    write(root / "deps/yara/CMakeLists.txt", WASM_YARA_CMAKE)
    write(root / "deps/authenticode-parser/CMakeLists.txt", WASM_AUTHENTICODE_CMAKE)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: apply_patches.py /path/to/retdec")
    root = pathlib.Path(sys.argv[1]).resolve()
    if not (root / "src/retdec-decompiler/retdec-decompiler.cpp").exists():
        raise SystemExit("%s does not look like a RetDec source tree" % root)
    patch_utils(root)
    patch_retdec_main(root)
    patch_llvmir2hll(root)
    patch_fileformat(root)
    patch_deps(root)
    print("RetDec WebAssembly patches applied to %s" % root)


if __name__ == "__main__":
    main()
