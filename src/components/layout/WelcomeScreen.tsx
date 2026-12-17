import { useLayoutStore } from "@/stores/layout.ts";
import { useConnectionStore, LAB_HOST } from "@/stores/connection.ts";
import { TEMPLATES } from "@/lib/templates.ts";
import { useIsMobile } from "@/hooks/useIsMobile.ts";

interface Props {
  onLoadScript: (name: string, code: string) => void;
}

const QUICK_START_STEPS = [
  {
    step: "1",
    title: "Browser Lab is live",
    desc: "The built-in simulated device is connected and attached to fridalab-target (PID 1337). Linux, Android, iOS and Windows targets are all live.",
  },
  {
    step: "2",
    title: "Pick a template",
    desc: "Native hooks, Java hooks, SSL pinning bypass, Stalker and tracing templates are included.",
  },
  {
    step: "3",
    title: "Press Run",
    desc: "The starter script hooks license_check and forces it to return 1 on the next live call.",
  },
  {
    step: "4",
    title: "Try the terminal",
    desc: "Use the Terminal button in the title bar for the Frida CLI/REPL: frida-ps, frida-trace, frida-ls-devices and frida.",
    code: "frida-trace -i \"open\" fridalab-target",
  },
];

const FEATURED_TEMPLATES = ["hello", "hook-native", "stalker", "crypto-trace", "network-trace", "anti-debug"];

const SHORTCUTS = [
  { keys: "Ctrl+Enter", action: "Run script" },
  { keys: "Ctrl+P", action: "Command palette" },
  { keys: "Ctrl+B", action: "Toggle sidebar" },
  { keys: "Ctrl+`", action: "Toggle console" },
  { keys: "Ctrl+S", action: "Save to library" },
  { keys: "Ctrl+O", action: "Open file" },
];

