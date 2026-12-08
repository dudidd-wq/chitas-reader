// Emergency service worker (plan §8.2, PRO-TTS-ROLLBACK.md step 3). NOT registered by the app. If a service-worker bug
// ever stops pages from loading, copy this file over sw.js and deploy: browsers fetch sw.js without the cache on their
// next visit, install this worker, which unregisters itself and reloads its pages from the network. It deletes no data:
// lessons, progress, settings and every voice cache stay; only the COI marker is removed (no isolation headers any more).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    try { if (await caches.has('pro-state')) await (await caches.open('pro-state')).delete('coi-device'); } catch { /* storage blocked */ }
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) { try { c.navigate(c.url); } catch { /* not navigable */ } }
  })());
});
// no fetch handler: every request goes to the network
