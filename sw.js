const CACHE = 'koalendario-cache';
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req.url, { cache: 'no-store' });
      if (res.ok) { const c = await caches.open(CACHE); c.put(req, res.clone()); }
      return res;
    } catch (err) {
      const c = await caches.open(CACHE);
      const m = await c.match(req, { ignoreSearch: true });
      if (m) return m;
      throw err;
    }
  })());
});

/* notifica del mattino: il server manda solo "è ora"; il testo lo scrive il telefono
   con il riepilogo dei giorni salvato dall'app (gli impegni non escono mai dal telefono) */
const pad = n => String(n).padStart(2, '0');
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let body = 'Apri Koalendario per vedere la tua giornata.';
    try {
      const c = await caches.open('koalendario-dati');
      const r = await c.match(new URL('koal-giorni.json', self.registration.scope).href);
      if (r) {
        const j = await r.json(), d = new Date(), k = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
        if (j && j.days && j.days[k]) body = j.days[k];
      }
    } catch (err) {}
    await self.registration.showNotification('Buongiorno! Il tuo giorno 🐨', { body: body, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'mattino', data: { url: self.registration.scope } });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const ws = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of ws) { if ('focus' in w) return w.focus(); }
    return self.clients.openWindow(self.registration.scope);
  })());
});
