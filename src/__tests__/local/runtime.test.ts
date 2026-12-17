import { describe, it, expect, afterEach } from "vitest";
import type { FridaMessage, FridaScript, FridaSession } from "@/lib/frida.ts";
import { LabEngine, tickTarget, verifySerialValue, makeValidSerial } from "@/local/targets";
import { LocalFridaClient } from "@/local/client";
import * as utility from "@/lib/utilityScripts";
import { TEMPLATES } from "@/lib/templates";

interface ScriptHandle {
  script: FridaScript;
  msgs: FridaMessage[];
  logs: Array<{ level: string; text: string }>;
}

async function loadScript(session: FridaSession, source: string): Promise<ScriptHandle> {
  const msgs: FridaMessage[] = [];
  const logs: Array<{ level: string; text: string }> = [];
  const script = await session.createScript(source);
  script.message.connect((m) => msgs.push(m));
  script.logHandler = (level, text) => logs.push({ level, text });
  await script.load();
  return { script, msgs, logs };
}

function payloads(msgs: FridaMessage[]): unknown[] {
  return msgs.filter((m) => m.type === "send").map((m) => m.payload);
}

function errorMessages(msgs: FridaMessage[]): FridaMessage[] {
  return msgs.filter((m) => m.type === "error");
}

async function waitFor(predicate: () => boolean, timeoutMs = 1500): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
}

async function runUtility(session: FridaSession, source: string): Promise<{ data: unknown[]; errors: FridaMessage[] }> {
  const h = await loadScript(session, source);
  await waitFor(() => h.msgs.some((m) => m.type === "send" && (m.payload as { type?: string } | null)?.type === "__done__"));
  const data = payloads(h.msgs).filter((p) => (p as { type?: string } | null)?.type !== "__done__");
  await h.script.unload();
  return { data, errors: errorMessages(h.msgs) };
}

const cleanup: Array<() => void> = [];

afterEach(() => {
  while (cleanup.length > 0) cleanup.pop()!();
});

function setup(pid: number): { engine: LabEngine; client: LocalFridaClient; session: Promise<FridaSession> } {
  const engine = new LabEngine(false);
  const client = new LocalFridaClient(engine);
  cleanup.push(() => {
    client.dispose();
    engine.dispose();
  });
  return { engine, client, session: client.attach(pid) };
}

describe("lab targets", () => {
  it("builds the process catalog and compiled main module", async () => {
    const engine = new LabEngine(false);
    cleanup.push(() => engine.dispose());
    const targets = engine.list();
    expect(targets.length).toBeGreaterThanOrEqual(14);
    const linux = engine.get(1337)!;
    expect(linux.name).toBe("fridalab-target");
    expect(linux.arch).toBe("x64");
    expect(linux.modules.map((m) => m.name)).toContain("libc.so.6");
    expect(linux.modules.map((m) => m.name)).toContain("libcrypto.so.3");
    // ELF magic at the main module base.
    expect(Array.from(linux.memory.read(0x555555554000n, 4))).toEqual([0x7f, 0x45, 0x4c, 0x46]);
    // Real compiled x86-64 prologue for license_check.
    const exp = linux.exportByKey("fridalab-target", "license_check")!;
    const bytes = linux.memory.read(exp.address, 4);
    expect(bytes.length).toBe(4);
    expect(exp.address).toBeGreaterThan(0x555555555000n);
    // Serial checksum verification matches the compiled C implementation.
    expect(verifySerialValue("FRD-0000-0000-0000-0000")).toBe(0);
    const valid = makeValidSerial("2026FRIDALAB");
    expect(valid.length).toBe(23);
    expect(verifySerialValue(valid)).toBe(1);
    // Android, iOS and Windows targets exist.
    expect(engine.get(4242)!.arch).toBe("arm64");
    expect(engine.get(5150)!.platform).toBe("darwin");
    expect(engine.get(7320)!.platform).toBe("windows");
  });
});

