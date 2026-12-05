// Funciona sin conexión: la app y las librerías desde caché; los datos, de la red si se puede.
const CACHE = 'cuentas-v1';
const APP = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(APP)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.hostname === 'api.github.com') return;
  const datos = /\.(enc|json)$/.test(url.pathname) || url.origin === location.origin;
  if (datos) {   // red primero, caché si no hay conexión
    e.respondWith(fetch(e.request).then((r) => { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request.url.split('?')[0], copia)); return r; })
      .catch(() => caches.match(e.request.url.split('?')[0]).then((r) => r || caches.match('index.html'))));
  } else {       // librerías del CDN: caché primero (tienen versión fija)
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((resp) => { const copia = resp.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); return resp; })));
  }
});
