// Service worker de Cuentas v2. Lo genera la compilación (vite.config.ts) con
// la lista exacta de archivos, así que cada versión tiene su propia caché y la
// anterior (también la de la v1) se borra al activarse.
const CACHE = 'cuentas-__VERSION__';
const APP = __ARCHIVOS__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(APP)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin === location.origin) {
    // La página, de la red si se puede (para recibir versiones nuevas); el
    // resto de archivos llevan su huella en el nombre y no cambian nunca.
    const pagina = e.request.mode === 'navigate';
    e.respondWith(pagina
      ? fetch(e.request).then((r) => { const c = r.clone(); caches.open(CACHE).then((k) => k.put('./', c)); return r; })
          .catch(() => caches.match('./'))
      : caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
  } else {
    // Librerías del CDN (Ionic, ECharts): caché primero, tienen versión fija.
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((resp) => {
      const c = resp.clone(); caches.open(CACHE).then((k) => k.put(e.request, c)); return resp;
    })));
  }
});
