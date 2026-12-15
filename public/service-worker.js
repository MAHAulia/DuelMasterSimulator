const CACHE_NAME = 'duel-masters-shell-v3';
const APP_SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/cards/asset-manifest.json'
];

function cacheSuccessfulResponse(responsePromise, cacheKey) {
  return responsePromise
    .then((response) => {
      if (!response.ok) return;
      const responseCopy = response.clone();
      return caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, responseCopy));
    }, () => undefined)
    .catch((error) => {
      console.error('Failed to cache response:', error);
    });
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith('duel-masters-shell-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    const network = fetch(request);
    event.waitUntil(cacheSuccessfulResponse(network, '/'));
    event.respondWith(network.catch(async () => (await caches.match('/')) || Response.error()));
    return;
  }

  const network = fetch(request);
  event.waitUntil(cacheSuccessfulResponse(network, request));
  event.respondWith(
    caches.match(request).then((cached) => cached || network)
  );
});
