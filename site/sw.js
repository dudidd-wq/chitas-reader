// Service worker: app shell precache + cache-first for static text data. The voice cache ('voice-v1') is the page's.
// VERSION: bump on every deploy of the app shell. DATA_VERSION: content hash of site/data (tools/data-version.mjs).
// When texts are rebuilt the data cache name changes. On activate the texts the user had saved are carried over
// (round 4): files whose hash in data/manifest.json is unchanged are copied from the old cache, changed ones are
// re-fetched and checked against the manifest hash. Only when that succeeded is the old cache deleted; until then it
// remains an offline fallback, so an update while the network is poor never loses the 30-day save.
const VERSION = '1.0.276';
const DATA_VERSION = 'f563d41b2c03';
const SHELL = `shell-${VERSION}`;
const DATA = `data-${DATA_VERSION}`;
const MANIFEST = new URL('data/manifest.json', self.registration.scope).href;
const ASSETS = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/car-mode.js', 'js/daily-audio-client.js', 'js/offline.js', 'js/rav-warn.js', 'js/bavli-nps1.js', 'js/bavli-nps1-rules.js', 'js/calendar.js', 'js/texts.js', 'js/store.js', 'js/tts.js', 'js/tts-prep.js', 'js/chol.js', 'js/gloss.js', 'js/hnorm.js', 'js/niqqud.js', 'js/hayomyom-display.js', 'js/layout.js', 'js/zmanim.js', 'js/kivun.js', 'js/kivun-ui.js', 'js/wmm.js', 'js/divine.js', 'js/divine-tts.js', 'js/tts-said.js', 'js/tts-live-hl.js', 'js/tts-wrong.js', 'js/voice-ux.js', 'js/personal.js', 'js/sapach.js', 'js/sapach-ocr.js', 'js/sapach-pdf.js', 'js/tefila.js', 'js/tefila-state.js', 'js/siddur-conditions.js', 'js/siddur-smart.js', 'js/siddur-lang.js', 'js/library.js', 'js/library-ui.js', 'js/search.js', 'js/gemara-cycles.js', 'js/gemara-speech.js', 'js/aram-speech.js', 'js/aram-lexicon.js', 'js/aram-kula.js', 'js/vendor/hebcal.js',
  'js/piper.js', 'js/flags.js', 'js/pro-ui.js', 'js/pro-voice.js', 'js/pro-checks.js', 'js/pro-guard.js', 'js/pro-files.js', 'js/pro-sha256.js', 'js/analyzer.js', 'js/blue-core.js', 'js/blue-worker.js', 'js/phonikud-core.js', 'js/phonikud-worker.js', 'js/cloud.js', 'js/cloud-core.js', 'js/cloud-worker.js', 'js/piper-worker.js', 'js/piper-core.js', 'js/audio-post.js', 'js/g2p.js', 'js/shin-vav-lex.js', 'js/unvocal-lex.js', 'js/voice-files.js', 'js/voice-pitch.js',
  'fonts/NotoSerifHebrew.woff2', 'fonts/FrankRuhlLibre.woff2', 'fonts/EzraSIL.woff2', 'fonts/taamey-ashkenaz-medium.woff2', 'fonts/taamey-ashkenaz-bold.woff2', 'fonts/TaameyAshkenaz-LICENSE.txt', 'fonts/GPL-2.0.txt', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-512-maskable.png',
  'data/sources.json', 'data/tanya/index.json', 'data/rambam/index.json', 'data/glossary.json', 'data/rambam-errata.json', 'data/torah/index.json', 'data/tehillim/index.json', 'data/mitzvot/index.json', 'data/siddur/index.json', 'data/gemara/index.json', 'data/nach/index.json', 'data/sbiur/index.json'];