describe("utility scripts on fridalab-target", () => {
  it("enumerates modules, ranges, exports and imports", async () => {
    const { engine, session } = setup(1337);
    const s = await session;

    const mods = await runUtility(s, utility.enumerateModulesScript());
    expect(mods.errors).toEqual([]);
    expect(mods.data.length).toBe(engine.get(1337)!.modules.length);
    expect((mods.data[0] as { base: string }).base).toMatch(/^0x/);

    const exps = await runUtility(s, utility.enumerateExportsScript("fridalab-target"));
    const names = exps.data.map((e) => (e as { name: string }).name);
    expect(names).toContain("license_check");
    expect(names).toContain("verify_serial");

    const imps = await runUtility(s, utility.enumerateImportsScript("fridalab-target"));
    expect(imps.data.map((i) => (i as { name: string }).name)).toContain("open");

    const syms = await runUtility(s, utility.enumerateSymbolsScript("fridalab-target"));
    expect(syms.data.length).toBeGreaterThanOrEqual(12);

    const ranges = await runUtility(s, utility.enumerateRangesScript("fridalab-target"));
    expect(ranges.data.length).toBeGreaterThanOrEqual(5);
    expect(ranges.data.some((r) => (r as { protection: string }).protection === "r-x")).toBe(true);

    const dump = await runUtility(s, utility.dumpModuleScript("fridalab-target"));
    const bytes = dump.data.flatMap((c) => (c as { bytes: number[] }).bytes);
    expect(bytes.length).toBe(0x10000);
    expect(bytes.slice(0, 4)).toEqual([0x7f, 0x45, 0x4c, 0x46]);
  });

  it("reads, writes, searches memory and resolves APIs", async () => {
    const { session } = setup(1337);
    const s = await session;
    const info = await runUtility(s, utility.processInfoScript());
    const proc = info.data[0] as Record<string, unknown>;
    expect(proc.pid).toBe(1337);
    expect(proc.arch).toBe("x64");
    expect(proc.platform).toBe("linux");

    const threads = await runUtility(s, utility.enumerateThreadsScript());
    expect(threads.data.length).toBe(4);
    expect(threads.data[0]).toMatchObject({ id: 1337, state: "running" });

    const search = await runUtility(s, utility.searchMemoryScript("FLAG{", false));
    expect(search.data.length).toBeGreaterThan(0);
    const found = search.data[0] as { address: string; context: number[]; module: string | null };
    expect(found.module).toBe("fridalab-target");
    const read = await runUtility(s, utility.readMemoryScript(found.address, 19));
    const bytes = (read.data[0] as { bytes: number[] }).bytes;
    expect(new TextDecoder().decode(Uint8Array.from(bytes))).toBe("FLAG{fr1da_w3b_l4b}");

    const hexSearch = await runUtility(s, utility.searchMemoryScript("89 50 4E 47 ?? ?? 1A 0A", true));
    expect(hexSearch.data.length).toBeGreaterThanOrEqual(1);

    const api = await runUtility(s, utility.apiResolverScript("exports:*!*open*"));
    const apiNames = api.data.map((m) => (m as { name: string }).name);
    expect(apiNames).toContain("libc.so.6!open");

    const api2 = await runUtility(s, utility.apiResolverScript("exports:libcrypto*!AES_*"));
    expect(api2.data.length).toBeGreaterThanOrEqual(2);

    // writeMemoryScript needs a writable scratch address: use a heap allocation via Memory.alloc.
    const writeTest = await loadScript(
      s,
      `var p = Memory.alloc(8); p.writeUtf8String("ABCDEFG"); p.writeU8(0x58); send({ addr: p.toString(), text: p.readUtf8String() });`,
    );
    expect((writeTest.msgs[0].payload as { text: string }).text).toBe("XBCDEFG");
    await writeTest.script.unload();

    const insns = await runUtility(s, utility.disassembleScript("0x555555555000", 4));
    expect(insns.data.length).toBeGreaterThan(0);
    expect((insns.data[0] as { mnemonic: string }).mnemonic.length).toBeGreaterThan(0);
  });

  it("enumerates environment variables on Linux and Windows", async () => {
    const linux = setup(1337);
    const envs = await runUtility(await linux.session, utility.enumerateEnvVarsScript());
    const keys = envs.data.map((e) => (e as { key: string }).key);
    expect(keys).toContain("FRIDALAB_SESSION");
    expect(envs.data.find((e) => (e as { key: string }).key === "FRIDALAB_SESSION")).toMatchObject({ value: "browser" });

    const win = setup(7320);
    const winEnvs = await runUtility(await win.session, utility.enumerateEnvVarsScript());
    const winKeys = winEnvs.data.map((e) => (e as { key: string }).key);
    expect(winKeys).toContain("FRIDALAB_SESSION");
    expect(winKeys).toContain("PATH");

    const ios = setup(5150);
    const iosEnvs = await runUtility(await ios.session, utility.enumerateEnvVarsScript());
    expect(iosEnvs.data.length).toBeGreaterThan(0);
  });

  it("scans embedded file signatures", async () => {
    const { session } = setup(1337);
    const res = await runUtility(await session, utility.scanFileSignaturesScript());
    const types = new Set(res.data.map((r) => (r as { fileType: string }).fileType));
    expect(types.has("PNG")).toBe(true);
    expect(types.has("PDF")).toBe(true);
    expect(types.has("ZIP")).toBe(true);
    expect(types.has("PEM")).toBe(true);
    expect(types.has("ELF")).toBe(true);
    expect(types.has("PE")).toBe(false); // Windows module not attached to this target
  });
});

