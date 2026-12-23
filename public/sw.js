// Offline support: the game is fully client-side, so cache what we load.
// Pages: network first (to pick up updates), falling back to the cache.
// Everything else (hashed JS/CSS, icons): cache first, filled as it is used.
const CACHE = 'rummy45-v1'
// Works under any base path (e.g. /rummy-web/ on GitHub Pages): the scope is the folder of this file.
const SHELL = self.registration.scope

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin) return
  if (url.pathname.endsWith('/version.json')) return // always live: it is how the page learns about a new release
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(SHELL, copy)); return res })
        .catch(() => caches.match(SHELL).then((r) => r || Response.error())),
    )
    return
  }
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
      return res
    })),
  )
})
