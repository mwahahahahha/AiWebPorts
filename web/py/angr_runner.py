"""Python side of the angr web port.

Runs inside Pyodide (Web Worker).  Every public function called from JavaScript
returns a JSON string so that no PyProxy objects have to cross the boundary.

The module uses the real angr 9.2.99 library: cle for loading, pyvex for
lifting, capstone (WebAssembly side module) for disassembly, claripy + z3
(WebAssembly wheel) for constraints and angr's CFGFast / Decompiler /
SimulationManager for the analyses.
"""

import ast
import contextlib
import hashlib
import io
import json
import logging
import os
import re
import time
import traceback
import warnings

angr = None
claripy = None
capstone = None

STATE = {
    "project": None,
    "cfg": None,
    "path": None,
    "filename": None,
    "functions": {},
    "callgraph": None,
    "strings": [],
    "strings_by_addr": {},
    "symbols_by_addr": {},
    "cs": None,
    "load_time": 0.0,
    "cfg_time": 0.0,
}

CONSOLE_NS = {}


def _progress(stage, message):
    """Send a progress message to the browser (no-op in Node tests)."""
    try:
        import js  # type: ignore

        js.angrPostProgress(str(stage), str(message))
    except Exception:
        pass


def setup():
    """Import angr and record versions. Called once after wheels are installed."""
    global angr, claripy, capstone
    t0 = time.time()
    warnings.filterwarnings("ignore")
    logging.disable(logging.CRITICAL)
    import capstone as _capstone
    import claripy as _claripy
    import angr as _angr

    capstone, claripy, angr = _capstone, _claripy, _angr
    _progress("python", "angr %s ready (claripy %s, capstone %s)" % (angr.__version__, claripy.__version__, capstone.__version__))
    info = {
        "angr": angr.__version__,
        "claripy": claripy.__version__,
        "capstone": capstone.__version__,
        "archinfo": __import__("archinfo").__version__,
        "pyvex": __import__("pyvex").__version__,
        "cle": __import__("cle").__version__,
        "elapsed": round(time.time() - t0, 2),
        "unicorn": False,
    }
    return json.dumps(info)


def _arch_mapping():
    return {
        "AMD64": "amd64",
        "X86": "x86",
        "ARMEL": "arm",
        "ARMHF": "arm",
        "ARM": "arm",
        "AARCH64": "aarch64",
        "MIPS32": "mips32",
        "MIPS64": "mips64",
        "PPC32": "ppc32",
        "PPC64": "ppc64",
        "S390X": "s390x",
        "RISCV64": "riscv64",
    }


# Sections that normally hold user-visible strings across ELF, PE and Mach-O files.
# Restricting the scan to them keeps header/symbol-table byte noise out of the list.
_STRING_SECTIONS = {
    ".rodata", ".rdata", ".data", ".data.rel.ro", ".dynstr", ".strtab", ".interp", ".comment",
    "__cstring", "__const", "__data", "__oslogstring",
}


def _scan_strings(project, limit=400):
    """Extract printable ASCII strings from string-bearing data sections of the main object."""
    strings = []
    seen = set()
    main = project.loader.main_object
    candidates = []
    for sec in main.sections:
        try:
            if sec.memsize <= 0 or sec.is_executable:
                continue
            size = sec.filesize if getattr(sec, "filesize", 0) else 0
            if size <= 0:
                continue
            name = (sec.name or "").strip().lower()
            candidates.append((name in _STRING_SECTIONS, sec, min(size, 4 * 1024 * 1024)))
        except Exception:
            continue
    # Preferred sections first; fall back to all readable data sections if none match.
    selected = [(sec, size) for ok, sec, size in candidates if ok]
    if not selected:
        selected = [(sec, size) for _, sec, size in candidates]
    for sec, size in selected:
        try:
            data = bytes(project.loader.memory.load(sec.vaddr, size))
        except Exception:
            continue
        for m in re.finditer(rb"[\x20-\x7e]{2,}", data):
            raw = m.group(0)
            if len(raw) < 4:
                # Short runs are kept only when they are 2-3 uppercase letters (e.g. "OK").
                if not (2 <= len(raw) <= 3 and all(65 <= c <= 90 for c in raw)):
                    continue
            elif not any(65 <= c <= 90 or 97 <= c <= 122 for c in raw):
                continue  # skip punctuation/hex noise
            text = raw.decode("ascii", "replace")
            addr = sec.vaddr + m.start()
            length = len(raw)
            if len(text) > 240:
                text = text[:240]
            key = (addr, text)
            if key in seen:
                continue
            seen.add(key)
            strings.append({"addr": addr, "length": length, "text": text})
            if len(strings) >= limit * 4:
                break
        if len(strings) >= limit * 4:
            break
    strings.sort(key=lambda s: s["addr"])
    return strings[:limit]


