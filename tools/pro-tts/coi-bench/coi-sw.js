// G0 COI bench SW: inject COOP same-origin + COEP credentialless on document/worker/sharedworker/same-origin script (plan §8.2)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const d = e.request.destination; if (!(e.request.mode === 'navigate' || d === 'worker' || d === 'sharedworker' || (d === 'script' && new URL(e.request.url).origin === location.origin))) return; // workers take COEP from their own script response
  e.respondWith(fetch(e.request).then(r => { const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'credentialless'); return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h }); }));
});