self.addEventListener('install', e => {
  e.waitUntil(Promise.all([
    caches.open(SHELL).then(c => c.addAll(ASSETS)),
    // the manifest that describes this data version is kept inside its cache (it is what the next update compares to)
    fetch(MANIFEST, { cache: 'no-store' }).then(async r => {
      if (!r.ok) return; const m = await r.clone().json();
      if (m.version === DATA_VERSION) await (await caches.open(DATA)).put(MANIFEST, r);
    }).catch(() => {}),
  ]).then(() => self.skipWaiting()));
});
const readManifest = async c => { try { return await (await c.match(MANIFEST))?.json() || null; } catch { return null; } };
const relOf = url => { const i = url.indexOf('/data/'); return i < 0 ? null : decodeURIComponent(url.slice(i + 6).split('?')[0]); };
async function sha16(buf) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16); }
async function migrateData() {
  const olds = (await caches.keys()).filter(k => k.startsWith('data-') && k !== DATA);
  if (!olds.length) return;
  const cur = await caches.open(DATA), man = await readManifest(cur);
  if (!man) return;  // cannot tell what changed: keep the old caches as an offline fallback
  for (const k of olds) {
    const old = await caches.open(k), oldMan = await readManifest(old);
    const reqs = (await old.keys()).filter(r => r.url !== MANIFEST);
    let ok = true;
    for (let i = 0; i < reqs.length; i += 6) await Promise.all(reqs.slice(i, i + 6).map(async req => {
      const rel = relOf(req.url);
      if (!rel || !man.files[rel] || await cur.match(req)) return;   // dropped from the data, or already there
      if (oldMan?.files?.[rel] === man.files[rel]) { const r = await old.match(req); if (r) await cur.put(req, r); return; }
      try {
        const r = await fetch(req.url, { cache: 'no-store' }), body = r.ok && await r.clone().arrayBuffer();
        if (body && await sha16(body) === man.files[rel]) await cur.put(req, r); else ok = false;
      } catch { ok = false; }
    }));
    if (ok) await caches.delete(k);
  }
}
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('shell-') && k !== SHELL).map(k => caches.delete(k))))
    .then(() => migrateData().catch(() => {}))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'version') e.source?.postMessage({ version: VERSION, data: DATA_VERSION }); });
