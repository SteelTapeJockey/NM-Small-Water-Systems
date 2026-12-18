/* Small Water Systems Drought Tool: offline helper (service worker).
   Nothing here needs updating. The app's own files and the live data are fetched from the network first, so a new upload or a new
   reading shows at once; the copy kept here is used when there is no signal, and, for the app's own files only, when the network
   has not answered within SLOW_MS (a weak signal otherwise leaves the page waiting for the browser's own, much longer, timeout).
   Live readings are never replaced by an old copy just because the service is slow: the page has its own time limit and Try again
   buttons. The map and chart libraries and the fonts have a version in their address, so the kept copy is used first. Map tiles
   are left to the browser. */
// KEEP is the cache name. Changing it makes the activate handler below delete every older cache, which is how a browser that
// kept an older copy of the page is made to drop it. Bumped to v2 on Dec 17, 2026, when Spanish was removed: a browser
// holding the bilingual index.html could otherwise have been served it on a slow connection, Spanish and all.
const KEEP = 'sws-v2';
const SLOW_MS = 8000;
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png'];
const LIVE = /weaver-api\.newmexicowaterdata\.org|die-pygeoapi-|rcc-acis\.org|services\d?\.arcgis\.com|hydrowfs\.nationalmap\.gov|gis\.ose\.nm\.gov/;
const VERSIONED = /cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com/;

self.addEventListener('install', e => { e.waitUntil(caches.open(KEEP).then(c => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== KEEP).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

// the network answer, kept for next time (one copy per file: a new ?v= of the app's own files replaces the old one; the data file is 6 MB)
async function fromNetwork(req, c){
  const r = await fetch(req);
  if(r && r.ok){ await c.put(req, r.clone()).catch(() => {});
    const u = new URL(req.url); if(u.origin === location.origin && u.search) (await c.keys()).forEach(k => { const v = new URL(k.url); if(v.pathname === u.pathname && v.search !== u.search) c.delete(k); }); }
  return r;
}
async function networkFirst(e, slowOk){
  const req = e.request, c = await caches.open(KEEP), net = fromNetwork(req, c);
  net.catch(() => {});          // a failure is handled below; this only stops it being reported before then
  const kept = () => c.match(req, {ignoreSearch: req.mode === 'navigate'});
  const hit = await kept();
  if(!slowOk || !hit){          // live services, or nothing kept yet: the network answer, or the kept copy only if the network fails
    try{ return await net; }catch(err){ if(hit) return hit; throw err; } }
  e.waitUntil(net.catch(() => {}));   // the slow answer still refreshes the kept copy
  return Promise.race([net.catch(() => hit), new Promise(res => setTimeout(() => res(hit), SLOW_MS))]);
}
async function cacheFirst(req){
  const c = await caches.open(KEEP), hit = await c.match(req); if(hit) return hit;
  const r = await fetch(req); if(r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()).catch(() => {}); return r;
}
self.addEventListener('fetch', e => {
  const req = e.request; if(req.method !== 'GET') return;
  const u = new URL(req.url);
  if(u.origin === location.origin) e.respondWith(networkFirst(e, true));
  else if(LIVE.test(u.hostname)) e.respondWith(networkFirst(e, false));
  else if(VERSIONED.test(u.hostname)) e.respondWith(cacheFirst(req));
});
