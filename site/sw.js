/* Mindustry Web service worker: caches the engine and game data for fast repeat visits and offline play.
 * Bump CACHE_NAME here and in app.js when any file under assets/engine or assets/paks changes.
 */
const CACHE_NAME = 'mindustry-web-v160.7-3';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('mindustry-web-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

function isCacheableAsset(url) {
  // Only large, versioned runtime and game data are cache-first.
  // Page shell files (HTML, app.js, styles.css) stay network-first so updates arrive.
  return url.pathname.includes('/assets/');
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(self.registration.scope)) return;

  const isNavigation = request.mode === 'navigate' || request.destination === 'document';

  if (isNavigation) {
    // Fresh HTML when online; cached page (or index.html) when offline.
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) {
          const copy = fresh.clone();
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {}));
        }
        return fresh;
      } catch (err) {
        const cache = await caches.open(CACHE_NAME);
        const hit = (await cache.match(request, { ignoreSearch: true })) ||
          (await cache.match(new URL('index.html', self.registration.scope).href));
        if (hit) return hit;
        throw err;
      }
    })());
    return;
  }

  if (isCacheableAsset(url)) {
    // Engine, game data and images: cache first. This is what makes repeat loads fast.
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(request);
      if (hit) return hit;
      const fresh = await fetch(request);
      if (fresh && fresh.ok && fresh.type === 'basic') {
        const copy = fresh.clone();
        event.waitUntil(cache.put(request, copy).catch(() => {}));
      }
      return fresh;
    })());
    return;
  }

  // Everything else on this origin: network first, cache fallback.
  event.respondWith((async () => {
    try {
      const fresh = await fetch(request);
      if (fresh && fresh.ok) {
        const copy = fresh.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {}));
      }
      return fresh;
    } catch (err) {
      const hit = await caches.match(request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
