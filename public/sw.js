const CACHE_NAME = 'kaiser-pwa-v3';
const PRECACHE_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/portraits/fr.png',
  '/portraits/ru.png',
  '/portraits/de.png',
  '/portraits/en.png',
];

function isHtmlResponse(res) {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  return ct.includes('text/html');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API or WebSocket endpoints
  if (url.pathname.startsWith('/api/')) return;

  // Navigation requests: network-first (bypassing stale HTTP cache) with cached shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((res) => {
          if (res.ok && isHtmlResponse(res)) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  const isAssetRequest =
    url.pathname.startsWith('/assets/') ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.js');

  // Static assets (/assets/*, /portraits/*, /icons/*): cache-first with network fallback
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached && !(isAssetRequest && isHtmlResponse(cached))) {
        return cached;
      }
      return fetch(request).then((res) => {
        if (res.ok && res.type === 'basic' && !(isAssetRequest && isHtmlResponse(res))) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
