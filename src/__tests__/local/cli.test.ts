import { describe, it, expect, afterEach } from "vitest";
import { LabEngine, tickTarget } from "@/local/targets";
import { FridaCli, splitArgs, type CliOutputKind } from "@/local/cli";

interface Line {
  text: string;
  kind: CliOutputKind;
}

function setup(): { engine: LabEngine; cli: FridaCli; lines: Line[] } {
  const engine = new LabEngine(false);
  const lines: Line[] = [];
  const cli = new FridaCli(engine, { print: (text, kind = "out") => lines.push({ text, kind }) });
  cleanup.push(() => {
    cli.dispose();
    engine.dispose();
  });
  return { engine, cli, lines };
}

const cleanup: Array<() => void> = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
});

const allText = (lines: Line[]) => lines.map((l) => l.text).join("\n");

describe("terminal helpers", () => {
  it("splits arguments with quotes", () => {
    expect(splitArgs(`frida-trace -i "open" -i 'license_*' fridalab-target`)).toEqual([
      "frida-trace",
      "-i",
      "open",
      "-i",
      "license_*",
      "fridalab-target",
    ]);
  });
});

describe("FridaCli shell commands", () => {
  it("lists processes, applications and devices", () => {
    const { cli, lines } = setup();
    cli.submit("frida-ps");
    const ps = lines[lines.length - 1].text;
    expect(ps).toContain("PID");
    expect(ps).toContain("fridalab-target");
    expect(ps).toContain("4242");
    expect(ps).toContain("crackme64.exe");

    cli.submit("frida-ps -a");
    const apps = lines[lines.length - 1].text;
    expect(apps).toContain("Identifier");
    expect(apps).toContain("com.fridalab.securevault");

    cli.submit("frida-ps -j fridalab");
    const json = JSON.parse(lines[lines.length - 1].text) as Record<string, string>;
    expect(Object.values(json)).toContain("fridalab-target");

    cli.submit("frida-ls-devices");
    const devices = lines[lines.length - 1].text;
    expect(devices).toContain("local");
    expect(devices).toContain("Frida Browser Lab");

    cli.submit("frida-ps -U fridalab-");
    expect(lines[lines.length - 1].text).not.toContain("crackme64.exe");
  });

  it("kills a process and reports errors for unknown commands", () => {
    const { engine, cli, lines } = setup();
    cli.submit("frida-kill 2201");
    expect(engine.get(2201)).toBeUndefined();
    expect(lines[lines.length - 1].text).toContain("Killed bash (PID 2201).");
    cli.submit("no-such-command");
    expect(lines[lines.length - 1]).toMatchObject({ kind: "err" });
    cli.submit("frida-kill");
    expect(lines[lines.length - 1].kind).toBe("err");
  });

  it("prints help", () => {
    const { cli, lines } = setup();
    cli.submit("help");
    expect(lines[lines.length - 1].text).toContain("frida-trace");
    expect(lines[lines.length - 1].text).toContain("frida-ls-devices");
  });
});

