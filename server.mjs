// Static server for local development and CheerpJ testing.
// Supports HTTP Range requests and nginx-compatible autoindex listings, which
// CheerpJ's /app filesystem needs for Java File.listFiles() calls.
import http from 'node:http';
import { createReadStream, readdirSync, statSync } from 'node:fs';
import { extname, join, normalize, relative, sep } from 'node:path';

const ROOT = process.cwd();
const PORT = Number(process.env.PORT || 3001);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.jar': 'application/java-archive',
  '.zip': 'application/zip',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml',
  '.properties': 'text/plain; charset=utf-8',
  '.sla': 'application/octet-stream',
  '.gzf': 'application/gzip',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null;
  let start = m[1] === '' ? null : Number(m[1]);
  let end = m[2] === '' ? null : Number(m[2]);
  if (start === null && end === null) return null;
  if (start === null) {
    start = Math.max(0, size - end);
    end = size - 1;
  } else if (end === null || end >= size) {
    end = size - 1;
  }
  if (start > end || start >= size) return { invalid: true };
  return { start, end };
}

function sendBuffer(req, res, headers, buf) {
  const range = req.headers.range;
  if (range) {
    const r = parseRange(range, buf.length);
    if (r?.invalid) {
      res.writeHead(416, { 'Content-Range': `bytes */${buf.length}` });
      return res.end();
    }
    if (r) {
      headers['Content-Range'] = `bytes ${r.start}-${r.end}/${buf.length}`;
      headers['Content-Length'] = r.end - r.start + 1;
      res.writeHead(206, headers);
      return res.end(buf.subarray(r.start, r.end + 1));
    }
  }
  headers['Content-Length'] = buf.length;
  res.writeHead(200, headers);
  res.end(buf);
}

function autoindex(dir, urlPath) {
  const rel = urlPath.endsWith('/') ? urlPath : urlPath + '/';
  const entries = readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  const encPath = rel.split('/').map(encodeURIComponent).join('/');
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let body = '<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8">';
  body += `<title>Index of ${esc(rel)}</title></head><body><h1>Index of ${esc(rel)}</h1><hr><pre>`;
  body += '<a href="../">../</a>\n';
  for (const e of entries) {
    let isDir = e.isDirectory();
    if (e.isSymbolicLink()) {
      try { isDir = statSync(join(dir, e.name)).isDirectory(); } catch { /* ignore */ }
    }
    const name = e.name + (isDir ? '/' : '');
    body += `<a href="${encPath}${encodeURIComponent(e.name)}${isDir ? '/' : ''}">${esc(name)}</a>\n`;
  }
  body += '</pre><hr></body></html>';
  return Buffer.from(body, 'utf8');
}

const server = http.createServer((req, res) => {
  const t0 = Date.now();
  res.on('finish', () => {
    if (process.env.ACCESS_LOG) {
      console.log(`${res.statusCode} ${res.getHeader('Content-Length') || '-'} ${Date.now() - t0}ms ${req.method} ${req.headers.range || ''} ${req.url}`);
    }
  });
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }
    if (req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = normalize(join(ROOT, urlPath));
    if (file !== ROOT && !file.startsWith(ROOT + sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      return res.end('Forbidden');
    }
    // CheerpJ /app directory listings: a plain newline-separated index.list in each directory.
    if (urlPath.endsWith('/index.list')) {
      const dir = file.slice(0, -'/index.list'.length) || ROOT;
      let dst;
      try { dst = statSync(dir); } catch { dst = null; }
      if (dst?.isDirectory()) {
        const names = readdirSync(dir).filter((n) => n !== 'index.list' && n !== 'index.html' && !n.startsWith('.db')).sort((a, b) => a.localeCompare(b));
        const buf = Buffer.from(names.join('\n') + (names.length ? '\n' : ''), 'utf8');
        const headers = {
          'Content-Type': 'text/plain; charset=utf-8',
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'public, max-age=3600',
          'Access-Control-Allow-Origin': '*',
        };
        if (req.method === 'HEAD') { res.writeHead(200, headers); return res.end(); }
        return sendBuffer(req, res, headers, buf);
      }
    }
    let st;
    try { st = statSync(file); } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    if (st.isDirectory()) {
      // CheerpJ detects directories by a redirect whose final URL ends with '/'.
      if (!urlPath.endsWith('/')) {
        res.writeHead(301, {
          Location: urlPath.split('/').map(encodeURIComponent).join('/') + '/',
          'Content-Type': 'text/plain',
          'Cache-Control': 'no-store',
        });
        return res.end();
      }
      // Prefer index.html for site pages (/, /codebrowser/ etc.); otherwise autoindex.
      const idx = join(file, 'index.html');
      let idxStat = null;
      try { idxStat = statSync(idx); } catch { /* no index */ }
      if (idxStat?.isFile()) {
        const headers = {
          'Content-Type': 'text/html; charset=utf-8',
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'public, max-age=3600',
          'Access-Control-Allow-Origin': '*',
        };
        if (req.method === 'HEAD') { res.writeHead(200, headers); return res.end(); }
        // Serve index.html through the range helper.
        const { readFileSync } = awaitFs;
        return sendBuffer(req, res, headers, readFileSync(idx));
      }
      const buf = autoindex(file, urlPath);
      const headers = {
        'Content-Type': 'text/html; charset=utf-8',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      };
      if (req.method === 'HEAD') { res.writeHead(200, headers); return res.end(); }
      return sendBuffer(req, res, headers, buf);
    }
    const isGhidraAsset = /\/(Ghidra|assets)\//.test(urlPath);
    const headers = {
      'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': isGhidraAsset ? 'public, max-age=31536000, immutable' : 'no-store',
      'Access-Control-Allow-Origin': '*',
    };
    const range = req.headers.range;
    if (range) {
      const r = parseRange(range, st.size);
      if (r?.invalid) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      if (r) {
        headers['Content-Range'] = `bytes ${r.start}-${r.end}/${st.size}`;
        headers['Content-Length'] = r.end - r.start + 1;
        res.writeHead(206, headers);
        if (req.method === 'HEAD') return res.end();
        return createReadStream(file, { start: r.start, end: r.end }).pipe(res);
      }
    }
    headers['Content-Length'] = st.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  } catch (e) {
    console.error('server error', e);
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end(String(e));
  }
});

// readFileSync is loaded lazily through this object so the import list stays tidy.
import * as fsSync from 'node:fs';
const awaitFs = { readFileSync: fsSync.readFileSync };

server.listen(PORT, '0.0.0.0', () => console.log(`serving ${relative(process.cwd(), ROOT) || '.'} on ${PORT}`));
