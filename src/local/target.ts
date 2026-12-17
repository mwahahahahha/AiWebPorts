// Virtual process model for Frida Web's Browser Lab.
import { SparseMemory, hex } from "./memory";
import { NativePointer, normalizeBigInt, type PointerLike } from "./pointer";
import {
  LAB_RODATA_BYTES,
  LAB_TEXT_BYTES,
} from "./labTarget.generated";
import {
  LAB_COMPILED_INSNS,
  decodeFallback,
  findCompiledInsn,
  findStubInsn,
  getStubBytes,
  type LabArch,
  type RawInsn,
} from "./code";

export type LabPlatform = "linux" | "darwin" | "windows";
export type LiveKind = "linux" | "android" | "windows" | "ios" | "generic";

export const TEXT_OFFSET = 0x1000;
export const TEXT_SIZE = 0x6000;
export const RODATA_OFFSET = 0x7000;
export const RODATA_SIZE = 0x3000;
export const DATA_OFFSET = 0xa000;
export const DATA_SIZE = 0x2000;
export const BSS_OFFSET = 0xc000;
export const STUB_FIRST_OFFSET = 0x100;
export const STUB_STRIDE = 0x20;

export interface NativeCallInfo {
  target: LabTarget;
  threadId: number;
  caller: bigint | null;
}

/** Base implementation of a virtual native export. Raw args are pointer-width values. */
export type NativeImpl = (call: NativeCallInfo, args: bigint[]) => bigint | number | void;

export interface LabExport {
  name: string;
  moduleName: string;
  address: bigint;
  type: "function" | "variable";
  impl?: NativeImpl;
  size?: number;
}

export interface LabImport {
  name: string;
  module: string;
  address: bigint;
  type: "function" | "variable";
}

export interface LabSymbol {
  name: string;
  address: bigint;
  type: "function" | "object";
  isGlobal: boolean;
  size?: number;
}

export interface LabModule {
  name: string;
  base: bigint;
  size: number;
  path: string;
  exports: LabExport[];
  imports: LabImport[];
  symbols: LabSymbol[];
  compiled?: boolean;
  stubCount?: number;
}

export interface LabThread {
  id: number;
  name: string;
  state: "running" | "stopped" | "waiting";
  pc: bigint;
  sp: bigint;
  entry: bigint;
}

export interface HookCallbacks {
  onEnter?: (args: NativePointer[]) => void;
  onLeave?: (retval: NativePointer) => void;
}

export interface HookRecord {
  id: number;
  owner: string;
  callbacks: HookCallbacks;
  address: bigint;
}

export type ReplacementRecord =
  | { owner: string; kind: "callback"; fn: (args: bigint[]) => bigint | number | void }
  | { owner: string; kind: "redirect"; target: bigint };

export interface StalkerEvents {
  call?: boolean;
  ret?: boolean;
  exec?: boolean;
  block?: boolean;
  compile?: boolean;
}

export interface StalkerRawEvent {
  type: string;
  from: bigint;
  to?: bigint;
}

export interface StalkerSubscription {
  id: number;
  owner: string;
  threadId: number;
  events: StalkerEvents;
  onReceive?: (events: StalkerRawEvent[]) => void;
  onCallSummary?: (summary: Record<string, number>) => void;
  onEvent?: (event: { type: string; location: bigint; target?: bigint; depth?: number }) => void;
  pending: StalkerRawEvent[];
  summary: Record<string, number>;
}

export interface LabFileHandle {
  path: string;
  data: Uint8Array;
  pos: number;
}

export interface TargetConfig {
  pid: number;
  name: string;
  identifier?: string;
  path: string;
  ppid?: number;
  platform: LabPlatform;
  arch: LabArch;
  osName: string;
  osVersion: string;
  osId?: string;
  appName?: string;
  liveKind: LiveKind;
  allocBase?: bigint;
  allocSize?: number;
  heapBase?: bigint;
  heapSize?: number;
  stackBase?: bigint;
  stackSize?: number;
  args?: string[];
  env?: Record<string, string>;
  isMain?: boolean;
}

