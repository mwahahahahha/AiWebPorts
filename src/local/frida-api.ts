/* eslint-disable @typescript-eslint/no-explicit-any */
// A Frida scripting runtime for the Browser Lab. Scripts are compiled as
// ordinary JavaScript functions whose scope exposes Frida-compatible globals
// backed by a LabTarget's virtual memory, modules and hooks.
import type { LabTarget, HookCallbacks, StalkerEvents } from "./target";
import type { LabModule, LabSymbol } from "./target";
import { NativePointer, UInt64, Int64, normalizeBigInt, type PointerLike } from "./pointer";
import { PAGE_SIZE, hex } from "./memory";
import { createJavaApi, removeJavaHooks, withJavaOwner } from "./java-bridge";

export interface ScriptHost {
  target: LabTarget;
  owner: string;
  send(payload: unknown): void;
  log(level: string, text: string): void;
  reportError(error: unknown): void;
}

export interface ScriptRuntime {
  run(source: string): void;
  /** Evaluate a single REPL expression; throws on syntax/runtime errors. */
  evaluate(expression: string): unknown;
  setReplVar(name: string, value: unknown): void;
  resetReplVars(): void;
  unload(): void;
  invokeRpc(name: string, args: unknown[]): unknown;
  deliverPost(message: unknown): boolean;
  isAlive(): boolean;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function formatLogArg(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  if (typeof value === "function") return `[Function ${value.name || "anonymous"}]`;
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
  if (value instanceof NativePointer) return value.toString();
  try {
    return JSON.stringify(value, null, 0) ?? String(value);
  } catch {
    return String(value);
  }
}

function globMatch(pattern: string, text: string): boolean {
  let re = "^";
  for (const ch of pattern) {
    if (ch === "*") re += ".*";
    else if (ch === "?") re += ".";
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  re += "$";
  try {
    return new RegExp(re).test(text);
  } catch {
    return pattern === text;
  }
}

interface ParsedPattern {
  tokens: Array<{ value: number; mask: number }>;
}

function parseScanPattern(pattern: string): ParsedPattern {
  const tokens: Array<{ value: number; mask: number }> = [];
  const parts = pattern.trim().split(/\s+/).filter(Boolean);
  for (const part of parts) {
    if (part.length === 1 && part === "?") {
      tokens.push({ value: 0, mask: 0 });
      continue;
    }
    if (part.length !== 2) {
      if (/^[0-9a-fA-F?]{2,}$/.test(part) && part.length % 2 === 0) {
        for (let i = 0; i < part.length; i += 2) {
          const pair = part.slice(i, i + 2);
          if (pair === "??") tokens.push({ value: 0, mask: 0 });
          else if (pair[0] === "?") tokens.push({ value: parseInt(pair[1], 16), mask: 0x0f });
          else if (pair[1] === "?") tokens.push({ value: parseInt(pair[0], 16) << 4, mask: 0xf0 });
          else tokens.push({ value: parseInt(pair, 16), mask: 0xff });
        }
        continue;
      }
      throw new Error(`invalid match pattern near '${part}'`);
    }
    const hi = part[0] === "?" ? -1 : parseInt(part[0], 16);
    const lo = part[1] === "?" ? -1 : parseInt(part[1], 16);
    if (Number.isNaN(hi) || Number.isNaN(lo)) throw new Error(`invalid match pattern near '${part}'`);
    const hiV = hi < 0 ? 0 : hi;
    const loV = lo < 0 ? 0 : lo;
    tokens.push({ value: (hiV << 4) | loV, mask: (hi < 0 ? 0 : 0xf0) | (lo < 0 ? 0 : 0x0f) });
  }
  if (tokens.length === 0) throw new Error("invalid empty match pattern");
  return { tokens };
}

function scanMemory(target: LabTarget, address: bigint, size: number, pattern: string): Array<{ address: bigint; size: number }> {
  const parsed = parseScanPattern(pattern);
  const bytes = target.memory.read(address, size);
  const out: Array<{ address: bigint; size: number }> = [];
  const n = parsed.tokens.length;
  const limit = bytes.length - n;
  outer: for (let i = 0; i <= limit; i++) {
    for (let j = 0; j < n; j++) {
      const tok = parsed.tokens[j];
      if ((bytes[i + j] & tok.mask) !== tok.value) continue outer;
    }
    out.push({ address: address + BigInt(i), size: n });
  }
  return out;
}

function formatHexdump(address: bigint | null, bytes: Uint8Array, options: { offset?: number; length?: number; header?: boolean; ansi?: boolean } = {}): string {
  const start = options.offset ?? 0;
  const len = Math.min(options.length ?? 256, bytes.length - start);
  const lines: string[] = [];
  if (options.header !== false) {
    lines.push("           0  1  2  3  4  5  6  7  8  9  A  B  C  D  E  F  0123456789ABCDEF");
  }
  for (let off = 0; off < len; off += 16) {
    const row = bytes.subarray(start + off, start + off + 16);
    const hexPart = Array.from(row, (b) => b.toString(16).padStart(2, "0")).join(" ").padEnd(47, " ");
    let ascii = "";
    for (const b of row) ascii += b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : ".";
    const prefix = address === null ? " ".repeat(18) : (address + BigInt(start + off)).toString(16).padStart(18, "0");
    lines.push(`${prefix}  ${hexPart}  ${ascii}`);
  }
  return lines.join("\n");
}

export function createScriptRuntime(host: ScriptHost): ScriptRuntime {
  const { target, owner } = host;
  let alive = true;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();
  const recvHandlers: Array<{ type: string | null; cb: (message: unknown) => void }> = [];
  const stalkerSubs = new Set<number>();
  let stalkerTimer: ReturnType<typeof setInterval> | null = null;
  let unloaded = false;

  const makePtr = (value?: unknown): NativePointer => {
    if (value instanceof NativePointer) return value;
    if (value instanceof UInt64 || value instanceof Int64) return new NativePointer(value.value, target.memory);
    return new NativePointer(value as PointerLike | undefined, target.memory);
  };

  const reportAsyncError = (err: unknown) => {
    if (alive) host.reportError(err);
  };

  const wrapTimer = (fn: unknown, delay: unknown, args: unknown[], repeat: boolean): unknown => {
    if (typeof fn !== "function") throw new Error("timer callback must be a function");
    const ms = Number(delay) || 0;
    const run = () => {
      if (!alive) return;
      try {
        (fn as (...a: unknown[]) => void)(...args);
      } catch (err) {
        reportAsyncError(err);
      }
    };
    if (repeat) {
      const handle = setInterval(run, ms);
      intervals.add(handle);
      return handle;
    }
    const handle = setTimeout(() => {
      timers.delete(handle);
      run();
    }, ms);
    timers.add(handle);
    return handle;
  };

  const scope: Record<string, unknown> = {};
  const replVars: Record<string, unknown> = {};
  let replScope: Record<string, unknown> | null = null;

  // ---- Native value helpers -------------------------------------------------
  const NativePointerCtor = function (this: unknown, value?: unknown) {
    return makePtr(value);
  };

  const NativeCallback = function (
    this: unknown,
    fn: (...a: unknown[]) => unknown,
    retType: string,
    argTypes: string[],
  ) {
    return { __nativeCallback: true, fn, retType, argTypes };
  };

  const NativeFunction = function (
    this: unknown,
    address: PointerLike,
    retType: string,
    argTypes: string[] = [],
  ): (...args: unknown[]) => unknown {
    const addrBig = normalizeBigInt(makePtr(address) as PointerLike);
    const fn = (...rawArgs: unknown[]): unknown => {
      const args = argTypes.map((type, i) => {
        const raw = rawArgs[i];
        if (typeof raw === "string") {
          if (type === "pointer" || type === "size_t") return target.memory.allocUtf8(raw);
          const n = Number(raw);
          return Number.isFinite(n) ? BigInt.asUintN(64, BigInt(Math.trunc(n))) : 0n;
        }
        if (raw === undefined || raw === null) return 0n;
        if (raw instanceof UInt64 || raw instanceof Int64) return raw.value;
        if (typeof raw === "boolean") return raw ? 1n : 0n;
        if (typeof raw === "number") return BigInt.asUintN(64, BigInt(Math.trunc(raw)));
        return normalizeBigInt(raw as PointerLike);
      });
      const ret = target.callExport(null, addrBig, args, { threadId: target.pid });
      switch (retType) {
        case "void":
          return undefined;
        case "pointer":
          return makePtr(ret);
        case "int":
        case "int32":
        case "int8":
        case "int16":
        case "char":
          return Number(BigInt.asIntN(32, ret));
        case "uint":
        case "uint32":
        case "uint8":
        case "uint16":
        case "uchar":
        case "bool":
          return Number(BigInt.asUintN(32, ret));
        case "long":
        case "int64":
        case "ssize_t":
        case "ptrdiff_t":
          return new Int64(ret);
        case "ulong":
        case "uint64":
        case "size_t":
          return new UInt64(ret);
        case "float":
        case "double":
          return Number(BigInt.asIntN(32, ret));
        default:
          if (retType.includes("*")) return makePtr(ret);
          return Number(BigInt.asIntN(32, ret));
      }
    };
    return fn;
  };

  function hexdump(value: unknown, options: { offset?: number; length?: number; header?: boolean; ansi?: boolean } = {}): string {
    if (value instanceof ArrayBuffer) {
      return formatHexdump(null, new Uint8Array(value), options);
    }
    if (ArrayBuffer.isView(value)) {
      return formatHexdump(null, new Uint8Array(value.buffer, value.byteOffset, value.byteLength), options);
    }
    const p = makePtr(value);
    const size = Math.min(options.length ?? 256, 256);
    try {
      return formatHexdump(p.value, target.memory.read(p.value, size), { ...options, length: size });
    } catch {
      return "(unreadable)";
    }
  }

  // ---- Process --------------------------------------------------------------
  function platformName(): string {
    if (target.platform === "windows") return "windows";
    if (target.platform === "darwin") return "darwin";
    return "linux";
  }

  const Process = {
    id: target.pid,
    get arch() {
      return target.arch;
    },
    get platform() {
      return platformName();
    },
    pageSize: PAGE_SIZE,
    pointerSize: 8,
    codeSigningPolicy: "optional",
    isDebuggerAttached: () => false,
    get mainModule() {
      return makeModule(target.mainModule());
    },
    enumerateModules: () => target.modules.map(makeModule),
    findModuleByName: (name: string) => {
      const mod = findModule(name);
      return mod ? makeModule(mod) : null;
    },
    getModuleByName: (name: string) => {
      const mod = findModule(name);
      if (!mod) throw new Error(`unable to find module '${name}'`);
      return makeModule(mod);
    },
    findModuleByAddress: (address: PointerLike) => {
      const mod = target.moduleByAddress(normalizeBigInt(makePtr(address) as PointerLike));
      return mod ? makeModule(mod) : null;
    },
    getModuleByAddress: (address: PointerLike) => {
      const mod = target.moduleByAddress(normalizeBigInt(makePtr(address) as PointerLike));
      if (!mod) throw new Error(`unable to find module containing ${hex(normalizeBigInt(makePtr(address) as PointerLike))}`);
      return makeModule(mod);
    },
    enumerateRanges: (spec: string | { protection?: string; coalesce?: boolean } = "---") => {
      const protection = typeof spec === "string" ? spec : spec?.protection ?? "---";
      const out: Array<Record<string, unknown>> = [];
      for (const r of target.memory.regions) {
        if (!matchesProtection(r.protection, protection)) continue;
        const entry: Record<string, unknown> = {
          base: makePtr(r.base),
          size: r.size,
          protection: r.protection,
        };
        if (r.file) entry.file = { path: r.file.path, offset: r.file.offset };
        out.push(entry);
      }
      return out;
    },
    findRangeByAddress: (address: PointerLike) => {
      const r = target.memory.regionAt(normalizeBigInt(makePtr(address) as PointerLike));
      return r ? rangeToObject(r) : null;
    },
    getRangeByAddress: (address: PointerLike) => {
      const r = target.memory.regionAt(normalizeBigInt(makePtr(address) as PointerLike));
      if (!r) throw new Error("unable to find range containing address");
      return rangeToObject(r);
    },
    enumerateThreads: () =>
      target.threads.map((t) => ({
        id: t.id,
        name: t.name,
        state: t.state,
        context: threadContext(t.pc, t.sp),
      })),
    findThreadById: (id: number) => {
      const t = target.threads.find((x) => x.id === id);
      return t ? { id: t.id, name: t.name, state: t.state, context: threadContext(t.pc, t.sp) } : null;
    },
    getCurrentThreadId: () => target.pid,
    enumerateMallocRanges: () => [],
  };

  function rangeToObject(r: { base: bigint; size: number; protection: string; file?: { path: string; offset: number } }): Record<string, unknown> {
    const entry: Record<string, unknown> = { base: makePtr(r.base), size: r.size, protection: r.protection };
    if (r.file) entry.file = { path: r.file.path, offset: r.file.offset };
    return entry;
  }

  function matchesProtection(actual: string, spec: string): boolean {
    if (!spec || spec === "---") return true;
    if (actual.length < 3 || spec.length < 3) return actual === spec;
    for (let i = 0; i < 3; i++) {
      if (spec[i] !== "-" && spec[i] !== actual[i]) return false;
    }
    return true;
  }

  function threadContext(pc: bigint, sp: bigint): Record<string, unknown> {
    const ctx = target.makeContext(target.pid, pc, sp);
    return ctx as unknown as Record<string, unknown>;
  }

  function findModule(name: string): LabModule | undefined {
    const exact = target.modules.find((m) => m.name === name || m.path === name);
    if (exact) return exact;
    const lower = name.toLowerCase();
    const ci = target.modules.find((m) => m.name.toLowerCase() === lower || m.path.toLowerCase() === lower);
    if (ci) return ci;
    // Also accept partial path suffix (e.g. "libc.so" vs "libc.so.6").
    return target.modules.find((m) => {
      const base = m.path.split(/[\\/]/).pop() ?? m.path;
      return base.toLowerCase() === lower;
    });
  }

  function makeModule(mod: LabModule): Record<string, unknown> {
    return {
      name: mod.name,
      base: makePtr(mod.base),
      size: mod.size,
      path: mod.path,
      enumerateExports: () =>
        mod.exports.map((e) => ({
          type: e.type,
          name: e.name,
          address: makePtr(e.address),
          isGlobal: true,
        })),
      enumerateImports: () =>
        mod.imports.map((i) => ({
          type: i.type,
          name: i.name,
          module: i.module,
          address: makePtr(i.address),
        })),
      enumerateSymbols: () =>
        mod.symbols.map((s) => ({
          name: s.name,
          address: makePtr(s.address),
          type: s.type,
          isGlobal: s.isGlobal,
          section: undefined,
        })),
      findExportByName: (name: string) => {
        const exp = mod.exports.find((e) => e.name === name);
        return exp ? makePtr(exp.address) : null;
      },
      getExportByName: (name: string) => {
        const exp = mod.exports.find((e) => e.name === name);
        if (!exp) throw new Error(`unable to find export '${name}' in module '${mod.name}'`);
        return makePtr(exp.address);
      },
      findSymbolByName: (name: string) => {
        const sym = mod.symbols.find((s) => s.name === name);
        return sym ? makePtr(sym.address) : null;
      },
      getSymbolByName: (name: string) => {
        const sym = mod.symbols.find((s) => s.name === name);
        if (!sym) throw new Error(`unable to find symbol '${name}' in module '${mod.name}'`);
        return makePtr(sym.address);
      },
    };
  }

  // ---- Module (static) ------------------------------------------------------
  const Module = {
    findGlobalExportByName: (name: string) => {
      const exp = target.globalExport(name);
      return exp ? makePtr(exp.address) : null;
    },
    getGlobalExportByName: (name: string) => {
      const exp = target.globalExport(name);
      if (!exp) throw new Error(`unable to find global export '${name}'`);
      return makePtr(exp.address);
    },
    findExportByName: (moduleName: string | null, exportName?: string) => {
      let modName = moduleName;
      let expName = exportName;
      if (expName === undefined) {
        expName = modName ?? "";
        modName = null;
        const exp = target.globalExport(expName);
        return exp ? makePtr(exp.address) : null;
      }
      if (modName === null || modName === undefined) {
        const exp = target.globalExport(expName);
        return exp ? makePtr(exp.address) : null;
      }
      const mod = findModule(modName);
      if (!mod) return null;
      const exp = mod.exports.find((e) => e.name === expName);
      return exp ? makePtr(exp.address) : null;
    },
    getExportByName: (moduleName: string | null, exportName?: string) => {
      const addr = Module.findExportByName(moduleName, exportName);
      if (!addr) throw new Error(`unable to find export '${exportName ?? moduleName}'`);
      return addr;
    },
    findBaseAddress: (name: string) => {
      const mod = findModule(name);
      return mod ? makePtr(mod.base) : null;
    },
    getBaseAddress: (name: string) => {
      const mod = findModule(name);
      if (!mod) throw new Error(`unable to find module '${name}'`);
      return makePtr(mod.base);
    },
    findSymbolByName: (moduleName: string | null, symbolName?: string) => {
      const symName = symbolName ?? moduleName ?? "";
      const mod = moduleName && symbolName !== undefined ? findModule(moduleName) : undefined;
      const sym = mod ? mod.symbols.find((s) => s.name === symName) : target.symbols.find((s) => s.name === symName);
      return sym ? makePtr(sym.address) : null;
    },
    getSymbolByName: (moduleName: string | null, symbolName?: string) => {
      const addr = Module.findSymbolByName(moduleName, symbolName);
      if (!addr) throw new Error(`unable to find symbol '${symbolName ?? moduleName}'`);
      return addr;
    },
    enumerateImports: () => [],
    enumerateExports: () => [],
    load: () => {
      throw new Error("Module.load is not supported by the Browser Lab");
    },
  };

  // ---- Memory ---------------------------------------------------------------
  const Memory = {
    alloc: (size: number) => makePtr(target.memory.alloc(Math.max(0, Math.trunc(Number(size)) || 0))),
    allocUtf8String: (text: string) => makePtr(target.memory.allocUtf8(String(text))),
    allocUtf16String: (text: string) => makePtr(target.memory.allocUtf16(String(text))),
    allocAnsiString: (text: string) => {
      const str = String(text);
      const addr = target.memory.alloc(str.length + 1, 1);
      const bytes = new Uint8Array(str.length + 1);
      for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i) & 0xff;
      target.memory.write(addr, bytes);
      return makePtr(addr);
    },
    copy: (dst: PointerLike, src: PointerLike, n: number) => {
      const data = target.memory.read(normalizeBigInt(makePtr(src) as PointerLike), n);
      target.memory.write(normalizeBigInt(makePtr(dst) as PointerLike), data);
    },
    move: (dst: PointerLike, src: PointerLike, n: number) => Memory.copy(dst, src, n),
    scanSync: (address: PointerLike, size: number, pattern: string) =>
      scanMemory(target, normalizeBigInt(makePtr(address) as PointerLike), size, pattern).map((m) => ({
        address: makePtr(m.address),
        size: m.size,
      })),
    scan: (
      address: PointerLike,
      size: number,
      pattern: string,
      callbacks: { onMatch?: (m: { address: NativePointer; size: number }) => void; onComplete?: () => void },
    ): void => {
      const base = normalizeBigInt(makePtr(address) as PointerLike);
      const handle = setTimeout(() => {
        try {
          const matches = scanMemory(target, base, size, pattern);
          for (const m of matches) {
            if (!alive) return;
            callbacks.onMatch?.({ address: makePtr(m.address), size: m.size });
          }
          callbacks.onComplete?.();
        } catch (err) {
          reportAsyncError(err);
          callbacks.onComplete?.();
        }
      }, 0);
      timers.add(handle);
    },
    protect: (address: PointerLike, _size: number, _protection: string) =>
      Boolean(target.memory.regionAt(normalizeBigInt(makePtr(address) as PointerLike))),
    readByteArray: (address: PointerLike, size: number) => makePtr(address).readByteArray(size),
    writeByteArray: (address: PointerLike, bytes: ArrayBuffer | ArrayBufferView | number[]) => {
      makePtr(address).writeByteArray(bytes);
    },
  };

  // ---- Interceptor ----------------------------------------------------------
  const hookIds = new Set<number>();
  const Interceptor = {
    attach: (targetAddr: PointerLike, callbacks: HookCallbacks) => {
      const addr = normalizeBigInt(makePtr(targetAddr) as PointerLike);
      if (addr === 0n) throw new Error("Interceptor.attach: invalid address 0x0");
      const record = target.addHook(owner, addr, callbacks ?? {});
      hookIds.add(record.id);
      return record.id;
    },
    detach: (id: number) => {
      hookIds.delete(id);
      target.removeHook(id);
    },
    detachAll: () => {
      for (const id of [...hookIds]) target.removeHook(id);
      hookIds.clear();
    },
    replace: (targetAddr: PointerLike, replacement: unknown) => {
      const addr = normalizeBigInt(makePtr(targetAddr) as PointerLike);
      const key = hex(addr);
      if (replacement && typeof replacement === "object" && "__nativeCallback" in (replacement as object)) {
        const cb = replacement as { fn: (args: bigint[]) => unknown };
        target.replacements.set(key, { owner, kind: "callback", fn: (args: bigint[]) => cb.fn(args) as bigint | number | void });
      } else if (replacement && typeof replacement === "function") {
        target.replacements.set(key, { owner, kind: "callback", fn: (args: bigint[]) => (replacement as (...a: unknown[]) => unknown)(...args.map((a) => makePtr(a))) as bigint | number | void });
      } else {
        target.replacements.set(key, { owner, kind: "redirect", target: normalizeBigInt(makePtr(replacement) as PointerLike) });
      }
    },
    revert: (targetAddr: PointerLike) => {
      const addr = normalizeBigInt(makePtr(targetAddr) as PointerLike);
      target.replacements.delete(hex(addr));
    },
    flush: () => undefined,
  };

  // ---- ApiResolver ----------------------------------------------------------
  class ApiResolver {
    kind: string;
    constructor(kind: string) {
      this.kind = kind;
    }
    enumerateMatches(query: string): Array<Record<string, unknown>> {
      if (this.kind === "objc") {
        // ObjC runtime is not simulated; use the exports resolver for symbol queries.
        return [];
      }
      if (this.kind === "debug-symbols") {
        const q = query.replace(/^.*:/, "");
        return target.symbols
          .filter((s) => globMatch(q, s.name))
          .map((s) => ({ name: s.name, address: makePtr(s.address), moduleName: target.moduleByAddress(s.address)?.name ?? null }));
      }
      if (this.kind !== "module") {
        throw new Error(`unsupported ApiResolver kind: ${this.kind}`);
      }
      let body = query;
      let mode: "exports" | "imports" = "exports";
      if (body.startsWith("exports:")) {
        mode = "exports";
        body = body.slice("exports:".length);
      } else if (body.startsWith("imports:")) {
        mode = "imports";
        body = body.slice("imports:".length);
      }
      let modulePat = "*";
      let symbolPat = body;
      const bang = body.indexOf("!");
      if (bang >= 0) {
        modulePat = body.slice(0, bang);
        symbolPat = body.slice(bang + 1);
      }
      const out: Array<Record<string, unknown>> = [];
      for (const mod of target.modules) {
        const modMatches = globMatch(modulePat, mod.name) || globMatch(modulePat, mod.path) || globMatch(modulePat, mod.path.split(/[\\/]/).pop() ?? "");
        if (!modMatches) continue;
        if (mode === "exports") {
          for (const exp of mod.exports) {
            if (globMatch(symbolPat, exp.name)) {
              out.push({ name: `${mod.name}!${exp.name}`, address: makePtr(exp.address), moduleName: mod.name });
            }
          }
        } else {
          for (const imp of mod.imports) {
            if (globMatch(symbolPat, imp.name)) {
              out.push({ name: `${mod.name}!${imp.name}`, address: makePtr(imp.address), moduleName: mod.name });
            }
          }
        }
      }
      return out;
    }
  }

  // ---- DebugSymbol & Thread -------------------------------------------------
  function debugSymbolAt(value: PointerLike): Record<string, unknown> {
    const addr = normalizeBigInt(makePtr(value) as PointerLike);
    const mod = target.moduleByAddress(addr);
    let sym: LabSymbol | undefined;
    if (mod) {
      for (const s of mod.symbols) {
        if (s.address > addr) break;
        if (s.address === addr) {
          sym = s;
        } else if (s.size !== undefined && addr < s.address + BigInt(s.size)) {
          sym = s;
        }
      }
    }
    const symbolName = sym ? sym.name : null;
    const moduleName = mod ? mod.name : null;
    return {
      address: makePtr(addr),
      name: symbolName,
      moduleName,
      fileName: null,
      lineNumber: null,
      toString: () => (symbolName ? `${moduleName}!${symbolName}` : makePtr(addr).toString()),
    };
  }

  const DebugSymbol = {
    fromAddress: (value: PointerLike) => debugSymbolAt(value),
    fromName: (name: string) => {
      const sym = target.symbols.find((s) => s.name === name);
      if (sym) return debugSymbolAt(sym.address);
      return { address: makePtr(0), name: null, moduleName: null, fileName: null, lineNumber: null, toString: () => name };
    },
    getFunctionByName: (name: string) => {
      const sym = target.symbols.find((s) => s.name === name);
      if (sym) return makePtr(sym.address);
      const exp = target.globalExport(name);
      if (exp) return makePtr(exp.address);
      throw new Error(`unable to find function with name '${name}'`);
    },
  };

  const Backtracer = { ACCURATE: 0, FUZZY: 1 };

  const Thread = {
    backtrace: (context: Record<string, unknown> | null | undefined, _backtracer?: number) => {
      const out: NativePointer[] = [];
      const pc = context?.pc ?? context?.rip;
      if (pc !== undefined) out.push(makePtr(pc));
      const mm = target.mainModule();
      out.push(makePtr(mm.base + 0x1240n));
      const start = target.exportByKey("libc.so.6", "__libc_start_main");
      out.push(makePtr(start ? start.address : mm.base + 0x1000n));
      return out;
    },
    sleep: (_seconds: number) => undefined,
    suspend: (_threadId: number) => undefined,
    resume: (_threadId: number) => undefined,
  };

  // ---- Stalker --------------------------------------------------------------
  const ensureStalkerTimer = () => {
    if (stalkerTimer) return;
    stalkerTimer = setInterval(() => {
      if (!alive) return;
      for (const id of [...stalkerSubs]) {
        try {
          target.flushStalker(id);
        } catch (err) {
          reportAsyncError(err);
        }
      }
    }, 100);
  };

  const Stalker = {
    follow: (threadIdOrOptions: number | Record<string, unknown>, maybeOptions?: Record<string, unknown>) => {
      let threadId = target.pid;
      let options: Record<string, unknown>;
      if (typeof threadIdOrOptions === "number") {
        threadId = threadIdOrOptions;
        options = maybeOptions ?? {};
      } else {
        options = threadIdOrOptions ?? {};
      }
      const rawEvents = (options.events as Record<string, boolean> | undefined) ?? { call: true };
      const events: StalkerEvents = {
        call: rawEvents.call !== false,
        ret: Boolean(rawEvents.ret),
        exec: Boolean(rawEvents.exec),
        block: Boolean(rawEvents.block),
        compile: Boolean(rawEvents.compile),
      };
      const sub = target.addStalker(owner, threadId, {
        events,
        onReceive: options.onReceive as ((events: any[]) => void) | undefined,
        onCallSummary: options.onCallSummary as ((summary: Record<string, number>) => void) | undefined,
        onEvent: options.onEvent as ((event: any) => void) | undefined,
      });
      stalkerSubs.add(sub.id);
      ensureStalkerTimer();
    },
    unfollow: (threadId?: number) => {
      target.unfollowStalker(threadId ?? target.pid);
    },
    parse: (events: unknown, options: { stringify?: boolean; annotate?: boolean } = {}) => {
      const list = Array.isArray(events) ? (events as Array<{ type: string; from: bigint; to?: bigint }>) : [];
      const stringify = Boolean(options.stringify);
      return list.map((ev) => {
        if (stringify) {
          if (ev.type === "call" || ev.type === "ret") {
            return `${ev.type} ${makePtr(ev.from).toString()} -> ${makePtr(ev.to ?? 0n).toString()}`;
          }
          return `${ev.type} ${makePtr(ev.from).toString()}`;
        }
        if (ev.type === "call" || ev.type === "ret") {
          return [ev.type, makePtr(ev.from), makePtr(ev.to ?? 0n)];
        }
        return [ev.type, makePtr(ev.from)];
      });
    },
    flush: () => {
      for (const id of [...stalkerSubs]) target.flushStalker(id);
    },
    garbageCollect: () => undefined,
    exclude: () => undefined,
  };

  // ---- Instruction ----------------------------------------------------------
  const Instruction = {
    parse: (address: PointerLike) => {
      const addr = normalizeBigInt(makePtr(address) as PointerLike);
      const insn = target.parseInsn(addr);
      if (!insn) throw new Error(`invalid instruction at ${hex(addr)}`);
      return {
        address: makePtr(addr),
        next: makePtr(addr + BigInt(insn.size)),
        size: insn.size,
        mnemonic: insn.mnemonic,
        opStr: insn.opStr,
        bytes: Uint8Array.from(insn.bytes),
        toString: () => `${hex(addr)}: ${insn.mnemonic}${insn.opStr ? " " + insn.opStr : ""}`,
      };
    },
  };

  // ---- Send / recv / rpc / timers / console ---------------------------------
  const send = (payload: unknown, _data?: unknown): void => {
    if (!alive) return;
    try {
      host.send(payload);
    } catch (err) {
      // A non-serializable payload should not crash the script.
      host.reportError(err);
    }
  };

  const recv = (typeOrCallback: string | ((message: unknown) => void), maybeCallback?: (message: unknown) => void): void => {
    if (typeof typeOrCallback === "function") {
      recvHandlers.push({ type: null, cb: typeOrCallback });
    } else if (typeof maybeCallback === "function") {
      recvHandlers.push({ type: typeOrCallback ?? null, cb: maybeCallback });
    }
  };

  const rpc = { exports: {} as Record<string, unknown> };

  const makeConsole = () => {
    const emit = (level: string) => (...args: unknown[]) => host.log(level, args.map(formatLogArg).join(" "));
    return { log: emit("info"), info: emit("info"), warn: emit("warning"), error: emit("error"), debug: emit("debug") };
  };

  const safeSetTimeout = (fn: unknown, delay?: unknown, ...args: unknown[]) => wrapTimer(fn, delay, args, false);
  const safeSetInterval = (fn: unknown, delay?: unknown, ...args: unknown[]) => wrapTimer(fn, delay, args, true);
  const safeClearTimeout = (handle: unknown) => {
    if (handle !== undefined && handle !== null) {
      clearTimeout(handle as ReturnType<typeof setTimeout>);
      timers.delete(handle as ReturnType<typeof setTimeout>);
    }
  };
  const safeClearInterval = (handle: unknown) => {
    if (handle !== undefined && handle !== null) {
      clearInterval(handle as ReturnType<typeof setInterval>);
      intervals.delete(handle as ReturnType<typeof setInterval>);
    }
  };

  const Script = {
    runtime: "QJS",
    pin: () => undefined,
    unpin: () => undefined,
    bindWeak: () => () => undefined,
    nextTick: (fn: () => void) => safeSetTimeout(fn, 0),
  };

  const ObjCStub = {
    available: false,
    classes: {} as Record<string, unknown>,
    Object: function () {
      return { $handle: makePtr(0) };
    },
    Block: function () {
      return { implementation: null };
    },
    selector: (s: string) => s,
    choose: (_className: string, callbacks: { onComplete?: () => void }) => {
      callbacks?.onComplete?.();
    },
  };

  const Java = createJavaApi(target, owner);

  Object.assign(scope, {
    ptr: (value?: unknown) => makePtr(value),
    NULL: makePtr(0),
    NativePointer: NativePointerCtor,
    UInt64,
    Int64,
    NativeFunction,
    NativeCallback,
    Process,
    Module,
    Memory,
    Interceptor,
    ApiResolver,
    DebugSymbol,
    Thread,
    Backtracer,
    Stalker,
    Instruction,
    hexdump,
    send,
    recv,
    rpc,
    console: makeConsole(),
    setTimeout: safeSetTimeout,
    clearTimeout: safeClearTimeout,
    setInterval: safeSetInterval,
    clearInterval: safeClearInterval,
    Script,
    ObjC: ObjCStub,
    Java,
    onError: undefined,
    WeakRef: (typeof WeakRef !== "undefined" ? WeakRef : undefined),
  });

  replScope = Object.create(scope) as Record<string, unknown>;
  Object.defineProperty(replScope, "__repl", { value: replVars, enumerable: false });

  const unload = () => {
    if (unloaded) return;
    unloaded = true;
    alive = false;
    for (const handle of timers) clearTimeout(handle);
    timers.clear();
    for (const handle of intervals) clearInterval(handle);
    intervals.clear();
    if (stalkerTimer) {
      clearInterval(stalkerTimer);
      stalkerTimer = null;
    }
    stalkerSubs.clear();
    recvHandlers.length = 0;
    target.removeOwner(owner);
    removeJavaHooks(target, owner);
  };

  return {
    run(source: string): void {
      if (!alive) throw new Error("script has been unloaded");
      // Compilation errors are synchronous and make load() reject, matching Frida.
      const compiled = new Function("__scope", `with (__scope) {\n${source}\n}`) as (scope: Record<string, unknown>) => unknown;
      try {
        withJavaOwner(owner, () => compiled(replScope as Record<string, unknown>));
      } catch (err) {
        host.reportError(err);
      }
    },
    evaluate(expression: string): unknown {
      if (!alive) throw new Error("script has been unloaded");
      const compiled = new Function("__scope", `with (__scope) {\nreturn (${expression});\n}`) as (scope: Record<string, unknown>) => unknown;
      return withJavaOwner(owner, () => compiled(replScope as Record<string, unknown>));
    },
    setReplVar(name: string, value: unknown): void {
      replVars[name] = value;
      if (replScope) replScope[name] = value;
    },
    resetReplVars(): void {
      for (const key of Object.keys(replVars)) {
        delete replVars[key];
        if (replScope) delete replScope[key];
      }
    },
    unload,
    isAlive: () => alive,
    invokeRpc(name: string, args: unknown[]): unknown {
      if (!alive) throw new Error("script has been unloaded");
      const exportsObj = rpc.exports ?? {};
      const fn = (exportsObj as Record<string, unknown>)[name];
      if (typeof fn !== "function") throw new Error(`rpc.exports.${name} is not a function`);
      return withJavaOwner(owner, () => (fn as (...a: unknown[]) => unknown)(...args));
    },
    deliverPost(message: unknown): boolean {
      if (!alive) return false;
      const type = message && typeof message === "object" ? (message as { type?: unknown }).type : undefined;
      const idx = recvHandlers.findIndex((h) => h.type === null || (typeof type === "string" && h.type === type));
      if (idx < 0) return false;
      const [handler] = recvHandlers.splice(idx, 1);
      try {
        withJavaOwner(owner, () => handler.cb(message));
      } catch (err) {
        host.reportError(err);
      }
      return true;
    },
  };
}

// Keep decoder referenced for future binary payload support without lint noise.
export const decodeScriptText = (bytes: Uint8Array): string => decoder.decode(bytes);
export const encodeScriptText = (text: string): Uint8Array => encoder.encode(text);
