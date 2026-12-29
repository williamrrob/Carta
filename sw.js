/* Carta's service worker: the installed app opens at once from its cache and works offline.
   Files that carry a version (?v=…) never change under that address: they are served from the cache
   and, when a new version arrives, the old one is dropped. The front page and other unversioned files
   are served from the cache while a fresh copy is fetched for next time. */
"use strict";
const CACHE = "carta-1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

async function versioned(req) {
  const cache = await caches.open(CACHE), hit = await cache.match(req); if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    const old = (await cache.keys(req, { ignoreSearch: true })).filter((r) => r.url !== req.url);
    try { await cache.put(req, res.clone()); await Promise.all(old.map((r) => cache.delete(r))); } catch (err) { /* storage full: serve it all the same */ }
  }
  return res;
}
async function plain(req, e) {
  const cache = await caches.open(CACHE), hit = await cache.match(req);
  const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()).catch(() => {}); return res; });
  if (!hit) return net;
  e.waitUntil(net.catch(() => {})); return hit;
}
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || url.searchParams.has("check")) return;
  e.respondWith(url.searchParams.has("v") ? versioned(e.request) : plain(e.request, e));
});
