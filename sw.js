// Service worker: serves branch apps from GitHub with correct MIME types
// and an optional offline cache. It only intercepts <scope>/webapps/* URLs.
const REPO = 'mwahahahahha/AiWebPorts';
const RAW_BASE = `https://raw.githubusercontent.com/${REPO}`;
const CACHE_NAME = 'win11-branch-apps-v1';
const META_DB = 'win11-branch-sw';
const META_STORE = 'meta';
const CACHE_KEY = 'cacheEnabled';

// Apps whose static build is complete in their GitHub branch.
const PROXY_APPS = {
  ilspy: { branch: 'ILSpy', root: 'site' },
  wireshark: { branch: 'Wireshark', root: 'web' },
  retdec: { branch: 'RetDec', root: 'web' },
  angr: { branch: 'angr', root: 'web' },
  mindustry: { branch: 'mindustry', root: 'site' },
  frida: { branch: 'frida', root: 'web' },
  binwalk: { branch: 'binwalk', root: 'web' },
  jadx: { branch: 'Jadx', root: 'web' },
};

const MIME = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
  map: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8', xml: 'application/xml; charset=utf-8',
  wasm: 'application/wasm', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  ico: 'image/x-icon', bmp: 'image/bmp',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', webm: 'video/webm', mp4: 'video/mp4',
  pdf: 'application/pdf', zip: 'application/zip', gz: 'application/gzip', tar: 'application/x-tar',
  jar: 'application/java-archive', apk: 'application/vnd.android.package-archive',
  pak: 'application/octet-stream', whl: 'application/octet-stream', manifest: 'text/cache-manifest',
};

let cacheEnabled = false;
let settingLoaded = false;

function loadSetting() {
  if (settingLoaded) return Promise.resolve(cacheEnabled);
  settingLoaded = true;
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(META_DB, 1);
      req.onupgradeneeded = () => { try { req.result.createObjectStore(META_STORE); } catch (_) {} };
      req.onerror = () => resolve(false);
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(META_STORE, 'readonly');
          const get = tx.objectStore(META_STORE).get(CACHE_KEY);
          get.onsuccess = () => { cacheEnabled = !!get.result; try { db.close(); } catch (_) {} resolve(cacheEnabled); };
          get.onerror = () => resolve(false);
        } catch (_) { resolve(false); }
      };
    } catch (_) { resolve(false); }
  });
}

function saveSetting(value) {
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(META_DB, 1);
      req.onupgradeneeded = () => { try { req.result.createObjectStore(META_STORE); } catch (_) {} };
      req.onerror = () => resolve(false);
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(META_STORE, 'readwrite');
          tx.objectStore(META_STORE).put(!!value, CACHE_KEY);
          tx.oncomplete = () => { try { db.close(); } catch (_) {} resolve(true); };
          tx.onerror = () => resolve(false);
        } catch (_) { resolve(false); }
      };
    } catch (_) { resolve(false); }
  });
}

function mimeFor(path) {
  const clean = path.split('?')[0].split('#')[0];
  const name = clean.split('/').pop() || '';
  if (name === 'LICENSE' || name === 'NOTICE' || name === 'README') return 'text/plain; charset=utf-8';
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  return MIME[ext] || 'application/octet-stream';
}

function textResponse(status, text, extra = {}) {
  return new Response(text, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });
}

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await loadSetting();
    try { await self.clients.claim(); } catch (_) {}
  })());
});

self.addEventListener('message', event => {
  const data = event.data || {};
  const reply = payload => {
    try {
      if (event.ports && event.ports[0]) event.ports[0].postMessage(payload);
      else if (event.source && event.source.postMessage) event.source.postMessage(payload);
    } catch (_) {}
  };
  if (data.type === 'branch-cache-mode') {
    event.waitUntil((async () => {
      cacheEnabled = !!data.enabled;
      settingLoaded = true;
      await saveSetting(cacheEnabled);
      reply({ ok: true, enabled: cacheEnabled });
    })());
  } else if (data.type === 'branch-cache-status') {
    event.waitUntil((async () => {
      await loadSetting();
      let entries = 0, bytes = 0;
      try {
        const cache = await caches.open(CACHE_NAME);
        const keys = await cache.keys();
        entries = keys.length;
        for (const key of keys) {
          try {
            const res = await cache.match(key);
            if (res) { const blob = await res.clone().blob(); bytes += blob.size; }
          } catch (_) {}
        }
      } catch (_) {}
      reply({ ok: true, enabled: cacheEnabled, entries, bytes, cacheName: CACHE_NAME });
    })());
  } else if (data.type === 'clear-branch-cache') {
    event.waitUntil((async () => {
      let removed = true;
      try { removed = await caches.delete(CACHE_NAME); } catch (_) { removed = false; }
      reply({ ok: true, removed });
    })());
  }
});

const totalSizeCache = new Map();
function getTotalSize(rawUrl) {
  if (!totalSizeCache.has(rawUrl)) {
    const p = fetch(rawUrl, { method: 'HEAD', cache: 'no-store', redirect: 'follow' })
      .then(r => { const n = Number(r.headers.get('content-length')); return Number.isFinite(n) && n > 0 ? n : null; })
      .catch(() => null);
    totalSizeCache.set(rawUrl, p);
  }
  return totalSizeCache.get(rawUrl);
}

