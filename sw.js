const CACHE = 'tripmate-shell-v8-1';
const ASSETS = ['./', './index.html', './connection.html', './connection.js', './styles.css?v=8', './app.js?v=8', './store.js', './shared.js', './backup.js', './planner.js', './tickets.js', './memories.js', './icons/app-192.png', './icons/app-512.png', './icons/touch-180.png', './config.js', './manifest.webmanifest'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('tripmate-shell-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith(new URL('./mobile/',self.location.href).pathname)) return;
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  const shell = new URL('./index.html', self.location.href).href;
  const known = ASSETS.some(path => new URL(path, self.location.href).href === url.href);
  if (!known && event.request.mode !== 'navigate') return;
  const path = new URL('./', self.location.href).pathname;
  if (!known && url.pathname !== path && url.pathname !== new URL(shell).pathname) return;
  const key = known ? event.request : shell;
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then(cache => cache.put(key, copy)));
    }
    return response;
  }).catch(async () => (await caches.match(key)) || (event.request.mode === 'navigate' ? caches.match('./index.html') : Response.error())));
});
