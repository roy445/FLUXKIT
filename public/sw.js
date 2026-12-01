// FLUXKIT service worker — conservative by design.
// - Precaches ONLY the offline shell (offline page, icons, manifest).
//   The home page is dynamic (festival theme, campaign banner, auth state)
//   and is never precached, so users never get a stale shell.
// - Pages: network-first, offline falls back to the cached /offline notice.
//   HTML responses are never cached — a failed tool page is never faked.
// - API routes (/api/*): network-only, never intercepted for caching.
//   Points, auth, gifts and check-ins must always be live data.
// - Hashed Next.js build assets (/_next/static/*): cache-first, immutable.
// - Other same-origin static assets: stale-while-revalidate.
// - Versioned cache name: bump CACHE_NAME when the precache list changes so
//   updates actually reach users (skipWaiting + clients.claim).
const CACHE_NAME = "fluxkit-pwa-v1";
const PRECACHE = [
  "/offline",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API routes: always live, never cached.
  if (url.pathname.startsWith("/api/")) return;

  // Hashed build assets: immutable, safe to cache-first.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok) cache.put(request, res.clone());
        return res;
      }),
    );
    return;
  }

  // Page navigations: network-first; offline shows the cached notice.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match("/offline").then((res) => res || Response.error()),
      ),
    );
    return;
  }

  // Other same-origin static assets (icons, manifest, favicon):
  // stale-while-revalidate — instant when cached, refreshed in background.
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const hit = await cache.match(request);
      const network = fetch(request)
        .then((res) => {
          if (res.ok) cache.put(request, res.clone());
          return res;
        })
        .catch(() => undefined);
      return hit || network.then((res) => res || Response.error());
    }),
  );
});
