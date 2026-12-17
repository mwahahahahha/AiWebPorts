// FridaClient-compatible client and sessions for the Browser Lab device.
import type {
  FridaApplication,
  FridaClient,
  FridaCrash,
  FridaMessage,
  FridaProcess,
  FridaScript,
  FridaSession,
  ScriptOptions,
} from "@/lib/frida.ts";
import type { LabTarget } from "./target";
import { LabEngine, getLabEngine, type TargetSpec } from "./targets";
import { FRIDA_LAB_VERSION } from "./targets";
import { createScriptRuntime, type ScriptRuntime } from "./frida-api";

const DETACH_APPLICATION_REQUESTED = 1;
const DETACH_PROCESS_TERMINATED = 3;

export const LAB_DEVICE_INFO = {
  id: "browser-lab",
  name: "Browser Lab",
  os: { id: "fridalab", name: "Frida Browser Lab", version: "1.0", arch: "x64" },
};

export interface LocalClientOptions {
  engine?: LabEngine;
  tickMs?: number;
}

class LocalFridaScript implements FridaScript {
  readonly source: string;
  readonly opts: ScriptOptions;
  readonly session: LocalFridaSession;
  readonly target: LabTarget;
  readonly client: LocalFridaClient;
  owner = "";
  runtime: ScriptRuntime | null = null;
  loaded = false;
  unloaded = false;
  private _logHandler: ((level: string, text: string) => void) | null = null;
  private messageHandlers: Array<(message: FridaMessage) => void> = [];
  private destroyedHandlers: Array<() => void> = [];
  private pendingLogs: Array<{ level: string; text: string }> = [];
  private exportsProxy: Record<string, unknown> | null = null;

  constructor(client: LocalFridaClient, session: LocalFridaSession, target: LabTarget, source: string, opts: ScriptOptions = {}) {
    this.client = client;
    this.session = session;
    this.target = target;
    this.source = source;
    this.opts = opts;
  }

  get message(): { connect: (handler: (message: FridaMessage) => void) => void } {
    return {
      connect: (handler) => {
        this.messageHandlers.push(handler);
      },
    };
  }

  get destroyed(): { connect: (handler: () => void) => void } {
    return {
      connect: (handler) => {
        this.destroyedHandlers.push(handler);
      },
    };
  }

  get exports(): Record<string, unknown> {
    if (!this.exportsProxy) {
      this.exportsProxy = new Proxy(
        {},
        {
          get: (_t, prop) => {
            if (typeof prop !== "string") return undefined;
            return async (...args: unknown[]) => {
              if (!this.runtime || !this.loaded) throw new Error(`rpc.exports.${prop}: script is not loaded`);
              return await Promise.resolve(this.runtime.invokeRpc(prop, args));
            };
          },
        },
      );
    }
    return this.exportsProxy;
  }

  get logHandler(): ((level: string, text: string) => void) | null {
    return this._logHandler;
  }

  set logHandler(handler: ((level: string, text: string) => void) | null) {
    this._logHandler = handler;
    if (handler && this.pendingLogs.length > 0) {
      const logs = this.pendingLogs.splice(0, this.pendingLogs.length);
      for (const entry of logs) {
        try {
          handler(entry.level, entry.text);
        } catch {
          // Logging must never break script execution.
        }
      }
    }
  }

  emitMessage(message: FridaMessage): void {
    for (const handler of [...this.messageHandlers]) {
      try {
        handler(message);
      } catch (err) {
        console.error("[frida-lab] message handler error:", err);
      }
    }
  }

  emitLog(level: string, text: string): void {
    if (this.unloaded) return;
    if (this._logHandler) {
      this._logHandler(level, text);
    } else {
      this.pendingLogs.push({ level, text });
    }
  }