// Cross-origin isolation for the pro voice (plan §8.2, §4.2): COOP same-origin + COEP credentialless are added to this
// origin's documents, workers and scripts ONLY on a device where the reader turned the pro voice on (the page stores
// 'coi-device' in the 'pro-state' cache) and only while flags.json does not say coi: off (remote kill switch).
// The request path never waits for the network: the flag is the last value stored in 'pro-state' ('coi-flag'), and
// flags.json is re-read (no-store, 1.5 s timeout, single flight, at most every 10 minutes) in the background via
// waitUntil. Everyone else gets byte-identical responses; any error here returns the original response (fail open).
const COI_DEST = new Set(['document', 'iframe', 'worker', 'sharedworker', 'script']);
let coiFlag = null, coiFlagAt = 0, coiDevice = null, coiRefresh = null;
async function refreshCoiFlag() {
  const ac = typeof AbortController === 'function' ? new AbortController() : null, t = setTimeout(() => ac?.abort(), 1500);
  try {
    const r = await fetch(new URL('flags.json', self.registration.scope).href, { cache: 'no-store', signal: ac?.signal });
    if (r.ok) { coiFlag = (await r.json()).coi !== 'off'; await (await caches.open('pro-state')).put('coi-flag', new Response(coiFlag ? 'on' : 'off')); }
  } finally { clearTimeout(t); }
}
async function coiState(e) {
  // caches.has first: a device that never turned the pro voice on gets no 'pro-state' cache at all
  if (coiDevice === null) coiDevice = (await caches.has('pro-state')) && !!(await (await caches.open('pro-state')).match('coi-device'));
  if (!coiDevice) return false;
  if (coiFlag === null) { const m = await (await caches.open('pro-state')).match('coi-flag'); coiFlag = m ? (await m.text()) !== 'off' : true; }
  if (!coiRefresh && Date.now() - coiFlagAt > 600e3) {
    coiFlagAt = Date.now();
    coiRefresh = refreshCoiFlag().catch(() => {}).finally(() => { coiRefresh = null; });
    try { e?.waitUntil?.(coiRefresh); } catch { /* the event is already settled: the refresh still runs */ }
  }
  return coiFlag !== false;
}
function addCOI(r) {
  if (!r || r.type === 'opaque' || r.type === 'opaqueredirect' || r.status === 0) return r;
  const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'credentialless'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
function respond(e, p) {
  if (!COI_DEST.has(e.request.destination)) { e.respondWith(p); return; }
  e.respondWith(Promise.all([p, coiState(e).catch(() => false)]).then(([r, on]) => { if (!on) return r; try { return addCOI(r); } catch { return r; } }));
}
self.addEventListener('message', e => { if (e.data && e.data.type === 'coi-device') { coiDevice = null; coiFlag = null; coiFlagAt = 0; } });
const NAV_TIMEOUT_MS = 3500;
function fetchNavWithTimeout(req, ms = NAV_TIMEOUT_MS) {
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  const p = fetch(req, ac ? { signal: ac.signal } : undefined).then(r => { clearTimeout(timer); return r; }, err => { clearTimeout(timer); throw err; });
  const to = new Promise((_, rej) => { timer = setTimeout(() => { ac?.abort(); rej(new Error('nav-timeout')); }, ms); });
  return Promise.race([p, to]);
}
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.href.split('?')[0] === MANIFEST) return;
  if (url.pathname.includes('/daily-audio/')) return;
  if (url.pathname.endsWith('/flags.json')) return;   // remote flags / kill switch: always the network, never a cache
  // Original SBL font/license are optional, fetched on use and retained across shell updates.
  if (/\/fonts\/(?:SBL_Hbrw\.ttf|SBL-LICENSE\.txt|(?:noto-rashi|taamey-d|keter-yg|cardo|david-libre|assistant)\/[^/]+)$/.test(url.pathname)) {
    respond(e, caches.open('optional-fonts-v1').then(async c => (await c.match(e.request)) || fetch(e.request).then(async r => { if (r.ok) await c.put(e.request, r.clone()); return r; })));
    return;
  }
  // A7: ARAM∖HEB form list, lazy, only when vocalized Gemara is read; kept across shell updates.
  if (/\/engine\/[^/]+$/.test(url.pathname)) {
    respond(e, caches.open('optional-engine-v1').then(async c => (await c.match(e.request)) || fetch(e.request).then(async r => { if (r.ok) await c.put(e.request, r.clone()); return r; })));
    return;
  }
  // OCR engine + Hebrew model: lazy, only when the ID-appendix feature is used; kept across shell updates.
  if (/\/ocr\/[^/]+$/.test(url.pathname)) {
    respond(e, caches.open('optional-ocr-v1').then(async c => (await c.match(e.request)) || fetch(e.request).then(async r => { if (r.ok) await c.put(e.request, r.clone()); return r; })));
    return;
  }
  // PDF.js: lazy, only when a PDF appendix is chosen; kept across shell updates.
  if (/\/vendor\/pdfjs\/[^/]+$/.test(url.pathname)) {
    respond(e, caches.open('optional-pdfjs-v1').then(async c => (await c.match(e.request)) || fetch(e.request).then(async r => { if (r.ok) await c.put(e.request, r.clone()); return r; })));
    return;
  }
  const isData = url.pathname.includes('/data/') && !/index\.json$|sources\.json$|glossary\.json$|rambam-errata\.json$/.test(url.pathname);
  if (isData) {
    // cache-first; offline, a text that only an older (not yet migrated) data cache holds is still served
    respond(e, caches.open(DATA).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => {
      if (r.ok) e.waitUntil(c.put(e.request, r.clone()));
      return r;
    }).catch(async err => (await caches.match(e.request)) || Promise.reject(err))));
    return;
  }
  // the local voice (site/voice/, ~38–92 MB): never precached and never put in the shell cache. The page stores it in
  // 'voice-v1' only after the reader presses "קול איכותי" (js/piper.js installVoice); here it is served from there.
  if (url.pathname.includes('/voice/')) {
    respond(e, caches.open('voice-v1').then(c => c.match(e.request)).then(m => m || caches.open('voice-pro-v1').then(c => c.match(e.request))).then(m => m || fetch(e.request)));
    return;
  }
  // shell: network-first with timeout for navigation (falls back cleanly on a half-dead network), cache-first for the rest
  if (e.request.mode === 'navigate') {
    respond(e, fetchNavWithTimeout(e.request).then(r => {
      if (r.ok) { const cl = r.clone(); e.waitUntil(caches.open(SHELL).then(c => c.put('index.html', cl))); return r; }
      if (r.status >= 500) return caches.match('index.html').then(m => m || r);
      return r;
    }).catch(() => caches.match('index.html')));
    return;
  }
  respond(e, caches.match(e.request, { ignoreSearch: true }).then(m => m || fetch(e.request).then(r => {
    if (r.ok) { const cl = r.clone(); e.waitUntil(caches.open(SHELL).then(c => c.put(e.request, cl))); }
    return r;
  })));
});