describe("Interceptor and NativeFunction", () => {
  it("attaches hooks, reads args, and replaces return values", async () => {
    const { engine, session } = setup(1337);
    const s = await session;
    const target = engine.get(1337)!;
    const h = await loadScript(
      s,
      `
      var addr = Module.findGlobalExportByName("license_check");
      send({ found: !!addr, addr: addr.toString() });
      Interceptor.attach(addr, {
        onEnter(args) { this.serial = args[0].readUtf8String(); send("enter:" + this.serial); },
        onLeave(retval) { send("leave:" + retval.toInt32()); retval.replace(ptr(1)); }
      });
      `,
    );
    expect((h.msgs[0].payload as { found: boolean }).found).toBe(true);
    expect(errorMessages(h.msgs)).toEqual([]);
    tickTarget(target);
    const ps = payloads(h.msgs).map(String);
    expect(ps.some((p) => p.startsWith("enter:FRD-0000"))).toBe(true);
    expect(ps.some((p) => p === "leave:0")).toBe(true);
    expect(target.licenseAccepted).toBe(true);
    expect(target.eventsLog.some((e) => e.text.includes("LICENSE ACCEPTED"))).toBe(true);

    await h.script.unload();
    expect(target.licenseAccepted).toBe(true);
    target.licenseAccepted = false;
    tickTarget(target); // n=2: no license check
    tickTarget(target); // n=3: license_check runs un-hooked
    expect(target.licenseAccepted).toBe(false);
    expect(target.hooks.size).toBe(0);
  });

  it("calls functions through NativeFunction and Interceptor.replace", async () => {
    const { engine, session } = setup(1337);
    const s = await session;
    const target = engine.get(1337)!;
    const h = await loadScript(
      s,
      `
      var fn = new NativeFunction(Module.findGlobalExportByName("getppid"), "int", []);
      send("before=" + fn());
      Interceptor.replace(Module.findGlobalExportByName("getppid"), new NativeCallback(function() { return 1337; }, "int", []));
      send("after=" + fn());
      `,
    );
    const ps = payloads(h.msgs);
    expect(ps).toContain("before=1");
    expect(ps).toContain("after=1337");
    await h.script.unload();
    const h2 = await loadScript(s, `var fn = new NativeFunction(Module.findGlobalExportByName("getppid"), "int", []); send(fn());`);
    expect(payloads(h2.msgs)).toContain(1);
    expect(target.replacements.size).toBe(0);
  });

  it("runs Stalker.follow and reports calls", async () => {
    const { engine, session } = setup(1337);
    const s = await session;
    const target = engine.get(1337)!;
    const h = await loadScript(
      s,
      `
      Stalker.follow(1337, {
        events: { call: true },
        onReceive: function(events) {
          var parsed = Stalker.parse(events, { stringify: false, annotate: true });
          send({ kind: "stalk", n: parsed.length, type: parsed[0] ? parsed[0][0] : null, target: parsed[0] && parsed[0][2] ? parsed[0][2].toString() : null });
        }
      });
      `,
    );
    tickTarget(target);
    await waitFor(() => payloads(h.msgs).some((p) => (p as { kind?: string }).kind === "stalk"));
    const stalk = payloads(h.msgs).find((p) => (p as { kind?: string }).kind === "stalk") as { n: number; type: string; target: string };
    expect(stalk.n).toBeGreaterThan(0);
    expect(stalk.type).toBe("call");
    expect(stalk.target).toBe("0x" + target.exportByKey("fridalab-target", "license_check")!.address.toString(16));
    await h.script.unload();
  });

  it("runs the built-in Stalker template with onCallSummary", async () => {
    const { engine, session } = setup(1337);
    const s = await session;
    const target = engine.get(1337)!;
    const h = await loadScript(s, TEMPLATES.stalker.code);
    tickTarget(target);
    await waitFor(() => payloads(h.msgs).some((p) => Array.isArray((p as { topCalls?: unknown }).topCalls)));
    const first = payloads(h.msgs).find((p) => Array.isArray((p as { topCalls?: unknown }).topCalls)) as { topCalls: Array<{ module: string }> };
    expect(first.topCalls[0].module).toBe("fridalab-target");
    await h.script.unload();
  });
});

