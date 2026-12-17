// Freebuff Sites worker for the binwalk web port.
//
// Serves the static app from env.ASSETS and adds:
// - /healthz for deployment checks.
// - Correct MIME types and cache headers for the Wasm engine, samples and app shell.
// - Download headers for the full port source archive (used by the GitHub
//   Actions sync workflow to populate the binwalk branch).

const MIME_BY_EXT = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wasm": "application/wasm",
  ".bin": "application/octet-stream",
  ".gz": "application/gzip",
  ".tgz": "application/gzip",
};

function extOf(pathname) {
  const base = pathname.slice(pathname.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot < 0 ? "" : base.slice(dot).toLowerCase();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/healthz") {
      return Response.json({
        ok: true,
        app: "binwalk-web-port",
        engine: "binwalk 3.1.1 (wasm32-wasip1)",
      });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }

    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    const ext = extOf(url.pathname);
    if (MIME_BY_EXT[ext]) headers.set("Content-Type", MIME_BY_EXT[ext]);

    if (url.pathname.startsWith("/wasm/") || url.pathname.startsWith("/vendor/")) {
      headers.set("Cache-Control", "public, max-age=604800");
    } else if (url.pathname.startsWith("/samples/")) {
      headers.set("Cache-Control", "public, max-age=86400");
    } else if (url.pathname.startsWith("/docs/") || url.pathname.startsWith("/licenses/")) {
      headers.set("Cache-Control", "public, max-age=3600");
    } else {
      headers.set("Cache-Control", "no-cache");
    }

    if (url.pathname === "/source/binwalk-web-port-source.tar.gz") {
      headers.set("Content-Type", "application/gzip");
      headers.set("Content-Disposition", 'attachment; filename="binwalk-web-port-source.tar.gz"');
      headers.set("Cache-Control", "no-cache");
    }

    return new Response(request.method === "HEAD" ? null : response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
