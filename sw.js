/* Liuli Ledger offline shell. Bump CACHE_NAME when shipping a new shell. */

const CACHE_NAME = "liuli-ledger-shell-v1.7.0";
const APP_SHELL = [
  "./",
  "./index.html",
  "./css/styles.css",
  "./js/app.js",
  "./js/core.js",
  "./js/icons.js",
  "./manifest.webmanifest",
  "./assets/icons/favicon-32.png",
  "./assets/icons/icon-180.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // `cache: "reload"` bypasses the HTTP cache so a new shell never precaches
      // a stale app.js / styles.css that Safari still has cached.
      .then((cache) =>
        Promise.all(
          APP_SHELL.map(async (url) => {
            const response = await fetch(url, { cache: "reload" });
            if (response.ok) await cache.put(url, response);
          }),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const isUpdate = keys.some((key) => key !== CACHE_NAME);
      await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
      await self.clients.claim();
      if (isUpdate) {
        // A shell was already installed, so this activation is an update.
        // Reload open pages so they stop running the previous app.js — without
        // this, updates look ignored until the user manually refreshes twice.
        const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        await Promise.all(
          clients.map((client) => {
            if (typeof client.navigate !== "function") return Promise.resolve();
            return client.navigate(client.url).catch(() => {});
          }),
        );
      }
    })(),
  );
});

async function refresh(request, isNavigation) {
  // `cache: "no-store"` makes the background refresh actually reach the network
  // instead of re-storing a stale HTTP-cached response.
  const response = await fetch(request, { cache: "no-store" });
  if (!response || !response.ok) return response;
  const cache = await caches.open(CACHE_NAME);
  await cache.put(request, response.clone());
  if (isNavigation) {
    await cache.put("./index.html", response.clone());
    await cache.put("./", response.clone());
  }
  return response;
}

async function handleFetch(event) {
  const { request } = event;
  if (request.method !== "GET") return fetch(request);

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return fetch(request);

  const isNavigation = request.mode === "navigate";
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: true });

  if (cached) {
    // Serve instantly, then quietly refresh the cached copy when online.
    event.waitUntil(
      refresh(request, isNavigation).catch(() => {
        /* Offline: the cached copy stays in charge. */
      }),
    );
    return cached;
  }

  try {
    return await refresh(request, isNavigation);
  } catch (error) {
    if (isNavigation) {
      const fallback =
        (await cache.match("./index.html")) ??
        (await cache.match("./")) ??
        (await cache.match(request, { ignoreSearch: true }));
      if (fallback) return fallback;
      return new Response("离线状态下暂时无法加载财富自由账本，请联网后再试。", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    return new Response("", { status: 504, statusText: "Offline" });
  }
}

self.addEventListener("fetch", (event) => {
  event.respondWith(handleFetch(event));
});