def _scan_symbols(project, limit=400):
    symbols = []
    try:
        main = project.loader.main_object
        for sym in main.symbols:
            name = getattr(sym, "name", "") or ""
            if not name:
                continue
            try:
                addr = int(sym.rebased_addr)
            except Exception:
                addr = 0
            stype = "other"
            tname = str(getattr(sym, "type", "")).upper()
            if "FUNCTION" in tname:
                stype = "function"
            elif "OBJECT" in tname:
                stype = "object"
            symbols.append({
                "name": name,
                "addr": addr,
                "type": stype,
                "import": bool(getattr(sym, "is_import", False)),
            })
    except Exception:
        pass
    symbols.sort(key=lambda s: (s["addr"], s["name"]))
    return symbols[:limit]


def load_path(path, display_name=None):
    """Load a binary from the Pyodide filesystem with angr.Project."""
    global STATE
    t0 = time.time()
    path = str(path)
    if not os.path.isfile(path):
        raise FileNotFoundError("binary not found in the virtual filesystem: %s" % path)
    raw = open(path, "rb").read()
    _progress("project", "Loading %s with cle / angr.Project…" % (display_name or os.path.basename(path)))
    project = angr.Project(path, auto_load_libs=False)
    arch = project.arch
    main = project.loader.main_object

    sections = []
    for sec in main.sections:
        sections.append({
            "name": sec.name or "(unnamed)",
            "addr": int(sec.vaddr),
            "size": int(sec.memsize),
            "file_size": int(getattr(sec, "filesize", 0) or 0),
            "flags": ("r" if sec.is_readable else "-") + ("w" if sec.is_writable else "-") + ("x" if sec.is_executable else "-"),
        })

    objects = []
    try:
        for obj in project.loader.all_objects:
            if obj is project.loader.extern_object:
                continue
            objects.append({
                "name": getattr(obj, "binary_basename", None) or os.path.basename(getattr(obj, "binary", "") or "?"),
                "arch": getattr(obj, "arch", arch).name,
                "base": int(getattr(obj, "mapped_base", 0) or 0),
                "entry": int(getattr(obj, "entry", 0) or 0),
                "is_main": obj is main,
            })
    except Exception:
        pass

    imports = []
    try:
        for name in main.imports:
            if name and name not in imports:
                imports.append(name)
    except Exception:
        pass
    imports.sort()

    symbols = _scan_symbols(project)
    strings = _scan_strings(project)
    strings_by_addr = {}
    for s in strings:
        strings_by_addr.setdefault(s["addr"], s["text"])

    symbols_by_addr = {}
    for s in symbols:
        if s["addr"]:
            symbols_by_addr.setdefault(s["addr"], s["name"])
    for f in project.loader.main_object.symbols:
        try:
            if getattr(f, "name", "") and int(f.rebased_addr) and "FUNCTION" in str(f.type).upper():
                symbols_by_addr.setdefault(int(f.rebased_addr), f.name)
        except Exception:
            pass

    try:
        cs = project.arch.capstone
        cs.detail = True
    except Exception:
        cs = None

    STATE.update({
        "project": project,
        "cfg": None,
        "path": path,
        "filename": display_name or os.path.basename(path),
        "functions": {},
        "callgraph": None,
        "strings": strings,
        "strings_by_addr": strings_by_addr,
        "symbols_by_addr": symbols_by_addr,
        "cs": cs,
        "load_time": round(time.time() - t0, 3),
        "cfg_time": 0.0,
    })
    CONSOLE_NS.clear()
    CONSOLE_NS.update({"angr": angr, "claripy": claripy, "p": project, "proj": project, "cfg": None})

    info = {
        "filename": STATE["filename"],
        "size": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "arch": arch.name,
        "arch_family": _arch_mapping().get(arch.name, arch.name.lower()),
        "bits": int(arch.bits),
        "endian": "little" if str(arch.memory_endness).upper().endswith("LE") else "big",
        "entry": int(project.entry),
        "base": int(getattr(main, "mapped_base", 0) or 0),
        "pic": bool(getattr(main, "pic", False)),
        "os": str(getattr(main, "os", "")),
        "objects": objects,
        "sections": sections,
        "imports": imports[:200],
        "symbols": symbols,
        "strings": strings[:400],
        "string_count": len(strings),
        "elapsed": STATE["load_time"],
    }
    return json.dumps(info)