describe("Java bridge on com.fridalab.securevault", () => {
  it("runs the java-hook template against Activity.onCreate and Log.d", async () => {
    const { engine, session } = setup(4242);
    const s = await session;
    const target = engine.get(4242)!;
    const h = await loadScript(s, TEMPLATES["java-hook"].code);
    expect(errorMessages(h.msgs)).toEqual([]);
    expect(payloads(h.msgs)).toContain("Hooks installed");
    tickTarget(target); // n=1 license check
    tickTarget(target); // n=2 Log.d
    expect(payloads(h.msgs).some((p) => (p as { tag?: string; msg?: string }).tag === "FridaLab")).toBe(true);
    tickTarget(target); // n=3
    tickTarget(target); // n=4 MainActivity.onCreate
    expect(payloads(h.msgs)).toContain("Activity.onCreate: com.fridalab.securevault.MainActivity");
    await h.script.unload();
    expect(target.javaState && (target.javaState as { hooks: Map<string, unknown[]> }).hooks.size).toBe(0);
  });

  it("runs the Android SSL pinning bypass template", async () => {
    const { engine, session } = setup(4242);
    const s = await session;
    const target = engine.get(4242)!;
    const h = await loadScript(s, TEMPLATES["ssl-pinning-bypass-android"].code);
    expect(errorMessages(h.msgs)).toEqual([]);
    expect(payloads(h.msgs)).toContain("SSL context patched");
    expect(payloads(h.msgs)).toContain("SSL pinning bypass active");
    tickTarget(target);
    tickTarget(target);
    tickTarget(target); // TrustManagerImpl.checkTrustedRecursive
    expect(payloads(h.msgs)).toContain("Bypassed checkTrustedRecursive");
    expect(target.eventsLog.some((e) => e.text.includes("pin bypassed"))).toBe(true);
    await h.script.unload();
  });

  it("runs the Android root detection bypass template", async () => {
    const { engine, session } = setup(4242);
    const s = await session;
    const target = engine.get(4242)!;
    const h = await loadScript(s, TEMPLATES["root-detect-bypass"].code);
    expect(errorMessages(h.msgs)).toEqual([]);
    expect(payloads(h.msgs)).toContain("Root detection bypass active");
    for (let i = 0; i < 7; i++) tickTarget(target);
    expect(payloads(h.msgs)).toContain("Root check bypass: /system/bin/su");
    expect(target.eventsLog.some((e) => e.text.includes("File(\"/system/bin/su\").exists() -> false"))).toBe(true);
    await h.script.unload();
  });

  it("runs the SharedPreferences dump template", async () => {
    const { session } = setup(4242);
    const s = await session;
    const h = await loadScript(s, TEMPLATES["shared-prefs"].code);
    expect(errorMessages(h.msgs)).toEqual([]);
    const dump = payloads(h.msgs).find((p) => (p as { file?: string }).file === "fridalab_prefs") as { entries: Record<string, string> };
    expect(dump.entries.license_key).toBe("FRD-2026-FRIDA-LAB!");
    expect(payloads(h.msgs)).toContain("SharedPreferences dump complete");
    await h.script.unload();
  });

  it("reports Java as unavailable on native targets", async () => {
    const { session } = setup(1337);
    const h = await loadScript(await session, `send({ available: Java.available, objc: ObjC.available });`);
    expect(payloads(h.msgs)[0]).toEqual({ available: false, objc: false });
    await h.script.unload();
  });
});

