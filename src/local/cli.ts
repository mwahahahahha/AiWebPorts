// Frida CLI / REPL / frida-tools emulation for the Browser Lab.
import { LabEngine, FRIDA_LAB_VERSION } from "./targets";
import type { LabTarget as Target } from "./target";
import { createScriptRuntime, type ScriptRuntime } from "./frida-api";
import { LocalFridaClient } from "./client";
import { NativePointer, UInt64, Int64 } from "./pointer";

export type CliOutputKind = "out" | "err" | "dim" | "accent" | "banner";

export interface CliIO {
  print(text: string, kind?: CliOutputKind): void;
}

interface ReplState {
  target: Target;
  owner: string;
  runtime: ScriptRuntime;
  timing: boolean;
  startedAt: number;
}

interface TraceState {
  target: Target;
  owner: string;
  startedAt: number;
  lastThread: number | null;
  count: number;
  spawned: boolean;
}

let cliCounter = 0;

export function splitArgs(input: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | null = null;
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (quote) {
      if (ch === "\\" && i + 1 < input.length) {
        cur += input[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur.length > 0) {
        out.push(cur);
        cur = "";
      }
      i++;
      continue;
    }
    if (ch === "\\" && i + 1 < input.length) {
      cur += input[i + 1];
      i += 2;
      continue;
    }
    cur += ch;
    i++;
  }
  if (cur.length > 0) out.push(cur);
  return out;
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

function table(headers: string[], rows: string[][], alignRight: Set<number> = new Set()): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (cells: string[], pad = " ") =>
    cells
      .map((c, i) => (alignRight.has(i) ? c.padStart(widths[i] + 2, pad) : `  ${c.padEnd(widths[i])}`))
      .join("")
      .trimEnd();
  const out = [line(headers)];
  out.push(widths.map((w, i) => (alignRight.has(i) ? "-".repeat(w + 2) : "  " + "-".repeat(w).padStart(w, "-"))).join("  ").trimEnd());
  for (const row of rows) out.push(line(row));
  return out.join("\n");
}

export function formatReplValue(value: unknown): string | null {
  if (value === undefined) return null;
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  if (value instanceof NativePointer) return value.toString();
  if (value instanceof UInt64 || value instanceof Int64) return value.toString();
  if (typeof value === "function") return value.toString().split("\n")[0];
  if (value instanceof ArrayBuffer) return `ArrayBuffer(${value.byteLength})`;
  if (ArrayBuffer.isView(value)) return `${value.constructor.name}(${value.byteLength})`;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  try {
    const seen = new WeakSet<object>();
    const text = JSON.stringify(
      value,
      (_key, val: unknown) => {
        if (typeof val === "bigint") return val.toString();
        if (val instanceof NativePointer) return val.toString();
        if (val instanceof UInt64 || val instanceof Int64) return val.toString();
        if (typeof val === "function") return `[Function ${val.name || "anonymous"}]`;
        if (val && typeof val === "object") {
          if (seen.has(val)) return "[Circular]";
          seen.add(val);
        }
        return val;
      },
      2,
    );
    return text ?? String(value);
  } catch {
    return String(value);
  }
}

function errorText(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}

export class FridaCli {
  readonly engine: LabEngine;
  readonly io: CliIO;
  readonly client: LocalFridaClient;
  mode: "shell" | "repl" | "trace" = "shell";
  repl: ReplState | null = null;
  trace: TraceState | null = null;
  lastTargetPid = 1337;

  constructor(engine: LabEngine, io: CliIO) {
    this.engine = engine;
    this.io = io;
    this.client = new LocalFridaClient(engine);
  }

  get prompt(): string {
    if (this.mode === "repl" && this.repl) {
      return `[Local::PID::${this.repl.target.pid}]-> `;
    }
    if (this.mode === "trace" && this.trace) {
      return `[tracing ${this.trace.target.name} - Ctrl+C to stop] `;
    }
    return "frida> ";
  }

