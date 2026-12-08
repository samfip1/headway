// Offline play (RELEASE-005). Keeps every file of the current build cached, from the list the build writes
// (sw-manifest.json, see vite.config.ts). The page itself is network first: online, a load always gets the latest
// version and brings the cache up to it; offline, the cached page and files are served.
const CACHE = 'linesmith';

async function sync(page) {
  const cache = await caches.open(CACHE);
  const list = await (await fetch('/sw-manifest.json', { cache: 'no-store' })).json();
  const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
  await cache.addAll(list.filter((f) => !have.has(f)));
  await cache.put('/', page ?? (await fetch('/', { cache: 'no-store' })));
  // ponytail: an older build's files go once the new ones are in, so a tab still running that build offline can't
  // lazy-load a screen it hasn't opened yet. Keep two builds if that ever matters.
  await Promise.all([...have].filter((f) => f !== '/' && !list.includes(f)).map((f) => cache.delete(f)));
}

self.addEventListener('install', (e) => e.waitUntil(sync().then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return; // the leaderboard, for one
  if (req.mode === 'navigate')
    e.respondWith(
      fetch(req).then(
        (res) => {
          if (res.ok) e.waitUntil(sync(res.clone()).catch(() => {})); // offline again halfway: next load retries
          return res;
        },
        () => caches.match('/'),
      ),
    );
  // Hashed files never change, so a Vary header (`Vary: Origin` from some servers) mustn't make them miss
  else e.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit ?? fetch(req)));
});