def _function_call_edges(callgraph, addr):
    callers, callees = [], []
    try:
        callers = sorted(int(x) for x in callgraph.predecessors(addr))
    except Exception:
        pass
    try:
        callees = sorted(int(x) for x in callgraph.successors(addr))
    except Exception:
        pass
    return callers, callees


def run_cfg(normalize=True):
    """Run CFGFast on the loaded project and return functions, call graph and stats."""
    project = STATE["project"]
    if project is None:
        raise RuntimeError("No binary loaded yet")
    t0 = time.time()
    _progress("cfg", "Running CFGFast (normalize=%s) on %s…" % (normalize, STATE["filename"]))
    cfg = project.analyses.CFGFast(normalize=normalize)
    elapsed = round(time.time() - t0, 3)
    STATE["cfg"] = cfg
    functions = cfg.kb.functions
    STATE["functions"] = functions
    CONSOLE_NS.update({"p": project, "proj": project, "cfg": cfg})
    callgraph = functions.callgraph

    func_list = []
    for addr in sorted(functions.keys()):
        func = functions[addr]
        if str(func.name).startswith("Unresolvable"):
            continue  # unresolved jump/call targets are extern stubs, not code
        try:
            size = int(func.size)
        except Exception:
            size = 0
        try:
            blocks = len(list(func.blocks))
        except Exception:
            blocks = 0
        callers, callees = _function_call_edges(callgraph, addr)
        func_list.append({
            "addr": int(addr),
            "name": func.name,
            "size": size,
            "blocks": blocks,
            "callers": callers,
            "callees": callees,
            "is_simprocedure": bool(getattr(func, "is_simprocedure", False)),
            "is_plt": bool(getattr(func, "is_plt", False)),
            "is_library": bool(getattr(func, "is_library", False)),
            "normalized": bool(getattr(func, "normalized", False)),
        })

    # Call graph for the interactive view: keep all functions for small binaries,
    # otherwise keep up to 350 "real" (non-PLT/simprocedure) functions, preferring
    # well-connected ones.
    node_addrs = []
    try:
        node_addrs = []
        for n in callgraph.nodes:
            if n not in functions:
                continue
            if str(functions[n].name).startswith("Unresolvable"):
                continue
            node_addrs.append(int(n))
    except Exception:
        pass
    if len(node_addrs) > 350:
        real = [a for a in node_addrs if not (functions[a].is_plt or functions[a].is_simprocedure)]
        real.sort(key=lambda a: -(callgraph.in_degree(a) + callgraph.out_degree(a)))
        node_addrs = real[:350]
    node_addrs.sort()
    node_set = set(node_addrs)
    cg_nodes = []
    for a in node_addrs:
        f = functions[a]
        cg_nodes.append({
            "addr": a,
            "name": f.name,
            "size": int(getattr(f, "size", 0) or 0),
            "library": bool(getattr(f, "is_simprocedure", False) or getattr(f, "is_plt", False) or getattr(f, "is_library", False)),
        })
    cg_edges = []
    seen_edges = set()
    try:
        for edge in callgraph.edges:
            # callgraph is a MultiDiGraph: iterating .edges yields (u, v, key)
            u, v = int(edge[0]), int(edge[1])
            if u in node_set and v in node_set and (u, v) not in seen_edges and u != v:
                seen_edges.add((u, v))
                cg_edges.append([u, v])
    except Exception:
        pass

    STATE["callgraph"] = {"nodes": cg_nodes, "edges": cg_edges, "total_nodes": len(functions)}

    _progress("cfg", "CFGFast finished: %d functions, %d call edges (%ss)" % (len(func_list), len(cg_edges), elapsed))
    result = {
        "functions": func_list,
        "callgraph": STATE["callgraph"],
        "strings": STATE["strings"][:400],
        "string_count": len(STATE["strings"]),
        "stats": {
            "functions": len(func_list),
            "call_edges": len(cg_edges),
            "blocks": sum(f["blocks"] for f in func_list),
            "strings": len(STATE["strings"]),
            "elapsed": elapsed,
            "graph_truncated": len(cg_nodes) < len(func_list),
        },
        "elapsed": elapsed,
    }
    return json.dumps(result)