  /** Submit a line of input to the shell, REPL or trace front-end. */
  submit(line: string): void {
    if (this.mode === "repl") {
      this.handleReplLine(line);
      return;
    }
    if (this.mode === "trace") {
      const cmd = line.trim();
      if (cmd === "exit" || cmd === "quit") {
        this.stopTrace();
      } else if (cmd.length > 0) {
        this.io.print("Tracing is active. Press Ctrl+C to stop tracing.", "dim");
      }
      return;
    }
    const trimmed = line.trim();
    if (!trimmed) return;
    const args = splitArgs(trimmed);
    const cmd = args[0];
    try {
      switch (cmd) {
        case "frida-ps":
          this.cmdPs(args.slice(1));
          break;
        case "frida-ls-devices":
          this.cmdLsDevices();
          break;
        case "frida-kill":
          this.cmdKill(args.slice(1));
          break;
        case "frida-trace":
          this.cmdTrace(args.slice(1));
          break;
        case "frida":
          this.cmdFrida(args.slice(1));
          break;
        case "help":
        case "?":
          this.printShellHelp();
          break;
        case "clear":
        case "cls":
          this.io.print("__CLEAR__", "dim");
          break;
        case "exit":
        case "quit":
          this.io.print("Use `frida` to start a REPL. Type `help` to list commands.", "dim");
          break;
        default:
          this.io.print(`${cmd}: command not found (try: frida, frida-ps, frida-ls-devices, frida-trace, frida-kill, help)`, "err");
          break;
      }
    } catch (err) {
      this.io.print(errorText(err), "err");
    }
  }

  /** Ctrl+C handling: leave REPL / stop tracing. */
  interrupt(): void {
    if (this.mode === "repl") {
      this.exitRepl("Detached.");
      return;
    }
    if (this.mode === "trace") {
      this.stopTrace();
      return;
    }
    this.io.print("^C", "dim");
  }

  dispose(): void {
    if (this.mode === "repl") this.exitRepl(null);
    if (this.mode === "trace") this.stopTrace();
    this.client.dispose();
  }

  private printShellHelp(): void {
    this.io.print(
      [
        "Frida Web — Browser Lab terminal (Frida " + FRIDA_LAB_VERSION + ")",
        "",
        "  frida-ps [-a] [-j] [filter]              List processes or installed applications",
        "  frida-ls-devices                         List available devices",
        "  frida [-f PROGRAM] [PID|NAME]            Attach and start the Frida REPL",
        "  frida-trace [-i PATTERN]... [-x PATTERN] [-f PROGRAM] [PID|NAME]",
        "                                           Trace exported functions",
        "  frida-kill PID|NAME                      Kill a process",
        "  help                                     Show this help",
        "  clear                                    Clear the terminal",
        "",
        "Examples:",
        "  frida -f fridalab-target               Spawn and attach to the lab target",
        "  frida 4242                             Attach to com.fridalab.securevault",
        "  frida-trace -i \"open\" -i \"license_*\" fridalab-target",
        "  Java.available                         (inside the REPL)",
      ].join("\n"),
      "out",
    );
  }

  private resolveTarget(token: string): Target {
    const asNum = Number(token);
    if (Number.isInteger(asNum) && asNum > 0) {
      const byPid = this.engine.get(asNum);
      if (byPid) return byPid;
    }
    const list = this.engine.list();
    const exact = list.find((t) => t.name === token || t.identifier === token);
    if (exact) return exact;
    const lower = token.toLowerCase();
    const partial = list.find((t) => t.name.toLowerCase().includes(lower) || (t.identifier ?? "").toLowerCase().includes(lower));
    if (partial) return partial;
    throw new Error(`unable to find process '${token}'`);
  }

