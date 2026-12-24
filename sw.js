// CronoMapa Service Worker v4 — Caché offline automática + pre-descarga de fincas
const SHELL_CACHE = 'cronomapa-shell-v4';
const TILE_CACHE = 'cronomapa-tiles-v4';
const MAX_TILES = 1600;

const SHELL_ASSETS = [
  './',
  './index.html',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

const TILE_HOSTS = [
  'www.ign.es',
  'servicios.idee.es',
  'ideg.xunta.gal',
  'ovc.catastro.meh.es',
  'wms.mapama.gob.es',
  'cartografia.dgterritorio.gov.pt',
  'server.arcgisonline.com',
  'wayback.maptiles.arcgis.com',
  'mt0.google.com',
  'mt1.google.com',
  'mt2.google.com',
  'mt3.google.com',
  'tile.openstreetmap.org',
  'tile.opentopomap.org',
  'tile.waymarkedtrails.org',
  'dh.gu.se'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(cache => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k !== SHELL_CACHE && k !== TILE_CACHE)
          .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

function isTileRequest(url) {
  return TILE_HOSTS.some(h => url.hostname === h || url.hostname.endsWith('.' + h));
}

async function trimTileCache() {
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  if (keys.length > MAX_TILES) {
    const removeCount = keys.length - Math.floor(MAX_TILES * 0.88);
    for (let i = 0; i < removeCount; i++) {
      await cache.delete(keys[i]);
    }
  }
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // No cachear búsquedas en vivo (Nominatim / Overpass)
  if (url.hostname.includes('nominatim') || url.hostname.includes('overpass')) {
    return;
  }

  // 1. Teselas y mapas WMS/XYZ: Cache-First por URL exacta (compatible con pre-descarga)
  if (isTileRequest(url)) {
    const cacheKey = req.url;
    event.respondWith(
      caches.open(TILE_CACHE).then(async cache => {
        const cached = await cache.match(cacheKey);
        if (cached) return cached;
        try {
          const netRes = await fetch(req);
          if (netRes && (netRes.ok || netRes.type === 'opaque')) {
            cache.put(cacheKey, netRes.clone()).then(() => {
              if (Math.random() < 0.03) trimTileCache();
            }).catch(() => {});
          }
          return netRes;
        } catch (err) {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  // 2. App shell (index.html y Leaflet): Network-First para recibir actualizaciones al instante
  if (url.origin === self.location.origin || url.hostname === 'unpkg.com') {
    event.respondWith(
      fetch(req)
        .then(netRes => {
          if (netRes && (netRes.ok || netRes.type === 'opaque')) {
            const copy = netRes.clone();
            caches.open(SHELL_CACHE).then(c => c.put(req, copy)).catch(() => {});
          }
          return netRes;
        })
        .catch(() => caches.match(req).then(r => r || caches.match('./index.html')))
    );
  }
});
