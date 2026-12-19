// Service worker mínimo: permite instalar la app y muestra la última versión del index (y de las páginas hijas) sin conexión.
// No toca Supabase ni otros dominios (datos siempre en vivo).
const CACHE = 'replanteos-v177';
const PAGINAS = ['/', '/croquis.html', '/planillas.html', '/trasmisiones.html', '/suc.html', '/automacro.html', '/volcado.html', '/dietas.html'];
const PDFS_LOCALES = ['/Partes_CR.pdf', '/Plantilla_Fincas_Prioritarias.pdf', '/Correccion_direccion.pdf'];
// librerías externas con versión fija: se guardan al instalar para que las páginas abran sin conexión
const LIBS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.111.0/dist/umd/supabase.js',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js',
  'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'
];
self.addEventListener('install', e => {
  // Se cachea cada recurso por separado: si uno falla, los demás se guardan igualmente.
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(
    [...PAGINAS, ...PDFS_LOCALES, '/icon-192.png', ...LIBS].map(u => c.add(u))
  )));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  // librerías externas (las de LIBS y las de PDF): primero la copia guardada; solo se guardan respuestas correctas
  if (r.method === 'GET' && (LIBS.includes(r.url) || (u.hostname === 'cdnjs.cloudflare.com' && /pdf/.test(u.pathname)))) {
    e.respondWith(caches.match(r.url, { ignoreVary: true }).then(h => h || fetch(r.url, { mode: 'cors', credentials: 'omit' })
      .then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r.url, cp)); } return res; })
      .catch(() => fetch(r))));
    return;
  }
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  // plantillas PDF: red primero (por si se actualizan) y caché de respaldo sin conexión
  if (PDFS_LOCALES.includes(u.pathname)) {
    e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(u.pathname, cp)); } return res; })
      .catch(() => caches.match(u.pathname)));
    return;
  }
  if (r.mode === 'navigate' && PAGINAS.includes(u.pathname === '/index.html' ? '/' : u.pathname)) {
    const key = u.pathname === '/index.html' ? '/' : u.pathname;
    e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(key, cp)); } return res; })
      .catch(() => caches.match(key)));
  }
});