def _decode_ref(insn, cs, arch_bits, func_addrs, strings_by_addr, block_addrs):
    """Find a string / function / local-block reference in an instruction's operands."""
    mask = (1 << arch_bits) - 1
    targets = []
    try:
        operands = list(insn.operands)
    except Exception:
        operands = []
    for op in operands:
        try:
            if op.type == capstone.CS_OP_IMM:
                targets.append(int(op.imm) & mask)
            elif op.type == capstone.CS_OP_MEM and getattr(op.mem, "base", 0):
                reg_name = cs.reg_name(op.mem.base) if cs is not None else ""
                if reg_name in ("rip", "eip"):
                    targets.append((insn.address + insn.size + int(op.mem.disp)) & mask)
        except Exception:
            continue
    for target in targets:
        if target in strings_by_addr:
            return {
                "type": "string",
                "addr": target,
                "label": '"%s"' % strings_by_addr[target],
            }
        if target in func_addrs:
            return {"type": "function", "addr": target, "label": func_addrs[target]}
        if target in block_addrs:
            return {"type": "local", "addr": target, "label": "loc_0x%x" % target}
    return None


def get_function(addr):
    """Disassemble one function (all of its basic blocks) with Capstone and annotate refs."""
    project = STATE["project"]
    cfg = STATE["cfg"]
    if project is None:
        raise RuntimeError("No binary loaded yet")
    if cfg is None:
        raise RuntimeError("CFG has not been computed yet")
    functions = STATE["functions"]
    addr = int(addr)
    if addr not in functions:
        raise ValueError("Unknown function address 0x%x" % addr)
    func = functions[addr]
    t0 = time.time()
    cs = STATE["cs"]
    arch_bits = int(project.arch.bits)
    func_addrs = {int(a): functions[a].name for a in functions}
    strings_by_addr = STATE["strings_by_addr"]
    mask = (1 << arch_bits) - 1

    try:
        blocks_sorted = sorted(list(func.blocks), key=lambda b: b.addr)
    except Exception:
        blocks_sorted = []
    block_addrs = {int(b.addr) for b in blocks_sorted}
    blocks_out = []
    all_insns = []
    limit = 4000
    try:
        block_iter = blocks_sorted
        for block in block_iter:
            baddr = int(block.addr)
            bsize = int(block.size)
            data = None
            try:
                data = bytes(project.loader.memory.load(baddr, bsize))
            except Exception:
                data = getattr(block, "bytes", None)
            insns = []
            if data is not None and cs is not None:
                try:
                    decoded = list(cs.disasm(data, baddr))
                except Exception:
                    decoded = []
                if decoded:
                    for insn in decoded:
                        ref = _decode_ref(insn, cs, arch_bits, func_addrs, strings_by_addr, block_addrs)
                        comment = ref["label"] if ref else ""
                        insns.append({
                            "addr": int(insn.address),
                            "size": int(insn.size),
                            "bytes": bytes(insn.bytes).hex(),
                            "mnemonic": insn.mnemonic,
                            "op_str": insn.op_str,
                            "comment": comment,
                            "ref": ref,
                        })
                else:
                    for insn in list(getattr(block, "capstone", None).insns if getattr(block, "capstone", None) else []):
                        insns.append({
                            "addr": int(insn.address),
                            "size": int(insn.size),
                            "bytes": bytes(insn.bytes).hex(),
                            "mnemonic": insn.mnemonic,
                            "op_str": insn.op_str,
                            "comment": "",
                            "ref": None,
                        })
            if len(all_insns) + len(insns) > limit:
                insns = insns[: max(0, limit - len(all_insns))]
            blocks_out.append({"addr": baddr, "size": bsize, "insns": insns})
            all_insns.extend(insns)
            if len(all_insns) >= limit:
                break
    except Exception as exc:
        raise RuntimeError("disassembly failed: %s" % exc)

    func_info = {
        "addr": addr,
        "name": func.name,
        "size": int(getattr(func, "size", 0) or 0),
        "blocks": len(blocks_sorted),
        "normalized": bool(getattr(func, "normalized", False)),
        "is_simprocedure": bool(getattr(func, "is_simprocedure", False)),
        "is_plt": bool(getattr(func, "is_plt", False)),
    }
    return json.dumps({
        "function": func_info,
        "blocks": blocks_out,
        "insn_count": len(all_insns),
        "truncated": len(all_insns) >= limit,
        "elapsed": round(time.time() - t0, 3),
    })


