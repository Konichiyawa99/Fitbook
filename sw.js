/* GTG Fitness trainer app: service worker.
 * - Pre-caches the trainer pages so the app opens instantly and works offline.
 * - Pages: network first (so edits show up), falling back to the cached copy, then offline.html.
 * - Same-origin static assets: cached copy first, refreshed in the background.
 * - Cross-origin and authenticated API requests bypass the cache.
 * Bump CACHE_VERSION whenever you change a file in PRECACHE.
 */
const CACHE_VERSION = 'gtg-trainer-v13';
const PRECACHE = [
  'trainerdashboard.html', 'trainercalendar.html', 'trainermyschedule.html',
  'trainerprogress.html', 'trainerattendance.html', 'traineravailability.html', 'edit-profile-trainer.html', 'offline.html', 'trainercommission.html', 'commission.js', 'commission.css',
  'app.css', 'logo.png', 'responsive.css', 'edit-profile.css', 'trainer.css',
  'trainer-availability.js', 'memberdata.js', 'class-catalog.js', 'measurement.js', 'trainer.js', 'pwa.js', 'shell.js', 'logout.js', 'attendance-channel.js', 'attendance-channel.css',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!/^https?:$/.test(url.protocol) || url.origin !== self.location.origin) return;
  if (req.headers.has('authorization') || req.headers.has('apikey') ||
      /\/(?:auth|rest|storage)\/v1(?:\/|$)/.test(url.pathname)) return;

  // Page loads
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('offline.html')))
    );
    return;
  }

  // Same-origin static assets: cached copy first, refresh in the background.
  event.respondWith(
    caches.match(req).then((hit) => {
      const refresh = fetch(req)
        .then((res) => {
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => hit);
      return hit || refresh;
    })
  );
});