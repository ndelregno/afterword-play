/*
 * Tailword's service worker: lets the game open and play with no connection. Built into
 * dist/sw.js by the plugin in vite.config.ts, which fills in BUILD and PRECACHE (this file is
 * plain JavaScript, not bundled). Registered by src/main.tsx in production builds.
 *
 * - Pages (the game, about, privacy) are network-first: when online, every visit gets the newest
 *   version (revalidated past the browser's HTTP cache), so an update is never stuck behind an
 *   old copy. Offline, or with no answer within NETWORK_TIMEOUT_MS, the saved copy is used.
 * - Built files in assets/ have a content hash in their names and never change: cache-first.
 * - Other site files (icons, manifest, page styles) are served from the cache and refreshed in
 *   the background.
 * - Anything on another origin (the game's server: leaderboards, sync, inbox, stats) and any
 *   non-GET request is left alone; the game queues those while offline.
 *
 * Each build gets its own cache; older ones are deleted when this one takes over.
 * To switch offline support off in an emergency: deploy a sw.js that calls
 * self.registration.unregister() and deletes its caches (see docs/design.md, Platform).
 */
const BUILD = "v0.211-3ba43cca";
const PRECACHE = ["./","./about.html","./assets/App-R9S_ZDuj.js","./assets/ErrorBoundary-Dp91XuXV.js","./assets/data-a9QZpksl.js","./assets/index-CXk4nNV4.css","./assets/index-DFIZYesp.js","./assets/puzzles-DJgTkJWF.js","./favicon.svg","./icons/apple-touch-icon.png","./icons/icon-192.png","./icons/icon-512.png","./index.html","./manifest.webmanifest","./pages.css","./privacy.html","./robots.txt","./sitemap.xml"];
const CACHE = `tailword-${BUILD}`;
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // cache: 'reload' skips the browser's HTTP cache, so the copies saved are this build's.
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tailword-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' || url.pathname.endsWith('.html')) {
    event.respondWith(networkFirst(request));
  } else if (url.pathname.includes('/assets/')) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(event, request));
  }
});

/** The newest page when online; the saved one when offline or slow. */
async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await withTimeout(fetch(request, { cache: 'no-cache' }), NETWORK_TIMEOUT_MS);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    const saved =
      (await cache.match(request, { ignoreSearch: true })) ??
      // Any navigation (e.g. tailword.app/?x or /#endless) can be answered with the game page.
      (request.mode === 'navigate' ? (await cache.match('./')) ?? (await cache.match('./index.html')) : undefined);
    return saved ?? Response.error();
  }
}

/** Built files never change once named: use the saved copy, or fetch and save it. */
async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

/** Answer from the cache at once, and refresh the copy in the background. */
async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request);
  const refresh = fetch(request)
    .then((response) => {
      if (response.ok) return cache.put(request, response.clone()).then(() => response);
      return response;
    })
    .catch(() => undefined);
  if (saved) {
    event.waitUntil(refresh);
    return saved;
  }
  return (await refresh) ?? Response.error();
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
