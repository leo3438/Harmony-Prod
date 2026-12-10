// Harmony no longer uses a service worker: the old one kept serving outdated pages.
// This one replaces it in browsers that still have it, then removes itself.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.map(k => caches.delete(k))))
    .then(() => self.registration.unregister())))