  emitError(error: unknown): void {
    if (this.unloaded) return;
    let description = "Unknown error";
    let stack: string | undefined;
    if (error instanceof Error) {
      description = `${error.name}: ${error.message}`;
      stack = error.stack;
    } else {
      description = String(error);
    }
    this.emitMessage({ type: "error", description, stack });
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    if (this.unloaded) throw new Error("script has been unloaded");
    if (this.session.isDetached) throw new Error("session is detached");
    this.owner = this.client.registerOwner(this);
    const runtime = createScriptRuntime({
      target: this.target,
      owner: this.owner,
      send: (payload) => this.emitMessage({ type: "send", payload }),
      log: (level, text) => this.emitLog(level, text),
      reportError: (error) => this.emitError(error),
    });
    this.runtime = runtime;
    try {
      runtime.run(this.source);
    } catch (err) {
      // Compilation errors reject load(), like Frida.
      runtime.unload();
      this.runtime = null;
      this.client.unregisterOwner(this.owner);
      throw err;
    }
    this.loaded = true;
    this.session.addScript(this);
  }

  async unload(): Promise<void> {
    if (this.unloaded) return;
    this.shutdown();
  }

  post(message: unknown): Promise<void> {
    if (this.runtime && this.loaded) {
      this.runtime.deliverPost(message);
    }
    return Promise.resolve();
  }

  /** Internal shutdown used for unload and session detach. */
  shutdown(): void {
    if (this.unloaded) return;
    this.unloaded = true;
    this.loaded = false;
    try {
      this.runtime?.unload();
    } catch (err) {
      console.error("[frida-lab] error while unloading script:", err);
    }
    this.runtime = null;
    this.client.unregisterOwner(this.owner);
    this.session.removeScript(this);
    for (const handler of [...this.destroyedHandlers]) {
      try {
        handler();
      } catch (err) {
        console.error("[frida-lab] destroyed handler error:", err);
      }
    }
    this.destroyedHandlers = [];
    this.messageHandlers = [];
    this.pendingLogs = [];
  }
}

class LocalFridaSession implements FridaSession {
  readonly pid: number;
  readonly target: LabTarget;
  readonly client: LocalFridaClient;
  isDetached = false;
  private detachedHandlers: Array<(reason: number, crash?: FridaCrash) => void> = [];
  private scripts = new Set<LocalFridaScript>();

  constructor(client: LocalFridaClient, target: LabTarget) {
    this.client = client;
    this.target = target;
    this.pid = target.pid;
  }

  get detached(): { connect: (handler: (reason: number, crash?: FridaCrash) => void) => void } {
    return {
      connect: (handler) => {
        this.detachedHandlers.push(handler);
      },
    };
  }

  addScript(script: LocalFridaScript): void {
    this.scripts.add(script);
    this.client.engine.attachSession(this);
  }

  removeScript(script: LocalFridaScript): void {
    this.scripts.delete(script);
  }

  async createScript(source: string, opts?: ScriptOptions): Promise<FridaScript> {
    if (this.isDetached) throw new Error("session is detached");
    return new LocalFridaScript(this.client, this, this.target, source, opts ?? {});
  }

  detach(): void {
    if (this.isDetached) return;
    this.detachInternal(DETACH_APPLICATION_REQUESTED, null);
  }

  notifyProcessTerminated(): void {
    this.detachInternal(DETACH_PROCESS_TERMINATED, null);
  }

  private detachInternal(reason: number, crash: FridaCrash | null): void {
    if (this.isDetached) return;
    this.isDetached = true;
    for (const script of [...this.scripts]) {
      try {
        script.shutdown();
      } catch (err) {
        console.error("[frida-lab] script shutdown error:", err);
      }
    }
    this.scripts.clear();
    this.client.engine.detachSession(this);
    this.client.forgetSession(this);
    for (const handler of [...this.detachedHandlers]) {
      try {
        handler(reason, crash ?? undefined);
      } catch (err) {
        console.error("[frida-lab] detached handler error:", err);
      }
    }
    this.detachedHandlers = [];
  }
}

