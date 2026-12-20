const CACHE = 'sufler-v7';
const ASSETS = ['./', './index.html', './camera-mode.js?v=7', './effects.mjs?v=7', './motion.mjs?v=7', './quality.mjs', './vendor/mediabunny-1.66.8.mjs', './cadence.js?v=4', './manifest.json', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './LICENSE'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('sufler-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const base = new URL('./', self.registration.scope);
  const isPage = request.mode === 'navigate' || url.href === base.href || url.href === new URL('./index.html', base).href;
  if (isPage) {
    event.respondWith(fetch(request).then(async response => {
      if (response.ok) { const cache = await caches.open(CACHE); await cache.put(new URL('./index.html', base), response.clone()); }
      return response;
    }).catch(() => caches.match(new URL('./index.html', base))));
  } else {
    event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(async response => {
      if (response.ok) { const cache = await caches.open(CACHE); await cache.put(request, response.clone()); }
      return response;
    })));
  }
});
