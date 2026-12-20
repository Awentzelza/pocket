// Pocket offline cache: the app shell is cached so it opens with no connection.
// Cache names are shared by everything on this origin (Field Notes too), so only
// Pocket's own old caches are cleared on update.
const CACHE = 'pocket-v3';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('pocket-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // The app page is always fetched past the HTTP cache, and every fresh copy replaces
  // the one offline copy, whatever address it was opened with (./, ./index.html, ?query),
  // so a launch with no signal gets the newest version seen, never an old one.
  // Only Pocket's own page: field-notes/ sits inside this scope and must never land here.
  const path = new URL(req.url).pathname, home = new URL('./', self.registration.scope).pathname;
  const page = path === home || path === home + 'index.html';
  if (page) {
    e.respondWith(fetch(req, { cache: 'no-store' }).then(r => {
      if (r.ok) { const c1 = r.clone(), c2 = r.clone(); caches.open(CACHE).then(ca => { ca.put('./', c1); ca.put('./index.html', c2); }); }
      return r;
    }).catch(() => caches.open(CACHE).then(ca => ca.match('./index.html').then(r => r || ca.match('./')))));
    return;
  }
  // everything else: network first, cache when offline
  e.respondWith(fetch(req).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(ca => ca.put(req, c)); } return r; })
    .catch(() => caches.match(req, { ignoreSearch: true })));
});