export interface HookState {
  context: Record<string, NativePointer | number>;
  threadId: number;
  depth: number;
  returnAddress: NativePointer;
  errno: number;
  [key: string]: unknown;
}

function align(v: bigint): bigint {
  return v - (v % 4096n);
}

export function hexToBytes(value: string): Uint8Array {
  const out = new Uint8Array(value.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export class LabTarget {
  readonly config: TargetConfig;
  readonly pid: number;
  readonly name: string;
  readonly identifier?: string;
  readonly path: string;
  readonly ppid: number;
  readonly platform: LabPlatform;
  readonly arch: LabArch;
  readonly liveKind: LiveKind;
  readonly memory: SparseMemory;
  readonly heapBase: bigint;
  readonly heapSize: number;
  readonly stackBase: bigint;
  readonly stackSize: number;
  readonly modules: LabModule[] = [];
  readonly symbols: LabSymbol[] = [];
  readonly threads: LabThread[] = [];
  readonly env: Record<string, string>;
  readonly args: string[];
  readonly files = new Map<number, LabFileHandle>();
  readonly streams = new Map<bigint, LabFileHandle>();
  prev?: string;
  nextFd = 3;
  nextStreamId = 1;
  suspended = false;
  running = false;
  live = true;
  tickCount = 0;
  licenseAccepted = false;
  lastSerial = "FRD-1337-0000-0000-0000";
  eventsLog: Array<{ ts: number; thread: string; text: string }> = [];
  hooks = new Map<string, HookRecord[]>();
  replacements = new Map<string, ReplacementRecord>();
  stalkers = new Map<number, StalkerSubscription>();
  errorReporter?: (owner: string, error: unknown) => void;
  private nextHookId = 1;
  private nextStalkerId = 1;
  private exportsByAddr = new Map<string, LabExport>();
  private exportsByKey = new Map<string, LabExport>();
  private exportsByName = new Map<string, LabExport[]>();
  private envPtrs = new Map<string, bigint>();

  // Populated by targets.ts for fridalab-target.
  hostname?: string;
  javaState?: unknown;

  constructor(config: TargetConfig) {
    this.config = config;
    this.pid = config.pid;
    this.name = config.name;
    this.identifier = config.identifier;
    this.path = config.path;
    this.ppid = config.ppid ?? 1;
    this.platform = config.platform;
    this.arch = config.arch;
    this.liveKind = config.liveKind;
    this.heapBase = config.heapBase ?? 0x5555555a0000n;
    this.heapSize = config.heapSize ?? 0x40000;
    this.stackBase = config.stackBase ?? 0x7ffffffde000n;
    this.stackSize = config.stackSize ?? 0x21000;
    this.memory = new SparseMemory(
      config.allocBase ?? this.heapBase,
      config.allocSize ?? this.heapSize,
    );
    this.memory.addRegion(this.heapBase, this.heapSize, "rw-");
    this.memory.addRegion(this.stackBase, this.stackSize, "rw-");
    this.env = {
      PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
      HOME: "/root",
      USER: "lab",
      SHELL: "/bin/bash",
      FRIDALAB_SESSION: "browser",
      ...(config.env ?? {}),
    };
    this.args = config.args ?? [this.name];
    const entry = this.addRegionObjectPlaceholder();
    this.threads.push({
      id: this.pid,
      name: this.name,
      state: "running",
      pc: entry,
      sp: this.stackBase + BigInt(this.stackSize - 0x1000),
      entry,
    });
  }

  private addRegionObjectPlaceholder(): bigint {
    return this.heapBase;
  }

  addRegion(base: bigint, size: number, protection: string, file?: { path: string; offset: number }): void {
    this.memory.addRegion(base, size, protection, file ? { file } : {});
  }

  addModule(base: bigint, size: number, name: string, path: string, opts: { compiled?: boolean } = {}): LabModule {
    const mod: LabModule = {
      name,
      base,
      size,
      path,
      exports: [],
      imports: [],
      symbols: [],
      compiled: !!opts.compiled,
      stubCount: 0,
    };
    this.modules.push(mod);
    this.addRegion(base, 0x1000, "r--", { path, offset: 0 });
    this.addRegion(base + BigInt(TEXT_OFFSET), TEXT_SIZE, "r-x", { path, offset: 0x1000 });
    this.addRegion(base + BigInt(RODATA_OFFSET), RODATA_SIZE, "r--", { path, offset: 0x7000 });
    this.addRegion(base + BigInt(DATA_OFFSET), DATA_SIZE, "rw-", { path, offset: 0xa000 });
    const bssSize = Math.max(0x4000, size - BSS_OFFSET);
    this.addRegion(base + BigInt(BSS_OFFSET), bssSize, "rw-", { path, offset: 0xc000 });
    this.writeElfHeader(mod);
    return mod;
  }

  private writeElfHeader(mod: LabModule): void {
    const hdr = new Uint8Array(64);
    hdr.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]);
    const dv = new DataView(hdr.buffer);
    dv.setUint16(16, 3, true); // ET_DYN
    const machine = this.arch === "arm64" ? 0xb7 : this.arch === "arm" ? 0x28 : 0x3e;
    dv.setUint16(18, machine, true);
    dv.setUint32(20, 1, true);
    dv.setBigUint64(24, 0x1000n + mod.base, true);
    dv.setUint16(52, 64, true);
    dv.setUint16(54, 56, true);
    dv.setUint16(56, 1, true);
    this.memory.poke(mod.base, hdr);
  }

  writeBytesAt(address: bigint, data: Uint8Array | number[] | string): void {
    const bytes =
      typeof data === "string"
        ? new TextEncoder().encode(data)
        : data instanceof Uint8Array
          ? data
          : Uint8Array.from(data);
    this.memory.poke(address, bytes);
  }

  writeBytesCString(address: bigint, data: Uint8Array | number[] | string): void {
    this.writeBytesAt(address, data);
    const len =
      typeof data === "string"
        ? new TextEncoder().encode(data).length
        : data instanceof Uint8Array
          ? data.length
          : data.length;
    this.memory.nullTerminate(address + BigInt(len));
  }

  /** Map compiled fridalab-target .text and .rodata into the main module. */
  loadCompiledMain(mod: LabModule): void {
    const text = hexToBytes(LAB_TEXT_BYTES);
    const rodata = hexToBytes(LAB_RODATA_BYTES);
    this.writeBytesAt(mod.base + BigInt(TEXT_OFFSET), text);
    this.writeBytesAt(mod.base + BigInt(RODATA_OFFSET), rodata);
    // Fill the remaining .text with trap-like padding bytes (nop + int3).
    for (let off = text.length; off < 0x200; off += 2) {
      this.memory.poke(mod.base + BigInt(TEXT_OFFSET + off), [0x90, 0xcc]);
    }
  }

  addExport(
    mod: LabModule,
    name: string,
    impl: NativeImpl | undefined,
    opts: { address?: bigint; type?: "function" | "variable"; size?: number; global?: boolean } = {},
  ): LabExport {
    let address = opts.address;
    if (!address) {
      const idx = mod.stubCount ?? 0;
      address = mod.base + BigInt(TEXT_OFFSET + STUB_FIRST_OFFSET + idx * STUB_STRIDE);
      const stub = getStubBytes(this.arch);
      this.memory.poke(address, stub);
      mod.stubCount = idx + 1;
    }
    const exp: LabExport = {
      name,
      moduleName: mod.name,
      address,
      type: opts.type ?? "function",
      impl,
      size: opts.size,
    };
    mod.exports.push(exp);
    this.exportsByKey.set(`${mod.name}!${name}`, exp);
    this.exportsByAddr.set(hex(address), exp);
    const list = this.exportsByName.get(name) ?? [];
    if (!list.includes(exp)) list.push(exp);
    this.exportsByName.set(name, list);
    return exp;
  }

  addSymbol(mod: LabModule, name: string, address: bigint, opts: { type?: "function" | "object"; global?: boolean; size?: number } = {}): void {
    const sym: LabSymbol = {
      name,
      address,
      type: opts.type ?? "function",
      isGlobal: opts.global ?? false,
      size: opts.size,
    };
    mod.symbols.push(sym);
    this.symbols.push(sym);
  }

  addImport(mod: LabModule, name: string, importedFrom: string, address: bigint, type: "function" | "variable" = "function"): void {
    mod.imports.push({ name, module: importedFrom, address, type });
  }

  allocateHere(text: string): bigint {
    return this.memory.allocUtf8(text);
  }

  finalize(): void {
    for (const mod of this.modules) {
      mod.symbols.sort((a, b) => (a.address < b.address ? -1 : a.address > b.address ? 1 : 0));
      for (const exp of mod.exports) {
        const key = `${mod.name}!${exp.name}`;
        this.exportsByKey.set(key, exp);
        this.exportsByAddr.set(hex(exp.address), exp);
        const list = this.exportsByName.get(exp.name) ?? [];
        if (!list.includes(exp)) list.push(exp);
        this.exportsByName.set(exp.name, list);
        if (exp.type === "function") {
          const hasSym = mod.symbols.some((s) => s.name === exp.name && s.address === exp.address);
          if (!hasSym) {
            mod.symbols.push({
              name: exp.name,
              address: exp.address,
              type: "function",
              isGlobal: true,
              size: exp.size,
            });
          }
        }
      }
      mod.symbols.sort((a, b) => (a.address < b.address ? -1 : a.address > b.address ? 1 : 0));
    }
    this.symbols.sort((a, b) => (a.address < b.address ? -1 : a.address > b.address ? 1 : 0));
    // Point the main thread at the main module's entry when available.
    const mainSym = this.symbols.find((s) => s.name === "main");
    if (mainSym) {
      this.threads[0].pc = mainSym.address;
      this.threads[0].entry = mainSym.address;
    }
  }

  mainModule(): LabModule {
    const named = this.modules.find(
      (m) => m.path === this.path || m.name === this.name || (this.name.endsWith(".exe") && m.name === this.name),
    );
    return named ?? this.modules[0];
  }

  moduleByName(name: string): LabModule | undefined {
    return this.modules.find((m) => m.name === name || m.path === name);
  }

  moduleByAddress(address: bigint): LabModule | undefined {
    for (const m of this.modules) {
      if (address >= m.base && address < m.base + BigInt(m.size)) return m;
    }
    return undefined;
  }

  exportByKey(moduleName: string | null | undefined, name: string): LabExport | undefined {
    if (moduleName) {
      const exact = this.exportsByKey.get(`${moduleName}!${name}`);
      if (exact) return exact;
      return this.exportsByName.get(name)?.find((e) => e.moduleName === moduleName);
    }
    return this.exportsByName.get(name)?.[0];
  }

  exportByAddress(address: bigint | PointerLike): LabExport | undefined {
    const v = normalizeBigInt(address as PointerLike);
    const exact = this.exportsByAddr.get(hex(v));
    if (exact) return exact;
    // Also allow hooking the entry of a function by any address inside its body.
    const sym = this.symbolAt(v);
    if (sym) return this.exportsByName.get(sym.name)?.find((e) => e.address === sym.address);
    return undefined;
  }

  symbolAt(address: bigint): LabSymbol | undefined {
    let best: LabSymbol | undefined;
    for (const s of this.symbols) {
      if (s.address <= address) {
        if (!best || s.address > best.address) best = s;
      } else {
        break;
      }
    }
    if (!best) return undefined;
    if (best.size !== undefined && address >= best.address + BigInt(best.size)) return best;
    return best;
  }

  symbolByName(name: string): LabSymbol | undefined {
    return this.symbols.find((s) => s.name === name);
  }

  globalExport(name: string, excludeModule?: string): LabExport | undefined {
    const list = this.exportsByName.get(name);
    if (!list) return undefined;
    return list.find((e) => e.moduleName !== excludeModule) ?? list[0];
  }

  parseInsn(address: bigint): RawInsn | null {
    const mod = this.moduleByAddress(address);
    if (!mod) return null;
    if (mod.compiled) {
      const rel = Number(address - (mod.base + BigInt(TEXT_OFFSET)));
      if (rel >= 0) {
        const found = findCompiledInsn(rel);
        if (found) {
          const b = this.memory.read(address, found.size);
          return {
            size: found.size,
            bytes: Array.from(b),
            mnemonic: found.mnemonic,
            opStr: found.opStr,
          };
        }
        if (rel < TEXT_SIZE) {
          const b = this.memory.read(address, 1)[0];
          return decodeFallback(b);
        }
      }
    }
    const textStart = mod.base + BigInt(TEXT_OFFSET);
    if (address >= textStart && address < textStart + BigInt(TEXT_SIZE)) {
      const rel = Number(address - textStart);
      if (rel >= STUB_FIRST_OFFSET) {
        const stubRel = rel - STUB_FIRST_OFFSET;
        const idx = Math.floor(stubRel / STUB_STRIDE);
        if (idx < (mod.stubCount ?? 0)) {
          const within = stubRel % STUB_STRIDE;
          const ins = findStubInsn(this.arch, within);
          if (ins) {
            const b = this.memory.read(address, ins.size);
            return { ...ins, bytes: Array.from(b) };
          }
        }
      }
      const b = this.memory.read(address, 1)[0];
      return decodeFallback(b);
    }
    // Anywhere else readable: fall back to a byte.
    try {
      const b = this.memory.read(address, 1)[0];
      return decodeFallback(b);
    } catch {
      return null;
    }
  }

  makeContext(threadId: number, pc: bigint, sp?: bigint): Record<string, NativePointer | number> {
    const p = (v: bigint) => new NativePointer(v, this.memory);
    const stack = sp ?? this.stackBase + BigInt(this.stackSize - 0x1000);
    return {
      pc: p(pc),
      sp: p(stack),
      rip: p(pc),
      rsp: p(stack),
      rbp: p(stack + 0x40n),
      rax: p(0n),
      rbx: p(0n),
      rcx: p(0n),
      rdx: p(0n),
      rsi: p(0n),
      rdi: p(0n),
      r8: p(0n),
      r9: p(0n),
      r10: p(0n),
      r11: p(0n),
      r12: p(0n),
      r13: p(0n),
      r14: p(0n),
      r15: p(0n),
      x0: p(0n),
      x1: p(0n),
      x2: p(0n),
      x3: p(0n),
      x29: p(stack + 0x40n),
      x30: p(pc),
      lr: p(pc),
      threadId,
    };
  }

  addEventListener(text: string, thread = this.name): void {
    const ts = Date.now();
    this.eventsLog.push({ ts, thread, text });
    if (this.eventsLog.length > 250) this.eventsLog.splice(0, this.eventsLog.length - 250);
  }

  allocCStringPersistent(text: string): bigint {
    return this.memory.allocUtf8(text);
  }

  envPointer(key: string): bigint {
    const existing = this.envPtrs.get(key);
    if (existing !== undefined) return existing;
    const addr = this.memory.allocUtf8(`${key}=${this.env[key] ?? ""}`);
    this.envPtrs.set(key, addr);
    return addr;
  }

  /** Invoke an export as if native code called it, running Interceptor hooks. */
  callExport(
    moduleName: string | null,
    nameOrAddress: string | bigint | PointerLike,
    rawArgs: Array<bigint | PointerLike | number | string> = [],
    opts: { threadId?: number; caller?: bigint | null; skipHooks?: boolean } = {},
  ): bigint {
    let exp: LabExport | undefined;
    if (typeof nameOrAddress === "string") {
      exp = this.exportByKey(moduleName, nameOrAddress);
    } else {
      exp = this.exportByAddress(nameOrAddress);
    }
    if (!exp) {
      throw new Error(
        typeof nameOrAddress === "string"
          ? `unable to find export '${nameOrAddress}'${moduleName ? ` in module '${moduleName}'` : ""}`
          : `unable to find function at ${hex(normalizeBigInt(nameOrAddress as PointerLike))}`,
      );
    }
    return this.callExportEntry(exp, rawArgs.map((a) => normalizeBigInt(a as PointerLike)), {
      threadId: opts.threadId ?? this.pid,
      caller: opts.caller ?? null,
      skipHooks: opts.skipHooks,
    });
  }

  callExportEntry(
    exp: LabExport,
    rawArgs: bigint[],
    opts: { threadId: number; caller: bigint | null; skipHooks?: boolean; depth?: number },
  ): bigint {
    const key = hex(exp.address);
    const threadId = opts.threadId;
    const caller = opts.caller ?? this.threads.find((t) => t.id === threadId)?.pc ?? exp.address;
    this.emitStalkerCall(threadId, caller, exp.address);
    let ret = 0n;
    const listeners = opts.skipHooks ? [] : [...(this.hooks.get(key) ?? [])];
    const replacement = opts.skipHooks ? undefined : this.replacements.get(key);
    const argPtrs: NativePointer[] = rawArgs.map((v) => new NativePointer(v, this.memory));
    const states: HookState[] = [];

    for (const listener of listeners) {
      const state: HookState = {
        context: this.makeContext(threadId, exp.address),
        threadId,
        depth: opts.depth ?? 1,
        returnAddress: new NativePointer(caller, this.memory),
        errno: 0,
      };
      states.push(state);
      if (listener.callbacks.onEnter) {
        try {
          listener.callbacks.onEnter.call(state, argPtrs);
        } catch (err) {
          this.reportOwnerError(listener.owner, err);
        }
      }
    }

    const effectiveArgs = argPtrs.map((p) => normalizeBigInt(p));
    try {
      if (replacement) {
        if (replacement.kind === "callback") {
          ret = normalizeBigInt(replacement.fn(effectiveArgs) as PointerLike);
        } else {
          const redirectTarget = this.exportByAddress(replacement.target);
          if (redirectTarget) {
            ret = this.callExportEntry(redirectTarget, effectiveArgs, {
              threadId,
              caller: exp.address,
              depth: (opts.depth ?? 1) + 1,
            });
          }
        }
      } else if (exp.impl) {
        ret = normalizeBigInt(exp.impl({ target: this, threadId, caller }, effectiveArgs) as PointerLike);
      }
    } catch (err) {
      // A base implementation bug should not silently disappear.
      this.reportOwnerError("lab", err);
      ret = 0n;
    }

    if (!opts.skipHooks) {
      listeners.forEach((listener, i) => {
        const cb = listener.callbacks.onLeave;
        if (!cb) return;
        const rp = new NativePointer(ret, this.memory) as NativePointer & { replace?: (v: PointerLike) => void };
        rp.replace = (v: PointerLike) => {
          ret = normalizeBigInt(v);
        };
        try {
          cb.call(states[i], rp);
        } catch (err) {
          this.reportOwnerError(listener.owner, err);
        }
      });
    }
    this.emitStalkerRet(threadId, exp.address, caller);
    return ret;
  }

  private reportOwnerError(owner: string, err: unknown): void {
    if (this.errorReporter) {
      this.errorReporter(owner, err);
    } else {
      // No script attached; keep the target alive.
      console.warn("[frida-lab] native call error:", err);
    }
  }

  addHook(owner: string, address: bigint, callbacks: HookCallbacks): HookRecord {
    const record: HookRecord = { id: this.nextHookId++, owner, callbacks, address };
    const key = hex(address);
    const list = this.hooks.get(key) ?? [];
    list.push(record);
    this.hooks.set(key, list);
    return record;
  }

  removeHook(id: number): boolean {
    for (const [key, list] of this.hooks) {
      const idx = list.findIndex((h) => h.id === id);
      if (idx >= 0) {
        list.splice(idx, 1);
        if (list.length === 0) this.hooks.delete(key);
        return true;
      }
    }
    return false;
  }

  removeOwner(owner: string): void {
    for (const [key, list] of this.hooks) {
      const kept = list.filter((h) => h.owner !== owner);
      if (kept.length === 0) this.hooks.delete(key);
      else this.hooks.set(key, kept);
    }
    for (const [key, rep] of this.replacements) {
      if (rep.owner === owner) this.replacements.delete(key);
    }
    for (const [id, sub] of this.stalkers) {
      if (sub.owner === owner) this.stalkers.delete(id);
    }
  }

  addStalker(owner: string, threadId: number, options: { events?: StalkerEvents; onReceive?: (e: StalkerRawEvent[]) => void; onCallSummary?: (s: Record<string, number>) => void; onEvent?: StalkerSubscription["onEvent"] }): StalkerSubscription {
    // Frida replaces any previous follow on the same thread from the same script.
    const sub: StalkerSubscription = {
      id: this.nextStalkerId++,
      owner,
      threadId,
      events: { call: true, ...(options.events ?? {}) },
      onReceive: options.onReceive,
      onCallSummary: options.onCallSummary,
      onEvent: options.onEvent,
      pending: [],
      summary: {},
    };
    this.stalkers.set(sub.id, sub);
    return sub;
  }

  unfollowStalker(threadId: number): void {
    for (const [id, sub] of this.stalkers) {
      if (sub.threadId === threadId) this.stalkers.delete(id);
    }
  }

  flushStalker(id: number): void {
    const sub = this.stalkers.get(id);
    if (!sub) return;
    const events = sub.pending.splice(0, sub.pending.length);
    const summary = sub.summary;
    sub.summary = {};
    if (events.length > 0 && sub.onReceive) {
      try {
        sub.onReceive(events);
      } catch (err) {
        this.reportOwnerError(sub.owner, err);
      }
    }
    if (Object.keys(summary).length > 0 && sub.onCallSummary) {
      try {
        sub.onCallSummary(summary);
      } catch (err) {
        this.reportOwnerError(sub.owner, err);
      }
    }
  }

  private emitStalkerCall(threadId: number, from: bigint, to: bigint): void {
    for (const sub of this.stalkers.values()) {
      if (sub.threadId !== threadId) continue;
      const needCall = sub.events.call !== false;
      if (sub.onCallSummary) {
        const k = hex(to);
        sub.summary[k] = (sub.summary[k] ?? 0) + 1;
      }
      if (!needCall) continue;
      const ev: StalkerRawEvent = { type: "call", from, to };
      if (sub.onReceive) sub.pending.push(ev);
      if (sub.onEvent) {
        try {
          sub.onEvent({ type: "call", location: from, target: to, depth: 1 });
        } catch (err) {
          this.reportOwnerError(sub.owner, err);
        }
      }
    }
  }

  private emitStalkerRet(threadId: number, from: bigint, to: bigint): void {
    for (const sub of this.stalkers.values()) {
      if (sub.threadId !== threadId || !sub.events.ret) continue;
      const ev: StalkerRawEvent = { type: "ret", from, to };
      if (sub.onReceive) sub.pending.push(ev);
      if (sub.onEvent) {
        try {
          sub.onEvent({ type: "ret", location: from, target: to, depth: 1 });
        } catch (err) {
          this.reportOwnerError(sub.owner, err);
        }
      }
    }
  }

  /** Read the bytes of a compiled or synthetic function's stub, used for pointer dumping. */
  readCode(address: bigint, size: number): Uint8Array {
    return this.memory.read(address, size);
  }
}

export { LAB_COMPILED_INSNS, align };
export type { PointerLike };
