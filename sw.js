// Service worker: caches the app so it opens offline.
// Network first (so there's always the newest version), cache when there's no signal.
// Map tiles, routing and search (other domains) are left alone.
const CACHE = 'ifrut-gps-v24';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest',
  'css/gps.css', 'js/icons.js', 'js/gps-style.js', 'js/sensors.js', 'js/tilepoi.js', 'js/gps.js', 'js/pwa.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
