// Freebuff Sites worker for the Ghidra 12.2 web port.
//
// - Serves the static site from env.ASSETS.
// - Adds HTTP Range (206) support for static files. CheerpJ probes every
//   /app file with "Range: bytes=0-0" and reads class-path JAR blocks with
//   Range requests; env.ASSETS.fetch ignores Range and returns 200.
// - Redirects extensionless directory paths to end with "/" (CheerpJ detects
//   Java directories from a redirect to a trailing-slash URL).
// - Serves /ghidra-web.jar as one virtual file rebuilt from sub-25 MiB parts.
//   Static asset hosting limits one file to 25 MiB; the real 75.7 MiB fat JAR
//   is split by scripts/package_site.py and reassembled here for GET, HEAD and
//   single HTTP Range (206) requests.

const JAR_PATH = "/ghidra-web.jar";
const JAR_META_PATH = "/ghidra-web.jar.parts.json";
const JAR_BUFFER_LIMIT = 8 * 1024 * 1024;

const metaCache = new Map();

function loadMeta(env, origin) {
  let promise = metaCache.get(origin);
  if (!promise) {
    promise = env.ASSETS
      .fetch(new Request(new URL(JAR_META_PATH, origin)))
      .then(async (res) => {
        if (!res.ok) throw new Error("JAR metadata HTTP " + res.status);
        return res.json();
      })
      .catch((err) => {
        metaCache.delete(origin);
        throw err;
      });
    metaCache.set(origin, promise);
  }
  return promise;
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

// ---------------------------------------------------------------- virtual JAR

async function fetchPart(env, origin, part, localStart, localEnd) {
  const fullPart = localStart === 0 && localEnd === part.size - 1;
  const headers = new Headers();
  if (!fullPart) headers.set("Range", "bytes=" + localStart + "-" + localEnd);
  const res = await env.ASSETS.fetch(new Request(new URL(part.path, origin), { headers }));
  if (res.status === 206) return res.body;
  if (res.status !== 200) throw new Error("JAR part " + part.path + " HTTP " + res.status);
  if (fullPart) return res.body;
  // The asset server ignored Range: read the part and slice it here.
  const buf = await res.arrayBuffer();
  return new Blob([buf.slice(localStart, localEnd + 1)]).stream();
}

async function* iterateJar(meta, env, origin, start, end) {
  let offset = start;
  while (offset <= end) {
    const part = meta.parts.find((p) => offset >= p.offset && offset < p.offset + p.size);
    if (!part) throw new Error("JAR part map does not cover byte " + offset);
    const partEnd = Math.min(end, part.offset + part.size - 1);
    const body = await fetchPart(env, origin, part, offset - part.offset, partEnd - part.offset);
    const reader = body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        yield value;
      }
    } finally {
      try {
        await reader.cancel();
      } catch {
        /* already closed */
      }
    }
    offset = partEnd + 1;
  }
}

function partStream(meta, env, origin, start, end) {
  // Pull one chunk per pull() call so a full GET streams with backpressure.
  const iter = iterateJar(meta, env, origin, start, end)[Symbol.asyncIterator]();
  return new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await iter.next();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (err) {
        controller.error(err);
      }
    },
    async cancel() {
      try {
        await iter.return();
      } catch {
        /* ignore */
      }
    },
  });
}

