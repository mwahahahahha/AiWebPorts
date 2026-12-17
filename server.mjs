#!/usr/bin/env node
// Local static development server for the angr web port.
// Usage: node server.mjs            (serves ./web on http://127.0.0.1:3003)
//        PORT=8080 node server.mjs
//        ACCESS_LOG=1 node server.mjs
//
// For production use any static host (GitHub Pages, Netlify, Cloudflare Pages,
// Vercel, Freebuff Sites).  The site is fully static; Pyodide itself is loaded
// from the jsDelivr CDN (see web/js/worker.js).

import http from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("./web", import.meta.url)));
const PORT = Number(process.env.PORT || 3003);
const HOST = process.env.HOST || "0.0.0.0";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".py": "text/plain; charset=utf-8",
  ".c": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".whl": "application/octet-stream",
  ".bin": "application/octet-stream",
  ".elf": "application/octet-stream",
};

function cacheControl(urlPath) {
  if (urlPath.startsWith("/wheels/") || urlPath.startsWith("/assets/fonts/")) return "public, max-age=86400";
  if (urlPath.startsWith("/assets/")) return "public, max-age=3600";
  if (urlPath.startsWith("/samples/")) return "public, max-age=600";
  return "no-cache";
}

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || "").trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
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
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= size) return { invalid: true };
  return { start, end };
}

const server = http.createServer((req, res) => {
  const t0 = Date.now();
  res.on("finish", () => {
    if (process.env.ACCESS_LOG) {
      console.log(`${res.statusCode} ${res.getHeader("Content-Length") || "-"} ${Date.now() - t0}ms ${req.method} ${req.url}`);
    }
  });
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      return res.end();
    }
    if (req.url === "/healthz") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      return res.end("ok");
    }
    const url = new URL(req.url, "http://localhost");
    let urlPath;
    try {
      urlPath = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain" });
      return res.end("Bad request");
    }
    if (urlPath.endsWith("/")) urlPath += "index.html";
    const file = normalize(join(ROOT, urlPath));
    if (file !== ROOT && !file.startsWith(ROOT + sep)) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      return res.end("Forbidden");
    }
    let st;
    try {
      st = statSync(file);
    } catch {
      st = null;
    }
    if (!st) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found: " + urlPath);
    }
    if (st.isDirectory()) {
      res.writeHead(301, { Location: urlPath.replace(/\/?$/, "/") + url.search });
      return res.end();
    }
    const ext = extname(file).toLowerCase();
    const headers = {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": cacheControl(urlPath),
      "Accept-Ranges": "bytes",
      "X-Content-Type-Options": "nosniff",
    };
    const range = req.headers.range ? parseRange(req.headers.range, st.size) : null;
    if (range && range.invalid) {
      res.writeHead(416, { ...headers, "Content-Range": "bytes */" + st.size });
      return res.end();
    }
    if (range) {
      headers["Content-Range"] = `bytes ${range.start}-${range.end}/${st.size}`;
      headers["Content-Length"] = String(range.end - range.start + 1);
      res.writeHead(206, headers);
      if (req.method === "HEAD") return res.end();
      return createReadStream(file, { start: range.start, end: range.end }).pipe(res);
    }
    headers["Content-Length"] = String(st.size);
    res.writeHead(200, headers);
    if (req.method === "HEAD") return res.end();
    createReadStream(file).pipe(res);
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("Server error: " + err.message);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`angr web port dev server: http://127.0.0.1:${PORT}/  (root: ${ROOT})`);
  if (!existsSync(join(ROOT, "index.html"))) console.warn("warning: web/index.html not found");
});
