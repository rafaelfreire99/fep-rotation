const CACHE = 'fep-9242a22d51f8';
const FILES = ["./","./assets/html2canvas-BrOuPTcn.js","./assets/index-DjzhK-k0.css","./assets/index-pi9hlV0r.js","./assets/index.es-l3cquvLQ.js","./assets/purify.es-tjoRqKlB.js","./icons/180.png","./icons/192.png","./icons/512.png","./index.html","./manifest.webmanifest","./modelo-equipa.xlsx"];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('fep-') && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || (e.request.mode === 'navigate' ? caches.match('./') : undefined) || fetch(e.request)));
});
