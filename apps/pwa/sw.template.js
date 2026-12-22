// The offline app shell. The build fills in the version and the file list.
//
// - Only the app's own files are kept. Requests to other sites, and anything
//   that isn't a plain read, go straight to the network, untouched.
// - A new version waits until every NEXUS window is closed. It never replaces
//   the app while it is open, so an update can't cut off a run.
const VERSION = '__VERSION__';
const PREFIX = 'nexus-app-';
const CACHE = PREFIX + VERSION;
const FILES = [/* __FILES__ */];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // 'reload' skips the browser's own cache: a version is never a mix of old and new files.
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)),
        ),
      )
      // The first install can serve this window too: there is no older version to protect.
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit =
        request.mode === 'navigate'
          ? await cache.match('./index.html')
          : await cache.match(request, { ignoreSearch: true });
      return hit ?? fetch(request);
    }),
  );
});