def get_hex(addr, length=256):
    """Hex dump of virtual memory (missing bytes are returned as None)."""
    project = STATE["project"]
    if project is None:
        raise RuntimeError("No binary loaded yet")
    addr = int(addr) & 0xFFFFFFFFFFFFFFFF
    length = max(1, min(int(length), 1024))
    out = []
    remaining = length
    cursor = addr
    while remaining > 0:
        chunk = min(16, remaining)
        try:
            data = bytes(project.loader.memory.load(cursor, chunk))
            if len(data) < chunk:
                data += b"\x00" * (chunk - len(data))
            out.extend(data)
        except Exception:
            out.extend([None] * chunk)
        cursor += chunk
        remaining -= chunk
    return json.dumps({"addr": addr, "length": length, "bytes": out})


def _highlight_hint(text):
    """Small helper so the UI can show which crackme-style checksum the solution satisfies."""
    return text


def decompile_func(addr):
    """Decompile one function with angr's AIL decompiler (requires a normalized function)."""
    project = STATE["project"]
    cfg = STATE["cfg"]
    if project is None:
        raise RuntimeError("No binary loaded yet")
    if cfg is None:
        raise RuntimeError("CFG has not been computed yet")
    functions = STATE["functions"]
    addr = int(addr)
    if addr not in functions:
        raise ValueError("Unknown function address 0x%x" % addr)
    func = functions[addr]
    if getattr(func, "is_simprocedure", False) or getattr(func, "is_plt", False):
        raise RuntimeError("%s is a library/PLT stub (%s); there is no function body to decompile" % (func.name, "simprocedure" if getattr(func, "is_simprocedure", False) else "PLT stub"))
    t0 = time.time()
    _progress("decompile", "Decompiling %s at 0x%x…" % (func.name, addr))
    if not getattr(func, "normalized", False):
        try:
            func.normalize()
        except Exception:
            pass
    try:
        dec = project.analyses.Decompiler(func, cfg=cfg)
    except Exception as exc:
        raise RuntimeError("decompiler: %s" % exc)
    text = dec.codegen.text if getattr(dec, "codegen", None) is not None else ""
    elapsed = round(time.time() - t0, 3)
    _progress("decompile", "Decompiled %s (%d characters in %ss)" % (func.name, len(text), elapsed))
    return json.dumps({
        "addr": addr,
        "name": func.name,
        "text": text,
        "elapsed": elapsed,
        "lines": len(text.splitlines()),
    })


