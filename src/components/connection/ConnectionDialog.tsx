import { useState } from "react";
import { useConnectionStore, LAB_HOST } from "@/stores/connection.ts";
import { useProcessesStore } from "@/stores/processes.ts";
import { useLayoutStore } from "@/stores/layout.ts";
import Modal from "@/components/ui/Modal.tsx";

export default function ConnectionDialog() {
  const {
    serverUrl,
    setServerUrl,
    tls,
    setTls,
    authToken,
    setAuthToken,
    connected,
    busy,
    connect,
    connectToLab,
    disconnect,
  } = useConnectionStore();
  const setProcesses = useProcessesStore((s) => s.setProcesses);
  const refreshApplications = useProcessesStore((s) => s.refreshApplications);
  const { setConnectionDialogOpen, setProcessPickerOpen } = useLayoutStore();
  const isLabConnected = connected && serverUrl === LAB_HOST;
  const [remoteUrl, setRemoteUrl] = useState(serverUrl === LAB_HOST ? "127.0.0.1:27042" : serverUrl);

  function close() {
    setConnectionDialogOpen(false);
  }

  async function finishConnect(processes: Awaited<ReturnType<typeof connect>>) {
    if (processes) {
      setProcesses(processes);
      refreshApplications();
      close();
      setProcessPickerOpen(true);
    }
  }

  async function handleConnect() {
    const next = remoteUrl.trim();
    if (!next) return;
    setServerUrl(next);
    await finishConnect(await connect());
  }

  async function handleConnectLab() {
    await finishConnect(await connectToLab());
  }

  function handleDisconnect() {
    disconnect();
    close();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !connected && !busy) {
      handleConnect();
    }
  }

  return (
    <Modal onClose={close}>
      <div
        className="rounded-lg border p-5 w-full max-w-[420px]"
        style={{ background: "var(--bg-primary)", borderColor: "var(--border)" }}
      >
      <div className="flex items-center justify-between mb-4">
        <span
          className="text-sm font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          {connected ? "Connection" : "Connect to Device"}
        </span>
        <button
          onClick={close}
          className="text-sm px-1"
          style={{ color: "var(--text-muted)" }}
        >
          <i className="fa-solid fa-xmark" />
        </button>
      </div>

      <div className="flex flex-col gap-4">
        <div
          className="rounded-lg border p-3 flex flex-col gap-2"
          style={{
            borderColor: isLabConnected ? "var(--accent)" : "var(--border)",
            background: "var(--bg-secondary)",
          }}
        >
          <div className="flex items-center gap-2">
            <i className="fa-solid fa-flask" style={{ color: "var(--accent-text)", fontSize: 12 }} />
            <span className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
              Frida Browser Lab
            </span>
            <span
              className="text-[9px] font-semibold tracking-wide px-1.5 py-px rounded"
              style={{ color: "var(--accent-text)", border: "1px solid var(--accent)", background: "var(--accent-soft)" }}
            >
              SIMULATED
            </span>
            {isLabConnected && (
              <span className="text-[10px] flex items-center gap-1" style={{ color: "#22c55e" }}>
                <span className="inline-block w-1.5 h-1.5 rounded-full" style={{ background: "#22c55e" }} />
                Connected
              </span>
            )}
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
            Built-in lab device with live simulated targets:{" "}
            <b style={{ color: "var(--text-secondary)" }}>fridalab-target</b> (Linux x64, PID 1337),{" "}
            <b style={{ color: "var(--text-secondary)" }}>com.fridalab.securevault</b> (Android arm64),{" "}
            <b style={{ color: "var(--text-secondary)" }}>FridaLab</b> (iOS arm64) and{" "}
            <b style={{ color: "var(--text-secondary)" }}>crackme64.exe</b> (Windows x64).
            Browser sandboxes cannot attach to OS processes — this lab simulates them
            with real compiled target code and an in-browser Frida scripting API.
          </p>
          {isLabConnected ? (
            <button
              onClick={handleDisconnect}
              className="text-xs px-3 py-1.5 rounded font-medium text-white bg-red-600 hover:bg-red-700 w-full cursor-pointer"
            >
              Disconnect from Browser Lab
            </button>
          ) : (
            <button
              onClick={handleConnectLab}
              disabled={busy}
              className={`text-xs px-3 py-1.5 rounded font-medium text-white w-full cursor-pointer ${busy ? "loading" : ""}`}
              style={{ background: "var(--accent)" }}
            >
              {busy ? "Connecting..." : "Use Browser Lab"}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex-1 h-px" style={{ background: "var(--border)" }} />
          <span className="text-[10px] uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
            Or connect to a real frida-server
          </span>
          <div className="flex-1 h-px" style={{ background: "var(--border)" }} />
        </div>

        <div>
          <label
            className="block text-xs mb-1"
            style={{ color: "var(--text-secondary)" }}
          >
            Server Address
          </label>
          <input
            type="text"
            value={remoteUrl}
            onChange={(e) => setRemoteUrl(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="host:port"
            disabled={connected}
            className="text-xs px-2.5 py-1.5 rounded border outline-none w-full"
            style={{
              background: "var(--bg-input)",
              borderColor: "var(--border)",
              color: "var(--text-primary)",
            }}
          />
        </div>

        <div className="flex gap-2">
          <div className="flex-1">
            <label
              className="block text-xs mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              TLS
            </label>
            <select
              value={tls}
              onChange={(e) => setTls(e.target.value)}
              disabled={connected}
              className="text-xs px-2 py-1.5 rounded border outline-none w-full"
              style={{
                background: "var(--bg-input)",
                borderColor: "var(--border)",
                color: "var(--text-primary)",
              }}
            >
              <option value="disabled">Off</option>
              <option value="enabled">On</option>
              <option value="auto">Auto</option>
            </select>
          </div>
          <div className="flex-1">
            <label
              className="block text-xs mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              Auth Token
            </label>
            <input
              type="password"
              value={authToken}
              onChange={(e) => setAuthToken(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Optional"
              disabled={connected}
              className="text-xs px-2.5 py-1.5 rounded border outline-none w-full"
              style={{
                background: "var(--bg-input)",
                borderColor: "var(--border)",
                color: "var(--text-primary)",
              }}
            />
          </div>
        </div>

        {!connected ? (
          <button
            onClick={handleConnect}
            disabled={busy}
            className={`text-xs px-3 py-2 rounded font-medium w-full cursor-pointer ${busy ? "loading" : ""}`}
            style={{ background: "var(--bg-input)", color: "var(--text-primary)", border: "1px solid var(--border)" }}
          >
            Connect to frida-server
          </button>
        ) : (
          <button
            onClick={handleDisconnect}
            className="text-xs px-3 py-2 rounded font-medium text-white bg-red-600 hover:bg-red-700 w-full cursor-pointer"
          >
            Disconnect
          </button>
        )}
      </div>
      </div>
    </Modal>
  );
}
