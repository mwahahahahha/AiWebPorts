import { useCallback, useEffect, useRef, useState } from "react";
import { FridaCli, type CliOutputKind } from "@/local/cli.ts";
import { getLabEngine } from "@/local/targets.ts";

interface TermLine {
  text: string;
  kind: CliOutputKind | "input";
}

const COLORS: Record<TermLine["kind"], string> = {
  banner: "#ef6456",
  out: "#e7e0dd",
  err: "#ff7b72",
  dim: "#9a8b86",
  accent: "#ffa198",
  input: "#f5efed",
};

const QUICK_COMMANDS = [
  { label: "frida-ps", cmd: "frida-ps" },
  { label: "ls-devices", cmd: "frida-ls-devices" },
  { label: "frida", cmd: "frida fridalab-target" },
  { label: "trace open", cmd: 'frida-trace -i "open" fridalab-target' },
  { label: "help", cmd: "help" },
];

const WELCOME_LINES: TermLine[] = [
  { text: "Frida Web Terminal · Browser Lab (simulated device)", kind: "accent" },
  { text: "Frida 17.32.1 · frida-tools CLI/REPL emulation against the built-in lab targets", kind: "dim" },
  { text: "Try: frida-ps · frida-ls-devices · frida fridalab-target · frida-trace -i \"open\" fridalab-target · help", kind: "dim" },
  { text: "", kind: "out" },
];

export default function TerminalView() {
  const [lines, setLines] = useState<TermLine[]>(WELCOME_LINES);
  const [prompt, setPrompt] = useState("frida> ");
  const [input, setInput] = useState("");
  const cliRef = useRef<FridaCli | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef(-1);

  const pushLine = useCallback((text: string, kind: CliOutputKind | "input") => {
    if (text === "__CLEAR__") {
      setLines([]);
      return;
    }
    setLines((prev) => [...prev.slice(-1499), { text, kind }]);
  }, []);

  useEffect(() => {
    const engine = getLabEngine();
    const cli = new FridaCli(engine, {
      print: (text, kind = "out") => pushLine(text, kind),
    });
    cliRef.current = cli;
    // The initial prompt state matches FridaCli's default shell prompt; later prompt
    // changes are synced after each submit/interrupt in runCommand/handleKeyDown.
    return () => {
      cliRef.current = null;
      cli.dispose();
    };
  }, [pushLine]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lines]);

  const runCommand = useCallback(
    (raw: string) => {
      const cli = cliRef.current;
      if (!cli) return;
      const text = raw.trim();
      const currentPrompt = cli.prompt;
      if (!text) {
        setInput("");
        return;
      }
      setLines((prev) => [...prev.slice(-1499), { text: `${currentPrompt}${text}`, kind: "input" }]);
      historyRef.current = [text, ...historyRef.current.filter((h, i) => i === 0 || h !== text)].slice(0, 100);
      historyIndexRef.current = -1;
      cli.submit(text);
      setPrompt(cli.prompt);
      setInput("");
    },
    [],
  );

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const cli = cliRef.current;
    if (!cli) return;
    if (e.key === "Enter") {
      e.preventDefault();
      runCommand(input);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const history = historyRef.current;
      if (history.length === 0) return;
      const next = Math.min(historyIndexRef.current + 1, history.length - 1);
      historyIndexRef.current = next;
      setInput(history[next]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = historyIndexRef.current - 1;
      if (next < 0) {
        historyIndexRef.current = -1;
        setInput("");
      } else {
        historyIndexRef.current = next;
        setInput(historyRef.current[next] ?? "");
      }
    } else if (e.ctrlKey && e.key.toLowerCase() === "c") {
      e.preventDefault();
      if (input.trim()) {
        setInput("");
        setLines((prev) => [...prev, { text: `${cli.prompt}${input}^C`, kind: "input" }]);
      } else {
        cli.interrupt();
      }
      setPrompt(cli.prompt);
    } else if (e.ctrlKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      setLines([]);
    }
  }

  return (
    <div
      className="flex-1 flex flex-col overflow-hidden select-text"
      style={{ background: "#0b0908", color: COLORS.out }}
      onClick={() => inputRef.current?.focus()}
    >
      <div
        className="flex items-center gap-2 px-3 py-1.5 border-b text-[11px] shrink-0"
        style={{ borderColor: "#2a2220", background: "#120e0d" }}
      >
        <span className="inline-flex gap-1.5 mr-2">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#ef6456" }} />
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#d9a441" }} />
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#5c9a63" }} />
        </span>
        <span className="font-semibold tracking-wide" style={{ color: "#e7e0dd" }}>
          frida
        </span>
        <span style={{ color: "#9a8b86" }}>— Browser Lab terminal</span>
        <div className="flex-1" />
        <div className="flex items-center gap-1 flex-wrap justify-end">
          {QUICK_COMMANDS.map((q) => (
            <button
              key={q.label}
              onClick={(e) => {
                e.stopPropagation();
                runCommand(q.cmd);
                inputRef.current?.focus();
              }}
              className="px-1.5 py-0.5 rounded font-mono text-[10px] cursor-pointer"
              style={{ color: "#ffa198", border: "1px solid #3a2c29", background: "#1a1312" }}
              title={q.cmd}
            >
              {q.label}
            </button>
          ))}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setLines([]);
              inputRef.current?.focus();
            }}
            className="px-1.5 py-0.5 rounded font-mono text-[10px] cursor-pointer"
            style={{ color: "#9a8b86", border: "1px solid #3a2c29", background: "#1a1312" }}
          >
            clear
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-2 font-mono text-[12.5px] leading-[1.5]">
        {lines.map((line, i) => (
          <div
            key={i}
            className="whitespace-pre-wrap break-words"
            style={{ color: COLORS[line.kind] }}
          >
            {line.text.length > 0 ? line.text : "\u00a0"}
          </div>
        ))}
      </div>

      <div
        className="flex items-center gap-1.5 px-3 py-2 border-t shrink-0 font-mono text-[12.5px]"
        style={{ borderColor: "#2a2220", background: "#120e0d" }}
      >
        <span className="shrink-0 font-semibold" style={{ color: "#ef6456" }}>
          {prompt}
        </span>
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          autoFocus
          spellCheck={false}
          autoComplete="off"
          aria-label="Frida terminal input"
          placeholder="Type a command..."
          className="flex-1 min-w-0 bg-transparent outline-none font-mono"
          style={{ color: "#f5efed", caretColor: "#ef6456" }}
        />
        <span className="text-[10px] shrink-0 hidden sm:inline" style={{ color: "#6e5f5b" }}>
          Ctrl+C stop · Ctrl+L clear
        </span>
      </div>
    </div>
  );
}
