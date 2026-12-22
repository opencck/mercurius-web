// The service worker of the web app (spec: brief/connections.md#веб-приложение, main repository).
// It answers only for files of the app: the hashed assets of this version from its cache (they never change), the page
// from the network with the cache as a fallback when offline. Every other request — the WebSocket entrances,
// /web/telegram, /web/login, /api, /mcp — is not touched at all (plan Б59). The build puts in the version and the files
// (build/sw.ts); the core serves this file with Cache-Control: no-cache, so a new version is found at once. A new
// version waits until the page asks it to take over — after the person agreed to reload
// (spec: brief/client-app.md#работа-без-сети, main repository).
const VERSION = 'dev';
const FILES = [/* files of the build */];
const CACHE = 'mercurius-web-' + VERSION;
const PAGE = /^\/(index\.html)?$/;
const ASSET = /^\/(assets|icons)\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

self.addEventListener('install', (event) => {
  // the shell of this version, so it opens without the network; a file that fails leaves the rest cached
  event.waitUntil(
    caches.open(CACHE).then(cache => Promise.all(['/', ...FILES].map(f => cache.add(f).catch(() => undefined)))),
  );
});

self.addEventListener('message', (event) => {
  // the page agreed to the new version
  if (event.data === 'take-over' && event.source !== null && new URL(event.source.url).origin === self.location.origin) {
    void self.skipWaiting();
  }
});

// a pressed notification (a phone shows them through the worker): the app comes to the front and opens the chat
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const chat = event.notification.data === null || event.notification.data === undefined ? null : event.notification.data.chat;
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(async (windows) => {
      const page = windows[0];
      if (page === undefined) {
        await self.clients.openWindow('/');
        return;
      }
      await page.focus();
      if (typeof chat === 'string') {
        page.postMessage({ type: 'open-chat', chat });
      }
    }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }
  if (ASSET.test(url.pathname) && url.search === '') {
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
  // the page, also opened with a query (a shortcut of the manifest, a return from Telegram): one copy, kept as '/'
  if (PAGE.test(url.pathname) && event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then(async (res) => {
          if (res.ok) {
            const cache = await caches.open(CACHE);
            await cache.put('/', res.clone());
            return res;
          }
          // the agent is down behind a proxy that answers: the shell of this version, if there is one
          return res.status >= 500 ? (await caches.match('/', { cacheName: CACHE })) ?? res : res;
        })
        .catch(async () => (await caches.match('/', { cacheName: CACHE })) ?? Response.error()),
    );
  }
});