async function proxyFetch(event, appId, app, rest) {
  const url = new URL(event.request.url);
  const range = event.request.headers.get('range');
  const rawUrl = `${RAW_BASE}/${app.branch}/${app.root}/${rest}${url.search}`;

  // CheerpJ loads JAR files with HTTP Range requests. Forward the Range header and return a
  // complete 206 response. GitHub does not expose Content-Range to cross-origin fetch (it is
  // not a CORS-safelisted header), so reconstruct it from the requested range and HEAD size.
  // Partial bodies must not go into Cache Storage.
  if (range) {
    let partial;
    try {
      partial = await fetch(rawUrl, { cache: 'no-store', redirect: 'follow', headers: { Range: range } });
    } catch (err) {
      return textResponse(503, `Could not reach GitHub for ${appId}/${rest}. Check your connection and try again.`);
    }
    if (partial.status !== 206 && !partial.ok) {
      return textResponse(partial.status, `GitHub returned HTTP ${partial.status} for ${app.branch}/${app.root}/${rest}.`);
    }
    const fullBody = await partial.arrayBuffer();
    const headers = new Headers();
    headers.set('Content-Type', partial.headers.get('Content-Type') || mimeFor(rest));
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Cache-Control', 'no-cache');
    headers.set('X-Win11-Branch-Source', `${app.branch}/${app.root}/${rest}`);
    let status = partial.status;
    let body = fullBody;
    let contentRange = partial.headers.get('content-range');
    if (!contentRange) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      const total = await getTotalSize(rawUrl);
      if (m && (m[1] !== '' || m[2] !== '')) {
        let start = 0, end = 0;
        if (m[1] === '') {
          const suffix = Number(m[2]);
          start = total ? Math.max(0, total - suffix) : 0;
          end = total ? total - 1 : fullBody.byteLength - 1;
        } else {
          start = Number(m[1]);
          end = m[2] !== '' ? Number(m[2]) : (total ? total - 1 : start + fullBody.byteLength - 1);
        }
        if (partial.status === 200) {
          const slice = fullBody.slice(start, end + 1);
          body = slice;
          status = 206;
          end = start + slice.byteLength - 1;
        } else {
          end = start + fullBody.byteLength - 1;
        }
        contentRange = `bytes ${start}-${end}/${total || '*'}`;
      } else if (partial.status === 206) {
        contentRange = `bytes 0-${fullBody.byteLength - 1}/${total || '*'}`;
      }
    }
    if (contentRange) headers.set('Content-Range', contentRange);
    headers.set('Content-Length', String(body.byteLength));
    const outBody = event.request.method === 'HEAD' ? null : body;
    return new Response(outBody, { status, statusText: status === 206 ? 'Partial Content' : partial.statusText, headers });
  }

  const cache = cacheEnabled ? await caches.open(CACHE_NAME) : null;
  const cacheKey = url.origin + url.pathname;
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const headers = new Headers(hit.headers);
        headers.set('X-Win11-Branch-Cache', 'hit');
        return new Response(event.request.method === 'HEAD' ? null : await hit.blob(), {
          status: hit.status, statusText: hit.statusText, headers,
        });
      }
    } catch (_) {}
  }

  let upstream;
  try {
    upstream = await fetch(rawUrl, { cache: 'no-store', redirect: 'follow' });
  } catch (err) {
    return textResponse(503, `Could not reach GitHub for ${appId}/${rest}. Check your connection and try again.`);
  }
  if (!upstream.ok) {
    return textResponse(upstream.status, `GitHub returned HTTP ${upstream.status} for ${app.branch}/${app.root}/${rest}.`);
  }
  const body = await upstream.arrayBuffer();
  const headers = {
    'Content-Type': mimeFor(rest),
    'Content-Length': String(body.byteLength),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache',
    'X-Win11-Branch-Source': `${app.branch}/${app.root}/${rest}`,
  };
  const response = new Response(body, { status: 200, headers });
  if (cache) {
    try {
      const copy = response.clone();
      const putHeaders = new Headers(copy.headers);
      putHeaders.set('Cache-Control', 'public, max-age=31536000, immutable');
      const toStore = new Response(copy.body, { status: 200, headers: putHeaders });
      await cache.put(cacheKey, toStore);
    } catch (_) {}
  }
  return response;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' && req.method !== 'HEAD') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const scope = new URL(self.registration.scope);
  if (!url.pathname.startsWith(scope.pathname)) return;
  const rel = url.pathname.slice(scope.pathname.length);
  if (!rel.startsWith('webapps/')) return;

  const parts = rel.slice('webapps/'.length).split('/');
  const appId = decodeURIComponent(parts.shift() || '').toLowerCase();
  const rest = parts.map(decodeURIComponent).join('/') || 'index.html';
  const app = PROXY_APPS[appId];
  if (!app) {
    event.respondWith(textResponse(404, `Unknown branch app: ${appId || '(none)'}`));
    return;
  }

  event.respondWith((async () => {
    await loadSetting();
    // Mindustry's own service worker would take over this scope and break the proxy. Disable it.
    if (rest === 'sw.js') return textResponse(404, 'Offline worker disabled: the Windows 11 branch proxy handles caching.');
    if (rest === '' || rest === '/') return Response.redirect(new URL(`webapps/${appId}/index.html`, self.registration.scope).href, 302);
    return proxyFetch(event, appId, app, rest);
  })());
});