describe("FridaCli REPL", () => {
  it("attaches, evaluates expressions, keeps REPL variables and handles magic", () => {
    const { engine, cli, lines } = setup();
    cli.submit("frida fridalab-target");
    expect(cli.mode).toBe("repl");
    expect(cli.prompt).toBe("[Local::PID::1337]-> ");
    expect(lines.some((l) => l.text.includes("A world-class dynamic instrumentation toolkit") && l.kind === "banner")).toBe(true);

    cli.submit("Process.id");
    expect(lines[lines.length - 1]).toMatchObject({ text: "1337", kind: "out" });
    cli.submit("Process.arch");
    expect(lines[lines.length - 1].text).toBe('"x64"');
    cli.submit("Module.findGlobalExportByName('open').toString()");
    expect(lines[lines.length - 1].text).toMatch(/^"0x7ffff7a0/);

    cli.submit("var answer = 40");
    expect(lines[lines.length - 1].text).toBe("40");
    cli.submit("answer + 2");
    expect(lines[lines.length - 1].text).toBe("42");

    cli.submit("1 / 0");
    expect(lines[lines.length - 1].text).toBe("Infinity");

    cli.submit("%env");
    expect(lines[lines.length - 1].text).toContain("FRIDALAB_SESSION=browser");
    cli.submit("%attach");
    expect(lines[lines.length - 1].text).toContain("fridalab-target (PID 1337)");
    cli.submit("%time");
    expect(lines[lines.length - 1].text).toBe("Timing is now on.");
    cli.submit("1 + 1");
    expect(lines[lines.length - 1].text).toMatch(/ms$/);
    cli.submit("%time");
    cli.submit("%help");
    expect(lines[lines.length - 1].text).toContain("%time");
    cli.submit("%bogus");
    expect(lines[lines.length - 1]).toMatchObject({ kind: "err" });

    // Hooks installed from the REPL see live native calls.
    cli.submit(
      `Interceptor.attach(Module.findGlobalExportByName("license_check"), { onEnter(args) { send("license=" + args[0].readUtf8String()); } });`,
    );
    tickTarget(engine.get(1337)!);
    expect(lines.some((l) => l.text.includes("license=FRD-0000-0000-0000-0000"))).toBe(true);
    cli.submit("answer?");
    expect(lines[lines.length - 1].text).toContain("Type:      Number");

    cli.submit("unknownIdentifier");
    expect(lines[lines.length - 1]).toMatchObject({ kind: "err" });
    expect(lines[lines.length - 1].text).toContain("ReferenceError");

    cli.submit("%reset");
    cli.submit("typeof answer");
    expect(lines[lines.length - 1].text).toBe('"undefined"');

    cli.submit("%exit");
    expect(cli.mode).toBe("shell");
    expect(engine.get(1337)!.hooks.size).toBe(0);
  });

  it("spawns a program with -f and kills the target from the REPL", () => {
    const { engine, cli, lines } = setup();
    cli.submit("frida -f fridalab-target");
    expect(cli.mode).toBe("repl");
    const pid = cli.repl!.target.pid;
    expect(pid).toBeGreaterThan(1337);
    expect(engine.get(pid)!.suspended).toBe(false);
    cli.submit("%kill");
    expect(cli.mode).toBe("shell");
    expect(engine.get(pid)).toBeUndefined();
    expect(lines.some((l) => l.text.includes("Killed fridalab-target"))).toBe(true);
  });

  it("leaves the REPL on interrupt", () => {
    const { cli } = setup();
    cli.submit("frida 4242");
    expect(cli.mode).toBe("repl");
    cli.submit("Java.available");
    expect(cli.prompt).toContain("4242");
    cli.interrupt();
    expect(cli.mode).toBe("shell");
  });
});

describe("FridaCli frida-trace", () => {
  it("hooks matching exports and prints live calls", () => {
    const { engine, cli, lines } = setup();
    cli.submit('frida-trace -i "license_check" -i "open" fridalab-target');
    expect(cli.mode).toBe("trace");
    expect(lines[lines.length - 1].text).toBe("Started tracing 2 functions. Press Ctrl+C to stop.");
    const target = engine.get(1337)!;
    tickTarget(target); // license_check
    tickTarget(target); // nothing
    tickTarget(target); // open
    const text = allText(lines);
    expect(text).toContain("license_check()");
    expect(text).toContain("open()");
    expect(text).toContain("TID 0x539");
    cli.interrupt();
    expect(cli.mode).toBe("shell");
    expect(target.hooks.size).toBe(0);
    expect(lines[lines.length - 1].text).toBe("Stopped tracing.");
  });

  it("supports exclude patterns and spawning with -f", () => {
    const { engine, cli, lines } = setup();
    cli.submit('frida-trace -i "license_*" -x "*serial*" -f fridalab-target');
    expect(cli.mode).toBe("trace");
    expect(lines[lines.length - 1].text).toContain("Spawned fridalab-target");
    const pid = cli.trace!.target.pid;
    expect(engine.get(pid)!.suspended).toBe(false);
    cli.interrupt();
    expect(cli.mode).toBe("shell");
  });

  it("requires a target", () => {
    const { cli, lines } = setup();
    cli.submit("frida-trace");
    expect(lines[lines.length - 1]).toMatchObject({ kind: "err" });
    expect(lines[lines.length - 1].text).toContain("usage: frida-trace");
  });
});
