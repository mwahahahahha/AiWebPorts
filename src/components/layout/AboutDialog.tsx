import Modal from "@/components/ui/Modal.tsx";
import { useLayoutStore } from "@/stores/layout.ts";

const FRIDA_VERSION = "17.32.1";
const PORT_VERSION = "1.0.0";

const links = [
  {
    icon: "fa-brands fa-github",
    label: "Frida Web source — AiWebPorts",
    url: "https://github.com/mwahahahahha/AiWebPorts/tree/frida",
  },
  {
    icon: "fa-solid fa-code-branch",
    label: "Upstream Frida (frida/frida)",
    url: "https://github.com/frida/frida",
  },
  {
    icon: "fa-solid fa-book",
    label: "Frida Documentation",
    url: "https://frida.re/docs/home/",
  },
  {
    icon: "fa-solid fa-shield-halved",
    label: "reFrida — web IDE shell (MIT)",
    url: "https://github.com/zahidaz/refrida",
  },
  {
    icon: "fa-solid fa-plug",
    label: "frida-web-client (MIT)",
    url: "https://github.com/zahidaz/frida-web-client-browserify",
  },
];

export default function AboutDialog() {
  const setAboutOpen = useLayoutStore((s) => s.setAboutOpen);
  const logoSrc = `${import.meta.env.BASE_URL}frida-logo.svg`;

  return (
    <Modal onClose={() => setAboutOpen(false)}>
      <div
        className="rounded-lg border p-6 w-full max-w-[420px] flex flex-col items-center gap-4"
        style={{
          background: "var(--bg-primary)",
          borderColor: "var(--border)",
        }}
      >
        <div className="flex flex-col items-center gap-1.5">
          <img src={logoSrc} alt="Frida" className="h-7 w-auto" draggable={false} />
          <span className="text-[10px] font-semibold tracking-widest" style={{ color: "var(--accent-text)" }}>
            WEB PORT · FRIDA {FRIDA_VERSION}
          </span>
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            Frida Web v{PORT_VERSION}
          </span>
        </div>

        <p
          className="text-xs text-center leading-relaxed"
          style={{ color: "var(--text-secondary)" }}
        >
          A browser port of{" "}
          <a
            href="https://frida.re"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "var(--accent)" }}
          >
            Frida
          </a>
          , the dynamic instrumentation toolkit. The built-in{" "}
          <b style={{ color: "var(--text-primary)" }}>Browser Lab</b> simulates live
          Linux x64, Android arm64, iOS arm64 and Windows x64 processes with real
          compiled target code and an in-browser Frida scripting API. Connect to a real{" "}
          <code>frida-server</code> over WebSocket for OS-native instrumentation.
        </p>

        <div
          className="w-full rounded-md border px-3 py-2 text-[10px] leading-relaxed"
          style={{ borderColor: "var(--border)", background: "var(--bg-secondary)", color: "var(--text-muted)" }}
        >
          <b style={{ color: "var(--text-secondary)" }}>Honest limits:</b> browser sandboxes
          cannot inject into host OS processes. The Browser Lab is a simulated
          environment — hooks, memory, modules and threads are virtual. Real
          instrumentation requires a remote frida-server. The ObjC runtime is not
          simulated in the lab.
        </div>

        <div className="w-full flex flex-col gap-1">
          {links.map((link) => (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="hover-row flex items-center gap-2.5 px-3 py-1.5 rounded text-xs"
              style={{ color: "var(--text-secondary)" }}
            >
              <i
                className={`${link.icon} w-4 text-center`}
                style={{ color: "var(--text-muted)" }}
              />
              {link.label}
            </a>
          ))}
        </div>

        <div
          className="text-[10px] text-center leading-relaxed pt-1"
          style={{ color: "var(--text-muted)" }}
        >
          Frida is LGPL-2.0-or-later with the WxWindows exception (wxWindows Library Licence).
          <br />
          Frida Web port code is MIT licensed · &copy; {new Date().getFullYear()} Frida Web port contributors
        </div>
      </div>
    </Modal>
  );
}