def symexec_func(addr=None, arg_bytes=8, nonzero=True, printable=False, max_steps=80, name_hint=None):
    """Symbolically execute a function with a symbolic argument buffer.

    Sets up ``call_state(func, BUF, ret_addr=RET)`` with ``arg = BVS('arg', 8*n)``
    stored at BUF plus a NUL terminator.  Optionally restricts every byte to
    printable ASCII (0x20-0x7e) and/or requires bytes to be non-zero.  Steps
    until a state returns to RET, then solves for a buffer that makes the
    return value (eax) non-zero.
    """
    project = STATE["project"]
    if project is None:
        raise RuntimeError("No binary loaded yet")
    cfg = STATE["cfg"]
    if cfg is None:
        raise RuntimeError("CFG has not been computed yet")
    functions = STATE["functions"]
    arch = project.arch
    if arch.name not in ("AMD64", "X86"):
        raise RuntimeError("Symbolic execution demo currently supports x86 and x86-64 functions (this binary is %s); use the Python console for other architectures" % arch.name)
    arg_bytes = max(1, min(int(arg_bytes), 64))
    max_steps = max(1, min(int(max_steps), 500))

    func = None
    if addr is not None:
        func = functions.get(int(addr))
    if func is None and name_hint:
        try:
            sym = project.loader.find_symbol(name_hint)
            if sym is not None:
                cand = functions.get(int(sym.rebased_addr))
                if cand is not None:
                    func = cand
        except Exception:
            func = None
    if func is None:
        raise ValueError("Could not find a function to symbolically execute")

    RET = 0x40000000
    BUF = 0x50000000
    t0 = time.time()
    _progress("symexec", "Building symbolic state for %s (%d symbolic bytes)…" % (func.name, arg_bytes))
    arg = claripy.BVS("arg", 8 * arg_bytes)
    state = project.factory.call_state(int(func.addr), BUF, ret_addr=RET)
    state.memory.store(BUF, arg)
    state.memory.store(BUF + arg_bytes, claripy.BVV(0, 8))
    constraints_desc = []
    if printable:
        constraints_desc.append("printable ASCII")
    if nonzero:
        constraints_desc.append("non-zero bytes")
    for i in range(arg_bytes):
        b = arg.get_byte(i)
        if printable:
            state.solver.add(b >= 0x20, b <= 0x7E)
        if nonzero:
            state.solver.add(b != 0)
    _progress("symexec", "Added constraints: %s (per byte)" % (", ".join(constraints_desc) if constraints_desc else "none"))

    simgr = project.factory.simulation_manager(state)
    steps = 0
    found = []
    timed_out = False
    while simgr.active and steps < max_steps:
        simgr.step()
        steps += 1
        hits = [s for s in simgr.active if s.addr == RET]
        if hits:
            try:
                simgr.move(from_stash="active", to_stash="found", filter_func=lambda s: s.addr == RET)
            except Exception:
                pass
            found = list(simgr.found)
            break
        if steps % 10 == 0:
            _progress("symexec", "step %d: %d active state(s)…" % (steps, len(simgr.active)))
    if not found:
        try:
            found = [s for s in simgr.active if s.addr == RET]
        except Exception:
            found = []
    if not found:
        message = "No state reached the return address within %d steps (%d active, %d errored)" % (steps, len(simgr.active), len(simgr.errored))
        result = {
            "found": False,
            "message": message,
            "steps": steps,
            "active": len(simgr.active),
            "errored": len(simgr.errored),
            "function": {"addr": int(func.addr), "name": func.name},
            "arg_bytes": arg_bytes,
            "printable": bool(printable),
            "nonzero": bool(nonzero),
            "elapsed": round(time.time() - t0, 3),
        }
        _progress("symexec", message)
        return json.dumps(result)

    ret_reg_name = "eax"
    solution = None
    ret_value = None
    sat_count = 0
    for st in found:
        try:
            ret_expr = st.regs.eax
            constraints = [ret_expr != 0]
            if st.solver.satisfiable(extra_constraints=constraints):
                sat_count += 1
                if solution is None:
                    solution = st.solver.eval(arg, extra_constraints=constraints, cast_to=bytes)
                    ret_value = int(st.solver.eval(ret_expr, extra_constraints=constraints))
        except Exception:
            continue
    elapsed = round(time.time() - t0, 3)
    result = {
        "found": True,
        "sat_return_states": sat_count,
        "found_states": len(found),
        "steps": steps,
        "active": len(simgr.active),
        "deadended": len(simgr.deadended),
        "errored": len(simgr.errored),
        "function": {"addr": int(func.addr), "name": func.name},
        "arg_bytes": arg_bytes,
        "printable": bool(printable),
        "nonzero": bool(nonzero),
        "return_reg": ret_reg_name,
        "ret_value": ret_value,
        "solution_hex": solution.hex() if solution is not None else None,
        "solution_ascii": "".join(chr(b) if 32 <= b < 127 else "." for b in solution) if solution is not None else None,
        "elapsed": elapsed,
    }
    if solution is None:
        result["message"] = "States reached the return address, but none can return a non-zero value with the current constraints"
    else:
        kind = "printable " if printable else ""
        result["message"] = "Found %d %ssymbolic bytes for which %s returns non-zero (%s=%d)" % (arg_bytes, kind, func.name, ret_reg_name, ret_value)
    _progress("symexec", result["message"])
    return json.dumps(result)


