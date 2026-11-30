/* Small Water Systems Drought Tool: offline helper (service worker).
   Nothing here needs updating. The app's own files and the live data are always fetched from the network first, so a new upload
   or a new reading shows at once; the copy kept here is used only when there is no signal. The map and chart libraries and the
   fonts have a version in their address, so the kept copy is used first. Map tiles are left to the browser. */
const KEEP = 'sws-v1';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png'];
const LIVE = /die-pygeoapi-|rcc-acis\.org|services\d?\.arcgis\.com|hydrowfs\.nationalmap\.gov|gis\.ose\.nm\.gov/;
const VERSIONED = /cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com/;

self.addEventListener('install', e => { e.waitUntil(caches.open(KEEP).then(c => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== KEEP).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

async function networkFirst(req){
  const c = await caches.open(KEEP);
  try{ const r = await fetch(req);
    if(r && r.ok){ await c.put(req, r.clone()).catch(() => {});
      // one copy per file: a new ?v= of the app's own files replaces the old one (the data file is 6 MB)
      const u = new URL(req.url); if(u.origin === location.origin && u.search) (await c.keys()).forEach(k => { const v = new URL(k.url); if(v.pathname === u.pathname && v.search !== u.search) c.delete(k); }); }
    return r; }
  catch(err){ const hit = await c.match(req, {ignoreSearch: req.mode === 'navigate'}); if(hit) return hit; throw err; }
}
async function cacheFirst(req){
  const c = await caches.open(KEEP), hit = await c.match(req); if(hit) return hit;
  const r = await fetch(req); if(r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()).catch(() => {}); return r;
}
self.addEventListener('fetch', e => {
  const req = e.request; if(req.method !== 'GET') return;
  const u = new URL(req.url);
  if(u.origin === location.origin || LIVE.test(u.hostname)) e.respondWith(networkFirst(req));
  else if(VERSIONED.test(u.hostname)) e.respondWith(cacheFirst(req));
});