async function readJarBytes(meta, env, origin, start, end) {
  const chunks = [];
  let offset = start;
  while (offset <= end) {
    const part = meta.parts.find((p) => offset >= p.offset && offset < p.offset + p.size);
    if (!part) throw new Error("JAR part map does not cover byte " + offset);
    const partEnd = Math.min(end, part.offset + part.size - 1);
    const body = await fetchPart(env, origin, part, offset - part.offset, partEnd - part.offset);
    const buf = new Uint8Array(await new Response(body).arrayBuffer());
    chunks.push(buf);
    offset = partEnd + 1;
  }
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(end - start + 1);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

async function serveJar(request, env, url) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  let meta;
  try {
    meta = await loadMeta(env, url.origin);
  } catch (err) {
    return new Response("JAR metadata unavailable: " + err.message, { status: 500 });
  }

  const baseHeaders = {
    "Content-Type": meta.contentType || "application/java-archive",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=3600",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
    "X-Content-Type-Options": "nosniff",
  };

  const rangeHeader = request.headers.get("Range");
  let range = null;
  if (rangeHeader) {
    range = parseRange(rangeHeader, meta.size);
    if (range.invalid) {
      return new Response(null, {
        status: 416,
        headers: Object.assign({}, baseHeaders, { "Content-Range": "bytes */" + meta.size }),
      });
    }
  }

  const start = range ? range.start : 0;
  const end = range ? range.end : meta.size - 1;
  const status = range ? 206 : 200;
  const length = end - start + 1;
  const headers = Object.assign({}, baseHeaders, { "Content-Length": String(length) });
  if (range) headers["Content-Range"] = "bytes " + start + "-" + end + "/" + meta.size;

  if (request.method === "HEAD") return new Response(null, { status, headers });
  if (range && length <= JAR_BUFFER_LIMIT) {
    // CheerpJ reads 128 KiB blocks; a fixed-size body keeps Content-Length.
    try {
      const bytes = await readJarBytes(meta, env, url.origin, start, end);
      return new Response(bytes, { status, headers });
    } catch (err) {
      return new Response("JAR range read failed: " + err.message, { status: 502 });
    }
  }
  return new Response(partStream(meta, env, url.origin, start, end), { status, headers });
}

// ------------------------------------------------- static file Range support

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

async function serveStaticRange(request, env, url) {
  const rangeHeader = request.headers.get("Range");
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
    // Unusual encoding or missing size: read the body once and slice it.
    buffered = new Uint8Array(await upstream.arrayBuffer());
    total = buffered.byteLength;
  }
  if (!Number.isFinite(total) || total < 0) {
    return new Response("Length required", { status: 502 });
  }

  const range = parseRange(rangeHeader, total);
  const baseHeaders = {
    "Accept-Ranges": "bytes",
    "Cache-Control": upstream.headers.get("Cache-Control") || "public, max-age=3600",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
  };
  if (range.invalid) {
    return new Response(null, {
      status: 416,
      headers: Object.assign({}, baseHeaders, { "Content-Range": "bytes */" + total }),
    });
  }

  const { start, end } = range;
  const headers = Object.assign({}, baseHeaders, {
    "Content-Type": upstream.headers.get("Content-Type") || "application/octet-stream",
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

  try {
    let bytes;
    if (buffered) bytes = buffered.slice(start, end + 1);
    else bytes = await readBodyRange(upstream, start, end);
    return new Response(bytes, { status: 206, headers });
  } catch (err) {
    return new Response("Range read failed: " + err.message, { status: 502 });
  }
}

// ------------------------------------------------------------ directory URLs

async function directoryRedirect(url, env) {
  if (url.pathname === "/" || url.pathname.endsWith("/")) return null;
  const segment = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
  if (segment.includes(".")) return null;
  let probe;
  try {
    probe = await env.ASSETS.fetch(
      new Request(new URL(url.pathname + "/index.html", url.origin), { method: "HEAD" })
    );
  } catch {
    return null;
  }
  const location = probe.headers.get("Location") || "";
  const redirectsToSlash =
    (probe.status === 301 || probe.status === 302 || probe.status === 307 || probe.status === 308) &&
    location.endsWith("/");
  if (probe.status !== 200 && !redirectsToSlash) return null;
  return new Response(null, {
    status: 301,
    headers: {
      Location: url.pathname + "/" + url.search,
      "Cache-Control": "no-cache",
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === JAR_PATH) return serveJar(request, env, url);
    if (request.method === "GET" || request.method === "HEAD") {
      const redirect = await directoryRedirect(url, env);
      if (redirect) return redirect;
      if (request.headers.has("Range")) return serveStaticRange(request, env, url);
    }
    return env.ASSETS.fetch(request);
  },
};