describe("client lifecycle, errors and timers", () => {
  it("spawns, resumes and kills processes and detaches sessions", async () => {
    const { engine, client, session } = setup(1337);
    const s = await session;
    const pid = await client.spawn("fridalab-target");
    expect(pid).toBeGreaterThan(0);
    expect(engine.get(pid)!.suspended).toBe(true);
    expect((await client.enumerateProcesses()).some((p) => p.pid === pid)).toBe(true);
    const spawnedSession = await client.attach(pid);
    let detachReason = -1;
    spawnedSession.detached.connect((reason) => {
      detachReason = reason;
    });
    const h = await loadScript(spawnedSession, `send("attached");`);
    expect(payloads(h.msgs)).toEqual(["attached"]);
    let destroyed = false;
    h.script.destroyed.connect(() => {
      destroyed = true;
    });
    await client.resume(pid);
    expect(engine.get(pid)!.suspended).toBe(false);
    await client.kill(pid);
    expect(engine.get(pid)).toBeUndefined();
    expect(detachReason).toBe(3);
    expect(spawnedSession.isDetached).toBe(true);
    expect(destroyed).toBe(true);
    await expect(client.spawn("does-not-exist")).rejects.toThrow(/unable to find process/);
    s.detach();
  });

  it("rejects load on syntax errors and reports runtime errors as messages", async () => {
    const { session } = setup(1337);
    const s = await session;
    const bad = await s.createScript("function ( {");
    await expect(bad.load()).rejects.toThrow();
    const h = await loadScript(s, `send("before"); throw new Error("boom");`);
    await waitFor(() => errorMessages(h.msgs).length > 0);
    expect(errorMessages(h.msgs)[0].description).toContain("boom");
    expect(payloads(h.msgs)).toContain("before");
    await h.script.unload();
  });

  it("supports console logging, timers, recv and rpc.exports", async () => {
    const { session } = setup(1337);
    const s = await session;
    const h = await loadScript(
      s,
      `
      console.log("hello", 42);
      rpc.exports = {
        add: function(a, b) { return a + b; },
        hello: function(name) { return "hi " + name; }
      };
      var count = 0;
      var interval = setInterval(function() { count++; send("tick" + count); if (count === 2) clearInterval(interval); }, 10);
      recv("ping", function(msg) { send("pong:" + msg.value); });
      `,
    );
    expect(h.logs[0]).toEqual({ level: "info", text: "hello 42" });
    await waitFor(() => payloads(h.msgs).filter((p) => String(p).startsWith("tick")).length === 2, 1000);
    const scriptWithExtras = h.script as FridaScript & {
      exports: Record<string, (...args: unknown[]) => Promise<unknown>>;
      post: (message: unknown) => Promise<void>;
    };
    expect(await scriptWithExtras.exports.add(2, 3)).toBe(5);
    expect(await scriptWithExtras.exports.hello("lab")).toBe("hi lab");
    await scriptWithExtras.post({ type: "ping", value: 7 });
    expect(payloads(h.msgs)).toContain("pong:7");
    await h.script.unload();
    const before = h.msgs.length;
    await new Promise((r) => setTimeout(r, 30));
    expect(h.msgs.length).toBe(before);
  });

  it("runs the hello, hook-native, anti-debug and crypto templates", async () => {
    const { engine, session } = setup(1337);
    const s = await session;
    const target = engine.get(1337)!;
    const hello = await loadScript(s, TEMPLATES.hello.code);
    expect(payloads(hello.msgs)).toContain("Hello from Frida!");
    expect(payloads(hello.msgs)).toContain("PID: 1337");
    expect(payloads(hello.msgs)).toContain("Arch: x64");
    await hello.script.unload();

    const hookNative = await loadScript(s, TEMPLATES["hook-native"].code);
    const openAddr = "0x" + target.exportByKey("libc.so.6", "open")!.address.toString(16);
    expect(payloads(hookNative.msgs)).toContain(`Hooked open() at ${openAddr}`);
    tickTarget(target);
    tickTarget(target);
    tickTarget(target); // open/read/close
    expect(payloads(hookNative.msgs).some((p) => (p as { syscall?: string }).syscall === "open")).toBe(true);
    await hookNative.script.unload();

    const anti = await loadScript(s, TEMPLATES["anti-debug"].code);
    expect(payloads(anti.msgs)).toContain("Anti-debug bypass active");
    for (let i = 0; i < 8; i++) tickTarget(target);
    expect(payloads(anti.msgs)).toContain("ptrace(PT_DENY_ATTACH) bypassed");
    await anti.script.unload();

    const crypto = await loadScript(s, TEMPLATES["crypto-trace"].code);
    expect(errorMessages(crypto.msgs)).toEqual([]);
    tickTarget(target);
    for (let i = 0; i < 6; i++) tickTarget(target);
    expect(payloads(crypto.msgs).some((p) => (p as { func?: string }).func === "AES_encrypt")).toBe(true);
    await crypto.script.unload();

    const net = await loadScript(s, TEMPLATES["network-trace"].code);
    for (let i = 0; i < 4; i++) tickTarget(target);
    expect(payloads(net.msgs).some((p) => (p as { func?: string }).func === "connect" && (p as { ip?: string }).ip === "93.184.216.34")).toBe(true);
    await net.script.unload();
  });

  it("loads the ObjC templates gracefully and fires the backtrace template on large malloc", async () => {
    const { engine, session } = setup(1337);
    const s = await session;
    const target = engine.get(1337)!;

    for (const key of ["ssl-pinning-bypass", "objc-observer", "jailbreak-detect-bypass", "keychain-dump"]) {
      const h = await loadScript(s, TEMPLATES[key].code);
      expect(errorMessages(h.msgs)).toEqual([]);
      expect(payloads(h.msgs)).toContain("ObjC runtime not available");
      await h.script.unload();
    }

    const backtrace = await loadScript(s, TEMPLATES.backtrace.code);
    expect(errorMessages(backtrace.msgs)).toEqual([]);
    expect(payloads(backtrace.msgs)).toContain("Tracing large malloc() calls (>1KB)...");

    const caller = await loadScript(
      s,
      `var mallocFn = new NativeFunction(Module.findGlobalExportByName("malloc"), "pointer", ["size_t"]);
       var buf = mallocFn(2048);
       send("malloc returned " + buf);`,
    );
    expect(errorMessages(caller.msgs)).toEqual([]);
    await waitFor(() => payloads(backtrace.msgs).some((p) => (p as { func?: string }).func === "malloc" && (p as { size?: number }).size === 2048));
    const evt = payloads(backtrace.msgs).find((p) => (p as { func?: string }).func === "malloc") as { size: number; backtrace: string };
    expect(evt.size).toBe(2048);
    expect(evt.backtrace.length).toBeGreaterThan(0);
    expect(target.exportByKey("libc.so.6", "malloc")).toBeTruthy();
    await caller.script.unload();
    await backtrace.script.unload();
  });
});

