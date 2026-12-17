#!/usr/bin/env node
// Tiny static server with HTTP Range support (needed by CheerpJ for JAR files).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const port = Number(process.env.PORT || process.argv[3] || 8080);
const host = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.jar': 'application/java-archive',
  '.apk': 'application/vnd.android.package-archive',
  '.dex': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-cache', ...headers });
  res.end(body);
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const filePath = path.resolve(root, '.' + rel);
    if (!filePath.startsWith(root + path.sep) && filePath !== root) {
      return send(res, 403, 'Forbidden');
    }
    let stat;
    try { stat = fs.statSync(filePath); } catch { return send(res, 404, 'Not found'); }
    if (stat.isDirectory()) {
      return send(res, 302, '', { Location: url.pathname.replace(/\/?$/, '/') + (url.search || '') });
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const headers = {
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    };
    // Never compress jars read by CheerpJ (it uses HTTP Range).
    if (req.method === 'HEAD') {
      res.writeHead(200, { ...headers, 'Content-Length': String(stat.size) });
      return res.end();
    }
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!m) {
        return send(res, 416, 'Range Not Satisfiable', { 'Content-Range': `bytes */${stat.size}` });
      }
      let start, end;
      if (m[1] === '' && m[2] !== '') {
        const suffix = Number(m[2]);
        start = Math.max(0, stat.size - suffix);
        end = stat.size - 1;
      } else {
        start = Number(m[1]);
        end = m[2] === '' ? stat.size - 1 : Math.min(Number(m[2]), stat.size - 1);
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
        return send(res, 416, 'Range Not Satisfiable', { 'Content-Range': `bytes */${stat.size}` });
      }
      res.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Content-Length': String(end - start + 1),
      });
      return fs.createReadStream(filePath, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'Content-Length': String(stat.size) });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    send(res, 500, 'Server error: ' + err.message);
  }
});

server.listen(port, host, () => {
  console.log(`Static server: http://localhost:${port}/ (root: ${root})`);
});
