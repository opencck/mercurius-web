// The service worker of the web app (spec: brief/connections.md#веб-приложение, main repository).
// It answers only for files of the app: hashed assets from the cache (they never change), the page from the network
// with the cache as a fallback when offline. Every other request — the WebSocket entrances, /web/telegram, /mcp,
// /files — is not touched at all (plan Б59). The core serves this file with Cache-Control: no-cache, so a new version
// replaces it at once; a version that must stop everything can unregister itself.
const CACHE = 'mercurius-web-v1';
const PAGE = /^\/(index\.html)?$/;
const ASSET = /^\/(assets|icons)\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.search !== '') {
    return;
  }
  if (ASSET.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(event.request);
        if (hit) {
          return hit;
        }
        const res = await fetch(event.request);
        if (res.ok) {
          await cache.put(event.request, res.clone());
        }
        return res;
      }),
    );
    return;
  }
  if (PAGE.test(url.pathname)) {
    event.respondWith(
      fetch(event.request)
        .then(async (res) => {
          if (res.ok) {
            const cache = await caches.open(CACHE);
            await cache.put('/', res.clone());
          }
          return res;
        })
        .catch(async () => (await caches.match('/')) ?? Response.error()),
    );
  }
});