export class LocalFridaClient implements FridaClient {
  readonly engine: LabEngine;
  private sessions = new Set<LocalFridaSession>();
  private scriptsByOwner = new Map<string, LocalFridaScript>();
  private ownerCounter = 0;
  private errorHooked = new WeakSet<LabTarget>();

  constructor(options: LocalClientOptions | LabEngine = {}) {
    if (options instanceof LabEngine) {
      this.engine = options;
    } else {
      this.engine = options.engine ?? getLabEngine();
      if (options.tickMs !== undefined) this.engine.tickMs = options.tickMs;
    }
  }

  registerOwner(script: LocalFridaScript): string {
    const owner = `script-${++this.ownerCounter}`;
    this.scriptsByOwner.set(owner, script);
    this.hookTargetErrors(script.target);
    return owner;
  }

  unregisterOwner(owner: string): void {
    this.scriptsByOwner.delete(owner);
  }

  private hookTargetErrors(target: LabTarget): void {
    if (this.errorHooked.has(target)) return;
    this.errorHooked.add(target);
    target.errorReporter = (owner, error) => {
      const script = this.scriptsByOwner.get(owner);
      if (script) {
        script.emitError(error);
      } else if (owner === "lab") {
        console.error("[frida-lab] native model error:", error);
      }
    };
  }

  forgetSession(session: LocalFridaSession): void {
    this.sessions.delete(session);
  }

  async querySystemParameters(): Promise<Record<string, unknown>> {
    return {
      name: "Frida Browser Lab",
      frida: FRIDA_LAB_VERSION,
      arch: "x64",
      platform: "linux",
      os: {
        id: "fridalab",
        name: "Frida Browser Lab",
        version: "1.0 (simulated)",
        arch: "x64",
      },
      device: { id: LAB_DEVICE_INFO.id, name: LAB_DEVICE_INFO.name },
      simulated: true,
    };
  }

  async enumerateProcesses(): Promise<FridaProcess[]> {
    return this.engine.list().map((t) => ({
      pid: t.pid,
      name: t.name,
      parameters: {
        path: t.path,
        ppid: t.ppid,
        uid: 1000,
        ...(t.identifier ? { identifier: t.identifier } : {}),
      },
    }));
  }

  async enumerateApplications(): Promise<FridaApplication[]> {
    return this.engine.listApplications().map((a) => ({
      identifier: a.identifier,
      name: a.name,
      pid: a.pid,
      parameters: a.parameters,
    }));
  }

  async attach(pid: number): Promise<FridaSession> {
    const target = this.engine.get(pid);
    if (!target) throw new Error(`unable to find process with pid ${pid}`);
    this.hookTargetErrors(target);
    const session = new LocalFridaSession(this, target);
    this.sessions.add(session);
    // A session is considered attached immediately by the engine so kill()
    // notifications reach it even before the first script is created.
    this.engine.attachSession(session);
    return session;
  }

  async spawn(program: string): Promise<number> {
    return this.engine.spawn(program);
  }

  async resume(pid: number): Promise<void> {
    this.engine.resume(pid);
  }

  async kill(pid: number): Promise<void> {
    this.engine.kill(pid);
  }

  dispose(): void {
    for (const session of [...this.sessions]) {
      session.detach();
    }
    this.sessions.clear();
    this.scriptsByOwner.clear();
  }
}

/** Spawnable programs for the Lab UI / CLI. */
export const LAB_SPAWNABLE: Array<{ program: string; label: string; platform: string; description: string }> = [
  { program: "fridalab-target", label: "fridalab-target", platform: "Linux x64", description: "License-check target with real compiled x86-64 code" },
  { program: "com.fridalab.securevault", label: "com.fridalab.securevault", platform: "Android arm64", description: "SecureVault app (Java + JNI + SSL pinning)" },
  { program: "com.fridalab.ios", label: "com.fridalab.ios", platform: "iOS arm64", description: "FridaLab app (license and SSL checks)" },
  { program: "crackme64.exe", label: "crackme64.exe", platform: "Windows x64", description: "Native crackme (anti-debug + license)" },
];

export type { TargetSpec };
