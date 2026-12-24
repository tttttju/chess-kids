// Classic Service Worker for offline usability (design: 2026-12-24-pwa-offline-design.md).
// Core shell is precached on install; Stockfish WASM and voice clips are cached on demand.
importScripts('./sw-manifest.js', './sw-helpers.js');

const manifest = self.__CHESS_KIDS_SW__;
const helpers = self.__CHESS_KIDS_SW_HELPERS__;

function resolveScoped(relPath) {
  return new URL(relPath, self.registration.scope).href;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(manifest.coreCache);
      await cache.addAll(manifest.core.map(resolveScoped));
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      const stale = helpers.obsoleteCacheNames(names, manifest.coreCache, manifest.mediaCache);
      await Promise.all(stale.map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function handleCore(relPath, request) {
  const cache = await caches.open(manifest.coreCache);
  const canonicalUrl = resolveScoped(relPath);
  const cached = await cache.match(canonicalUrl, { ignoreSearch: true });
  if (cached) return cached;
  return fetch(request);
}

async function handleMedia(relPath, request) {
  const cache = await caches.open(manifest.mediaCache);
  const canonicalUrl = resolveScoped(relPath);
  const rangeHeader = request.headers.get('range');
  const cached = await cache.match(canonicalUrl);
  if (cached) {
    return rangeHeader ? helpers.buildRangeResponse(cached, rangeHeader) : cached;
  }
  // Always request the full 200 response when populating the cache because Cache API rejects 206.
  const fullRequest = new Request(canonicalUrl, { method: 'GET', credentials: 'same-origin' });
  const response = await fetch(fullRequest);
  if (response && response.ok && response.status === 200) {
    try {
      await cache.put(canonicalUrl, response.clone());
    } catch {
      /* quota exceeded or restricted storage: still serve the live response */
    }
  }
  if (rangeHeader && response && response.ok && response.status === 200) {
    return helpers.buildRangeResponse(response, rangeHeader);
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const relPath = helpers.normalizePath(request.url, self.registration.scope);
  if (relPath === null) return;

  if (request.mode === 'navigate') {
    const fallback = helpers.selectNavigationFallback(relPath);
    event.respondWith(
      (async () => {
        const cache = await caches.open(manifest.coreCache);
        const cached = await cache.match(resolveScoped(fallback), { ignoreSearch: true });
        if (cached) return cached;
        return fetch(request);
      })(),
    );
    return;
  }

  if (helpers.isCoreAsset(relPath, manifest)) {
    event.respondWith(handleCore(relPath, request));
    return;
  }

  if (helpers.isMediaAsset(relPath, manifest)) {
    event.respondWith(handleMedia(relPath, request));
  }
});
