// Gera o service worker com a lista exata dos ficheiros da versão.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = walk('dist').filter((f) => !f.endsWith('sw.js')).sort(), h = createHash('sha256');
for (const f of files) h.update(f).update(readFileSync(f));
const list = ['./', ...files.map((f) => './' + relative('dist', f))];
writeFileSync('dist/sw.js', `const CACHE = 'fep-${h.digest('hex').slice(0, 12)}';
const FILES = ${JSON.stringify(list)};
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('fep-') && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || (e.request.mode === 'navigate' ? caches.match('./') : undefined) || fetch(e.request)));
});
`);
console.log(`Service worker: ${list.length} ficheiros`);
