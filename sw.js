// Service worker mínimo: permite instalar la app y muestra la última versión del index (y de las páginas hijas) sin conexión.
// No toca Supabase ni otros dominios (datos siempre en vivo).
const CACHE = 'replanteos-v101';
const PAGINAS = ['/', '/croquis.html', '/planillas.html', '/trasmisiones.html', '/suc.html', '/automacro.html', '/dietas.html'];
const PDFS_LOCALES = ['/Partes_CR.pdf', '/Plantilla_Fincas_Prioritarias.pdf', '/Correccion_direccion.pdf'];
self.addEventListener('install', e => {
  // Se cachea cada recurso por separado: si uno falla, los demás se guardan igualmente.
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(
    [...PAGINAS, ...PDFS_LOCALES, '/icon-192.png'].map(u => c.add(u))
  )));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  // librerías de PDF (cdnjs): se guardan al usarlas una vez para poder anotar PDFs sin conexión
  if (r.method === 'GET' && u.hostname === 'cdnjs.cloudflare.com' && /pdf/.test(u.pathname)) {
    e.respondWith(caches.match(r).then(h => h || fetch(r).then(res => { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r, cp)); return res; })));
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