export default function WelcomeScreen({ onLoadScript }: Props) {
  const setConnectionDialogOpen = useLayoutStore((s) => s.setConnectionDialogOpen);
  const setViewMode = useLayoutStore((s) => s.setViewMode);
  const connected = useConnectionStore((s) => s.connected);
  const serverUrl = useConnectionStore((s) => s.serverUrl);
  const isMobile = useIsMobile();
  const logoSrc = `${import.meta.env.BASE_URL}frida-logo.svg`;

  function loadTemplate(key: string) {
    const t = TEMPLATES[key];
    if (t) {
      onLoadScript(t.label, t.code);
    }
  }

  return (
    <div
      className={`h-full overflow-y-auto py-8 ${isMobile ? "px-4" : "px-8"}`}
      style={{ background: "var(--bg-primary)" }}
    >
      <div className="max-w-2xl mx-auto">
        <div className="mb-7">
          <div className="flex items-center gap-2.5 mb-2">
            <img src={logoSrc} alt="Frida" className="h-8 w-auto" draggable={false} />
            <span
              className="text-[10px] font-semibold tracking-widest px-1.5 py-0.5 rounded"
              style={{
                color: "var(--accent-text)",
                border: "1px solid var(--accent)",
                background: "var(--accent-soft)",
              }}
            >
              WEB
            </span>
          </div>
          <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            Frida for the browser. Instrument live processes in the built-in{" "}
            <b style={{ color: "var(--text-primary)" }}>Browser Lab</b> — a simulated
            x86-64/arm64 environment backed by real compiled target code — or connect
            to a real <code>frida-server</code> over WebSocket.
          </p>
        </div>

        {!connected ? (
          <div
            className="rounded-lg border p-4 mb-7 flex items-center justify-between gap-3 flex-wrap"
            style={{
              background: "var(--bg-secondary)",
              borderColor: "var(--accent)",
              borderStyle: "dashed",
            }}
          >
            <div>
              <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                Not connected
              </p>
              <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                Start the built-in Browser Lab, or connect to a remote frida-server.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setViewMode("terminal")}
                className="px-3 py-1.5 rounded text-xs font-medium cursor-pointer"
                style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
              >
                Open Terminal
              </button>
              <button
                onClick={() => setConnectionDialogOpen(true)}
                className="px-4 py-1.5 rounded text-xs font-medium cursor-pointer"
                style={{
                  background: "var(--accent)",
                  color: "#fff",
                }}
              >
                Connect
              </button>
            </div>
          </div>
        ) : (
          <div
            className="rounded-lg border p-3 mb-7 flex items-center gap-2.5 flex-wrap"
            style={{ background: "var(--bg-secondary)", borderColor: "var(--border)" }}
          >
            <span className="inline-block w-2 h-2 rounded-full" style={{ background: "#22c55e" }} />
            <span className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>
              {serverUrl === LAB_HOST ? "Browser Lab connected (simulated device)" : `Connected to ${serverUrl}`}
            </span>
            <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              {serverUrl === LAB_HOST
                ? "fridalab-target (PID 1337) is attached automatically."
                : "Pick a process from Attach to start instrumenting."}
            </span>
            <div className="flex-1" />
            <button
              onClick={() => setConnectionDialogOpen(true)}
              className="text-[11px] px-2 py-1 rounded cursor-pointer"
              style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
            >
              Manage connection
            </button>
          </div>
        )}

        <div className="mb-7">
          <h2
            className="text-xs font-semibold uppercase tracking-wide mb-3"
            style={{ color: "var(--text-muted)" }}
          >
            Quick Start
          </h2>
          <div className={`grid ${isMobile ? "grid-cols-1" : "grid-cols-2"} gap-3`}>
            {QUICK_START_STEPS.map((s) => (
              <div
                key={s.step}
                className="rounded-lg border p-3"
                style={{
                  background: "var(--bg-secondary)",
                  borderColor: "var(--border)",
                }}
              >
                <div className="flex items-start gap-2.5">
                  <span
                    className="text-xs font-bold w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5"
                    style={{
                      background: "var(--accent)",
                      color: "#fff",
                    }}
                  >
                    {s.step}
                  </span>
                  <div>
                    <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>
                      {s.title}
                    </p>
                    <p className="text-[11px] mt-0.5 leading-relaxed" style={{ color: "var(--text-muted)" }}>
                      {s.desc}
                    </p>
                    {s.code && (
                      <code
                        className="text-[10px] mt-1.5 block px-2 py-1 rounded break-all"
                        style={{
                          background: "var(--bg-primary)",
                          color: "var(--accent-text)",
                        }}
                      >
                        {s.code}
                      </code>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mb-7">
          <h2
            className="text-xs font-semibold uppercase tracking-wide mb-3"
            style={{ color: "var(--text-muted)" }}
          >
            Templates
          </h2>
          <div className={`grid ${isMobile ? "grid-cols-2" : "grid-cols-3"} gap-2`}>
            {FEATURED_TEMPLATES.map((key) => {
              const t = TEMPLATES[key];
              if (!t) return null;
              return (
                <button
                  key={key}
                  onClick={() => loadTemplate(key)}
                  className="hover-row text-left rounded-lg border p-2.5 transition-colors cursor-pointer"
                  style={{
                    borderColor: "var(--border)",
                    background: "var(--bg-secondary)",
                  }}
                >
                  <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>
                    {t.label}
                  </p>
                  <p className="text-[10px] mt-0.5 truncate" style={{ color: "var(--text-muted)" }}>
                    {t.code.split("\n")[0]}
                  </p>
                </button>
              );
            })}
          </div>
          <p className="text-[10px] mt-2" style={{ color: "var(--text-muted)" }}>
            Android templates (Java hooks, SSL pinning bypass, root bypass, SharedPreferences)
            target <code>com.fridalab.securevault</code> (PID 4242). Attach to it first.
          </p>
        </div>

        <div>
          <h2
            className="text-xs font-semibold uppercase tracking-wide mb-3"
            style={{ color: "var(--text-muted)" }}
          >
            Keyboard Shortcuts
          </h2>
          <div className="rounded-lg border overflow-hidden" style={{ borderColor: "var(--border)" }}>
            {SHORTCUTS.map((s, i) => (
              <div
                key={s.keys}
                className="flex items-center justify-between px-3 py-1.5"
                style={{
                  background: i % 2 === 0 ? "var(--bg-secondary)" : "var(--bg-primary)",
                }}
              >
                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                  {s.action}
                </span>
                <kbd
                  className="text-[10px] px-1.5 py-0.5 rounded border"
                  style={{
                    background: "var(--bg-primary)",
                    borderColor: "var(--border)",
                    color: "var(--text-muted)",
                  }}
                >
                  {s.keys}
                </kbd>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