def run_python(code):
    """Execute a snippet in the shared angr namespace (used by the Python console)."""
    global CONSOLE_NS
    code = str(code)
    project = STATE["project"]
    cfg = STATE["cfg"]
    if project is not None:
        CONSOLE_NS["p"] = project
        CONSOLE_NS["proj"] = project
        CONSOLE_NS["cfg"] = cfg
    CONSOLE_NS.setdefault("angr", angr)
    CONSOLE_NS.setdefault("claripy", claripy)
    out = io.StringIO()
    err = io.StringIO()
    ok = True
    t0 = time.time()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        try:
            tree = ast.parse(code, "<console>", "exec")
            last_expr = None
            if tree.body and isinstance(tree.body[-1], ast.Expr):
                last_expr = ast.Expression(tree.body.pop().value)
            if tree.body:
                exec(compile(tree, "<console>", "exec"), CONSOLE_NS)
            if last_expr is not None:
                value = eval(compile(last_expr, "<console>", "eval"), CONSOLE_NS)
                if value is not None:
                    print(repr(value))
        except SystemExit as exc:
            print("SystemExit: %s" % exc)
        except Exception:
            ok = False
            traceback.print_exc(file=err)
    stdout = out.getvalue()
    stderr = err.getvalue()
    return json.dumps({
        "ok": ok,
        "stdout": stdout,
        "stderr": stderr,
        "elapsed": round(time.time() - t0, 3),
    })


def get_state_info():
    """Current state summary (used by the UI status bar)."""
    project = STATE["project"]
    if project is None:
        return json.dumps({"loaded": False})
    return json.dumps({
        "loaded": True,
        "filename": STATE["filename"],
        "arch": project.arch.name,
        "bits": int(project.arch.bits),
        "entry": int(project.entry),
        "functions": len(STATE["functions"]),
        "cfg_ready": STATE["cfg"] is not None,
    })