  private cmdPs(args: string[]): void {
    let apps = false;
    let json = false;
    const filters: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "-U" || a === "--usb" || a === "-D" || a === "-d" || a === "-O" || a === "--stdio") continue;
      if (a === "-H" || a === "--host" || a === "--device" || a === "-h") {
        i++;
        continue;
      }
      if (a === "-a" || a === "--applications") {
        apps = true;
        continue;
      }
      if (a === "-i" || a === "--installed") {
        apps = true;
        continue;
      }
      if (a === "-j" || a === "--json") {
        json = true;
        continue;
      }
      if (a.startsWith("-")) {
        throw new Error(`frida-ps: unrecognized option '${a}'`);
      }
      filters.push(a);
    }
    const filter = filters.join(" ").toLowerCase();
    if (apps) {
      let rows = this.engine.listApplications();
      if (filter) {
        rows = rows.filter((a) => a.name.toLowerCase().includes(filter) || a.identifier.toLowerCase().includes(filter));
      }
      if (json) {
        this.io.print(JSON.stringify(rows.map((a) => ({ pid: a.pid, identifier: a.identifier, name: a.name })), null, 2), "out");
        return;
      }
      const body = rows.map((a) => [String(a.pid), a.identifier, a.name]);
      this.io.print(table(["PID", "Identifier", "Name"], body), "out");
      return;
    }
    let procs = this.engine.list();
    if (filter) procs = procs.filter((p) => p.name.toLowerCase().includes(filter) || String(p.pid).includes(filter));
    if (json) {
      const obj: Record<string, string> = {};
      for (const p of procs) obj[String(p.pid)] = p.name;
      this.io.print(JSON.stringify(obj, null, 2), "out");
      return;
    }
    const body = procs.map((p) => [String(p.pid), p.name]);
    this.io.print(table(["PID", "Name"], body), "out");
  }

  private cmdLsDevices(): void {
    const rows = [["local", "local", "Frida Browser Lab", "Linux x64 (simulated)"]];
    this.io.print(table(["Id", "Type", "Name", "OS"], rows), "out");
  }

  private cmdKill(args: string[]): void {
    const rest: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "-U" || a === "--usb") continue;
      if (a === "-H" || a === "--host" || a === "-D" || a === "--device") {
        i++;
        continue;
      }
      rest.push(a);
    }
    if (rest.length === 0) throw new Error("usage: frida-kill [options] target");
    const target = this.resolveTarget(rest[0]);
    if (this.repl && this.repl.target.pid === target.pid) {
      this.exitRepl(null);
    }
    this.engine.kill(target.pid);
    this.io.print(`Killed ${target.name} (PID ${target.pid}).`, "dim");
  }

  private startRepl(target: Target): void {
    const owner = `cli-repl-${++cliCounter}`;
    const runtime = createScriptRuntime({
      target,
      owner,
      send: (payload) => {
        const text = formatReplValue(payload);
        this.io.print(text === null ? "undefined" : text, "out");
      },
      log: (level, text) => {
        const prefix = level === "error" ? "[error] " : level === "warning" ? "[warn] " : "";
        this.io.print(prefix + text, level === "error" ? "err" : "out");
      },
      reportError: (err) => this.io.print(errorText(err), "err"),
    });
    this.repl = { target, owner, runtime, timing: false, startedAt: Date.now() };
    this.lastTargetPid = target.pid;
    this.mode = "repl";
    this.printReplBanner(target);
  }

  private printReplBanner(target: Target): void {
    this.io.print(
      [
        "     ____",
        `    / _  |   Frida ${FRIDA_LAB_VERSION} - A world-class dynamic instrumentation toolkit`,
        "   | (_| |",
        "    > _  |   Commands:",
        "   /_/ |_|       help      -> Displays the help system",
        "   . . . .       object?   -> Display information about 'object'",
        "   . . . .       exit/quit -> Exit",
        "   . . . .",
        "   . . . .   Prefer a GUI? Luma is the official Frida app, with a live REPL,",
        "   . . . .   persistent sessions & collaboration. https://luma.frida.re/",
      ].join("\n"),
      "banner",
    );
    this.io.print(
      `Connected to Browser Lab — simulated device (${target.name}, PID ${target.pid}, ${target.arch})`,
      "dim",
    );
  }

  private exitRepl(message: string | null): void {
    if (!this.repl) return;
    const { runtime, target } = this.repl;
    try {
      runtime.unload();
    } catch {
      // ignore
    }
    this.repl = null;
    this.mode = "shell";
    if (message) this.io.print(message, "dim");
    else this.io.print(`Detached from ${target.name} (PID ${target.pid}).`, "dim");
  }

  private handleReplLine(line: string): void {
    const state = this.repl;
    if (!state) return;
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed === "exit" || trimmed === "quit") {
      this.exitRepl(null);
      return;
    }
    if (trimmed === "help") {
      this.io.print(
        [
          "Commands:",
          "  help      -> Displays the help system",
          "  exit/quit -> Exit",
          "  %help     -> List magic commands",
          "  <object>? -> Display information about 'object'",
        ].join("\n"),
        "out",
      );
      return;
    }
    if (trimmed.startsWith("%")) {
      this.handleMagic(trimmed);
      return;
    }
    if (trimmed.endsWith("?")) {
      this.printObjectHelp(trimmed.slice(0, -1).trim());
      return;
    }
    const started = performance.now();
    try {
      const decl = trimmed.match(/^(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*(?:=\s*([\s\S]*?))?;?$/);
      if (decl && (decl[2] === undefined || !/[;\n]/.test(decl[2]))) {
        const name = decl[1];
        let value: unknown = undefined;
        if (decl[2] !== undefined && decl[2].trim().length > 0) {
          value = state.runtime.evaluate(decl[2]);
        }
        state.runtime.setReplVar(name, value);
        const text = formatReplValue(value);
        if (text !== null) this.io.print(text, "out");
      } else {
        try {
          const value = state.runtime.evaluate(trimmed);
          const text = formatReplValue(value);
          if (text !== null) this.io.print(text, "out");
        } catch (err) {
          if (err instanceof SyntaxError) {
            // Not a single expression: execute as script statements.
            state.runtime.run(trimmed);
          } else {
            throw err;
          }
        }
      }
      if (state.timing) {
        this.io.print(`${(performance.now() - started).toFixed(3)} ms`, "dim");
      }
    } catch (err) {
      this.io.print(errorText(err), "err");
    }
  }

  private printObjectHelp(expr: string): void {
    const state = this.repl;
    if (!state) return;
    try {
      const value = state.runtime.evaluate(expr);
      const type = typeof value;
      const lines: string[] = [];
      if (type === "function") {
        lines.push("Type:      Function");
        lines.push(`Signature: ${(value as (...a: unknown[]) => unknown).name || "anonymous"}()`);
        lines.push("Docstring: #TODO :)");
      } else if (type === "object" && value !== null) {
        lines.push("Type:      Object");
        const keys = Object.keys(value as object);
        if (keys.length > 0) lines.push(`Properties: ${keys.join(", ")}`);
        lines.push("Docstring: #TODO :)");
      } else if (type === "string") {
        lines.push("Type:      String");
        lines.push(`Text:      ${String(value)}`);
        lines.push("Docstring: #TODO :)");
      } else if (type === "boolean") {
        lines.push("Type:      Boolean");
        lines.push("Docstring: #TODO :)");
      } else {
        const label = type === "number" ? "Number" : type === "bigint" ? "BigInt" : type === "undefined" ? "Undefined" : type;
        lines.push(`Type:      ${label}`);
        lines.push("Docstring: #TODO :)");
      }
      this.io.print(lines.join("\n"), "out");
    } catch (err) {
      this.io.print(errorText(err), "err");
    }
  }

  private handleMagic(line: string): void {
    const state = this.repl;
    if (!state) return;
    const parts = splitArgs(line.slice(1));
    const cmd = parts[0] ?? "";
    const rest = parts.slice(1);
    switch (cmd) {
      case "help":
        this.io.print(
          [
            "Magic commands",
            "==============",
            "%help      -> Displays the help system",
            "%time      -> Toggle timing of expressions",
            "%env       -> Show process environment",
            "%reset     -> Clear REPL variables",
            "%attach    -> Show the attached target",
            "%kill      -> Kill the current target and leave the REPL",
            "%exit      -> Exit the REPL",
          ].join("\n"),
          "out",
        );
        break;
      case "time":
        state.timing = !state.timing;
        this.io.print(state.timing ? "Timing is now on." : "Timing is now off.", "dim");
        break;
      case "env": {
        const env = state.target.env;
        this.io.print(Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n"), "out");
        break;
      }
      case "reset":
        state.runtime.resetReplVars();
        this.io.print("REPL variables cleared.", "dim");
        break;
      case "attach":
        this.io.print(`${state.target.name} (PID ${state.target.pid}) — ${state.target.path}`, "out");
        break;
      case "kill": {
        const target = state.target;
        this.exitRepl(null);
        this.engine.kill(target.pid);
        this.io.print(`Killed ${target.name} (PID ${target.pid}).`, "dim");
        break;
      }
      case "exit":
      case "quit":
        this.exitRepl(null);
        break;
      case "load":
      case "reload":
      case "unload":
        this.io.print(`%${cmd}: loading external script files is not available in the Browser Lab terminal. Use the Scripts editor instead.`, "err");
        break;
      default:
        if (rest.length > 0) {
          this.io.print(`Unknown magic command: %${cmd}`, "err");
        } else {
          this.io.print(`Unknown magic command: %${cmd}`, "err");
        }
        break;
    }
  }

  private cmdFrida(args: string[]): void {
    let program: string | undefined;
    let nameTarget: string | undefined;
    let pidTarget: string | undefined;
    let positional: string | undefined;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "-U" || a === "--usb" || a === "-q" || a === "--quiet" || a === "--eternalize") continue;
      if (a === "-H" || a === "--host" || a === "-D" || a === "--device" || a === "--runtime" || a === "-O" || a === "--options-file") {
        i++;
        continue;
      }
      if (a.startsWith("--runtime=")) continue;
      if (a === "-f" || a === "--file") {
        program = args[++i];
        continue;
      }
      if (a.startsWith("--file=")) {
        program = a.slice("--file=".length);
        continue;
      }
      if (a === "-n" || a === "--attach-name") {
        nameTarget = args[++i];
        continue;
      }
      if (a === "-p" || a === "--attach-pid") {
        pidTarget = args[++i];
        continue;
      }
      if (a === "-l" || a === "--load" || a === "-e" || a === "--eval" || a === "--cmodule") {
        // Parsed so the command does not fail; script loading itself is done in the editor.
        i++;
        continue;
      }
      if (a.startsWith("-")) continue;
      if (!positional) positional = a;
    }
    let target: Target;
    if (program) {
      const pid = this.engine.spawn(program);
      this.engine.resume(pid);
      target = this.engine.get(pid)!;
    } else if (nameTarget) {
      target = this.resolveTarget(nameTarget);
    } else if (pidTarget) {
      target = this.resolveTarget(pidTarget);
    } else if (positional) {
      target = this.resolveTarget(positional);
    } else if (this.engine.get(this.lastTargetPid)) {
      target = this.engine.get(this.lastTargetPid)!;
    } else {
      target = this.resolveTarget("fridalab-target");
    }
    this.startRepl(target);
  }

  private cmdTrace(args: string[]): void {
    const includes: Array<{ module: string; symbol: string }> = [];
    const excludes: Array<{ module: string; symbol: string }> = [];
    let program: string | undefined;
    let pidOption: string | undefined;
    let nameOption: string | undefined;
    const positional: string[] = [];
    const parsePattern = (value: string): { module: string; symbol: string } => {
      const bang = value.indexOf("!");
      return bang >= 0 ? { module: value.slice(0, bang), symbol: value.slice(bang + 1) } : { module: "*", symbol: value };
    };
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "-i" || a === "--include") {
        includes.push(parsePattern(args[++i] ?? ""));
        continue;
      }
      if (a === "-x" || a === "--exclude") {
        excludes.push(parsePattern(args[++i] ?? ""));
        continue;
      }
      if (a === "-I" || a === "--include-module") {
        includes.push({ module: args[++i] ?? "*", symbol: "*" });
        continue;
      }
      if (a === "-f" || a === "--file") {
        program = args[++i];
        continue;
      }
      if (a === "-p" || a === "--attach-pid") {
        pidOption = args[++i];
        continue;
      }
      if (a === "-n" || a === "--attach-name") {
        nameOption = args[++i];
        continue;
      }
      if (a === "-U" || a === "--usb" || a === "--quiet" || a === "-q" || a === "-a" || a === "--auto-start" || a === "--runtime=qjs" || a === "--runtime=v8") continue;
      if (a === "-H" || a === "--host" || a === "-D" || a === "--device" || a === "-O" || a === "--options-file" || a === "-T" || a === "--include-imports" || a === "--include-module-imports" || a === "--include-objc-method" || a === "--include-swift-func" || a === "--include-java-method" || a === "--include-debug-symbol") {
        if (a === "-H" || a === "--host" || a === "-D" || a === "--device" || a === "-O" || a === "--options-file") i++;
        continue;
      }
      if (a === "-e" || a === "--eval") {
        i++;
        continue;
      }
      if (a.startsWith("-")) continue;
      positional.push(a);
    }
    let target: Target;
    let spawned = false;
    if (program) {
      const pid = this.engine.spawn(program);
      this.engine.resume(pid);
      target = this.engine.get(pid)!;
      spawned = true;
    } else if (pidOption) {
      target = this.resolveTarget(pidOption);
    } else if (nameOption) {
      target = this.resolveTarget(nameOption);
    } else if (positional.length > 0) {
      target = this.resolveTarget(positional[0]);
    } else {
      throw new Error("usage: frida-trace [options] target");
    }
    if (this.trace) this.stopTrace();
    if (this.repl) this.exitRepl(null);

    const owner = `cli-trace-${++cliCounter}`;
    const matched: Array<{ name: string; address: bigint }> = [];
    const seen = new Set<string>();
    if (includes.length > 0) {
      for (const mod of target.modules) {
        for (const exp of mod.exports) {
          if (exp.type !== "function") continue;
          const incOk = includes.some((p) => (globMatch(p.module, mod.name) || globMatch(p.module, mod.path.split(/[\\/]/).pop() ?? "")) && globMatch(p.symbol, exp.name));
          if (!incOk) continue;
          const exc = excludes.some((p) => (globMatch(p.module, mod.name) || globMatch(p.module, mod.path.split(/[\\/]/).pop() ?? "")) && globMatch(p.symbol, exp.name));
          if (exc) continue;
          const key = `${exp.address.toString(16)}:${exp.name}`;
          if (seen.has(key)) continue;
          seen.add(key);
          matched.push({ name: exp.name, address: exp.address });
        }
      }
    }
    const trace: TraceState = { target, owner, startedAt: Date.now(), lastThread: null, count: matched.length, spawned };
    for (const fn of matched) {
      target.addHook(owner, fn.address, {
        onEnter: () => {
          if (!this.trace || this.trace.owner !== owner) return;
          const elapsed = Date.now() - trace.startedAt;
          if (trace.lastThread !== target.pid) {
            trace.lastThread = target.pid;
            this.io.print(`           /* TID 0x${target.pid.toString(16)} */`, "dim");
          }
          this.io.print(`${String(elapsed).padStart(6)} ms  ${fn.name}()`, "out");
        },
      });
    }
    this.trace = trace;
    this.mode = "trace";
    this.lastTargetPid = target.pid;
    const plural = matched.length === 1 ? "" : "s";
    this.io.print(`Started tracing ${matched.length} function${plural}. Press Ctrl+C to stop.`, "dim");
    if (spawned) {
      this.io.print(`Spawned ${target.name} (PID ${target.pid}) — live calls will appear below.`, "dim");
    }
  }

  private stopTrace(): void {
    if (!this.trace) return;
    const { target, owner } = this.trace;
    target.removeOwner(owner);
    this.trace = null;
    this.mode = "shell";
    this.io.print("Stopped tracing.", "dim");
  }
}

