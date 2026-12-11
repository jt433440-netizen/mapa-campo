/* Service Worker: guarda o app para uso offline e entrega os blocos de satélite baixados. */
const VERSION = 'v2.0.1';
const SHELL_CACHE = 'mapa-v2-shell-' + VERSION;
const OPAQUE_CACHE = 'mapa-v2-blocos-extra';
const SHELL = [
  './',
  './index.html',
  './app.css',
  './app.js',
  './db.js',
  './config.js',
  './manifest.webmanifest',
  './vendor/leaflet.js',
  './vendor/leaflet.css',
  './vendor/mapbox-logo.svg',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

importScripts('./db.js', './config.js');

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => (k.startsWith('mapa-v2-shell-') && k !== SHELL_CACHE) || k === 'mapa-campo-v1').map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Blocos da fonte que pode ser baixada (EOX)
  const tile = MAPA_CONFIG.parseOfflineTileUrl(req.url);
  if (tile) { event.respondWith(serveTile(req, tile)); return; }

  // Mapbox: só online (os termos não permitem guardar para uso offline em app web)
  if (url.hostname === 'api.mapbox.com') return;

  // Arquivos do próprio app: primeiro o cache, depois a rede
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch (e) {
        if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
        return Response.error();
      }
    })());
  }
});

async function serveTile(req, tile) {
  // 1) bloco salvo no IndexedDB
  try {
    const rec = await MapaDB.get('tiles', tile.key);
    if (rec && rec.blob) {
      return new Response(rec.blob, { headers: { 'Content-Type': rec.blob.type || 'image/jpeg', 'X-Mapa-Offline': '1' } });
    }
  } catch (e) { /* segue para a rede */ }
  // 2) bloco salvo em modo "opaco" (servidor sem CORS)
  try {
    const c = await caches.open(OPAQUE_CACHE);
    const hit = await c.match(req.url);
    if (hit) return hit;
  } catch (e) { /* segue */ }
  // 3) rede
  try {
    return await fetch(req);
  } catch (e) {
    return new Response('', { status: 504, statusText: 'Sem internet e bloco nao baixado' });
  }
}
