// Freebuff Sites worker for the angr web port.
//
// Serves the static build from env.ASSETS and adds:
// - HTTP Range (206) support for static files.
// - Cache-Control policy: long-lived for versioned payloads (wheels, images,
//   fonts), no-cache for the application shell, Python runner and JSON data.
// - A tiny /healthz endpoint for deployment checks.
// - MIME fallbacks for formats that static hosts may not label correctly
//   (WebAssembly wheels, Python sources, fonts, markdown).

const MAX_CACHE = "public, max-age=604800";
const STATIC_CACHE = "public, max-age=86400";
const NO_CACHE = "no-cache";

const MIME_BY_EXT = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".py": "text/x-python; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".whl": "application/octet-stream",
  ".bin": "application/octet-stream",
};

function cacheControlFor(pathname) {
  if (pathname.startsWith("/wheels/")) {
    return pathname === "/wheels/packages.json" ? NO_CACHE : MAX_CACHE;
  }
  if (pathname.startsWith("/assets/")) return MAX_CACHE;
  if (pathname.startsWith("/docs/screenshots/")) return STATIC_CACHE;
  return NO_CACHE;
}

function parseRange(value, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(value).trim());
  if (!m) return { invalid: true };
  if (m[1] === "" && m[2] === "") return { invalid: true };
  let start;
  let end;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= size) {
    return { invalid: true };
  }
  return { start, end };
}

async function readBodyRange(upstream, start, end) {
  const reader = upstream.body.getReader();
  const wanted = end - start + 1;
  const out = new Uint8Array(wanted);
  let pos = 0;
  let written = 0;
  try {
    while (written < wanted) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunkStart = pos;
      const chunkEnd = pos + value.byteLength - 1;
      pos += value.byteLength;
      if (chunkEnd < start) continue;
      if (chunkStart > end) break;
      const from = Math.max(start, chunkStart) - chunkStart;
      const to = Math.min(end, chunkEnd) - chunkStart;
      const slice = value.subarray(from, to + 1);
      out.set(slice, written);
      written += slice.byteLength;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* already closed */
    }
  }
  if (written !== wanted) throw new Error("short read " + written + " of " + wanted);
  return out;
}

function contentTypeFor(pathname, fallback) {
  const dot = pathname.lastIndexOf(".");
  const ext = dot >= 0 ? pathname.slice(dot).toLowerCase() : "";
  const known = MIME_BY_EXT[ext];
  if (known && (!fallback || fallback === "application/octet-stream" || fallback.startsWith("text/plain"))) {
    return known;
  }
  return fallback || known || "application/octet-stream";
}

async function serveRange(request, env, url, cacheControl) {
  let upstream;
  try {
    // Always GET upstream: Range requests need the full representation size,
    // and HEAD responses from the asset server may omit Content-Length.
    upstream = await env.ASSETS.fetch(
      new Request(url.toString(), {
        method: "GET",
        headers: { "Accept-Encoding": "identity" },
      })
    );
  } catch (err) {
    return new Response("Asset fetch failed: " + err.message, { status: 502 });
  }
  if (!upstream.ok) return upstream;

  const encoding = upstream.headers.get("Content-Encoding");
  const lengthHeader = upstream.headers.get("Content-Length");
  let total = lengthHeader === null ? -1 : Number(lengthHeader);
  let buffered = null;
  if (encoding || !Number.isFinite(total) || total < 0) {
    buffered = new Uint8Array(await upstream.arrayBuffer());
    total = buffered.byteLength;
  }
  if (!Number.isFinite(total) || total < 0) {
    return new Response("Length required", { status: 502 });
  }

  const range = parseRange(request.headers.get("Range"), total);
  const baseHeaders = {
    "Accept-Ranges": "bytes",
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
  };
  if (range.invalid) {
    return new Response(null, {
      status: 416,
      headers: Object.assign({}, baseHeaders, { "Content-Range": "bytes */" + total }),
    });
  }

  const { start, end } = range;
  const headers = Object.assign({}, baseHeaders, {
    "Content-Type": contentTypeFor(url.pathname, upstream.headers.get("Content-Type")),
    "Content-Length": String(end - start + 1),
    "Content-Range": "bytes " + start + "-" + end + "/" + total,
  });
  if (request.method === "HEAD") {
    try {
      await upstream.body?.cancel();
    } catch {
      /* ignore */
    }
    return new Response(null, { status: 206, headers });
  }
  let body;
  if (buffered) {
    body = buffered.subarray(start, end + 1);
  } else {
    try {
      body = await readBodyRange(upstream, start, end);
    } catch (err) {
      return new Response("Range read failed: " + err.message, { status: 502 });
    }
  }
  return new Response(body, { status: 206, headers });
}

async function serveAsset(request, env, url) {
  const cacheControl = cacheControlFor(url.pathname);
  if (request.headers.get("Range")) {
    return serveRange(request, env, url, cacheControl);
  }
  let upstream;
  try {
    upstream = await env.ASSETS.fetch(request);
  } catch (err) {
    return new Response("Asset fetch failed: " + err.message, { status: 502 });
  }
  if (!upstream.ok) return upstream;
  const headers = new Headers(upstream.headers);
  headers.set("Cache-Control", cacheControl);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Accept-Ranges", "bytes");
  const type = contentTypeFor(url.pathname, headers.get("Content-Type"));
  if (type) headers.set("Content-Type", type);
  return new Response(request.method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    headers,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/healthz") {
      return new Response(JSON.stringify({ ok: true, service: "angr-web-port" }) + "\n", {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed\n", {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    }
    // "/" maps to the application shell; other paths (including /docs/) are
    // served by the static asset handler.
    if (url.pathname === "/") {
      const indexUrl = new URL("/index.html", url);
      const req = new Request(indexUrl.toString(), { method: request.method, headers: request.headers });
      return serveAsset(req, env, indexUrl);
    }
    return serveAsset(request, env, url);
  },
};
