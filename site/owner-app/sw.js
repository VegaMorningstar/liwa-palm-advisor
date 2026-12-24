/* Liwa owners' app. The app shell and the public map (tiles, field outlines, map library) are kept on the phone, so the
   map opens fast and still works with a weak signal. The farm's own data (api/) is never stored: private, always fresh. */
const SHELL = "liwa-owner-shell-82", MAP = "liwa-owner-map-1";
const HOME = new URL("./", location.href).pathname;          // the app's folder: /owner/ on the server, …/owner/ inside the website
// with each change, raise the number here and the ?v= on owner.css and owner.js in index.html together, so a phone never pairs a new page with an old stylesheet
const FILES = ["./", "owner.css?v=80", "config.js?v=76", "owner.js?v=82", "icon-192.png", "manifest.webmanifest", "i18n/ar.json", "stickers/offline.webp", "stickers/oops.webp"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL && k !== MAP).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith(HOME + "api/")) return;
  // public map files: the server's public/ folder, or (in the website's demo copy) the website's own map folders outside the app
  if (!u.pathname.startsWith(HOME) || u.pathname.startsWith(HOME + "public/")) {            // from the phone first, then the network
    e.respondWith(caches.open(MAP).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }))));
    return;
  }
  // the app itself: fresh from the network, but a weak signal never leaves the owner waiting: after 3 s the copy on the phone shows
  e.respondWith(caches.match(e.request).then((kept) => {
    const net = fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)); } return r; });
    if (!kept) return net;
    return Promise.race([net.catch(() => kept), new Promise((ok) => setTimeout(() => ok(kept), 3000))]);
  }));
});
// The files the page fetched before this worker took charge (its very first opening) never passed through it: the page sends
// their addresses once the worker is ready, and they are kept, so the next opening works with no signal at all.
const sort = (u) => (!u.pathname.startsWith(HOME) || u.pathname.startsWith(HOME + "public/") ? MAP : SHELL);
self.addEventListener("message", (e) => {
  if (e.data?.type !== "keep" || !Array.isArray(e.data.urls)) return;
  e.waitUntil(Promise.all(e.data.urls.slice(0, 400).map(async (s) => {
    try { const u = new URL(s, location.href);
      if (u.origin !== location.origin || u.pathname.startsWith(HOME + "api/")) return;
      const c = await caches.open(sort(u)); if (await c.match(u.href)) return;
      const r = await fetch(u.href); if (r.ok) await c.put(u.href, r); } catch (_) { /* skipped: fetched again next time */ }
  })));
});
