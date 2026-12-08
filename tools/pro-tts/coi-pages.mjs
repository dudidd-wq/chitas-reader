// G0 item 8 – COI smoke over the main pages (plan §8.2): with the pro voice opted in on the device, the service worker
// adds COOP same-origin + COEP credentialless to this origin's documents/workers/scripts. Every main page must render
// with no page error, no failed same-origin request and no blocked resource, and crossOriginIsolated must be true.
// Usage: serve site/ (python3 -m http.server PORT -d site) then: CHROME=/usr/bin/google-chrome node tools/pro-tts/coi-pages.mjs PORT
import { chromium } from 'playwright-core';
const PORT = process.argv[2] || 45011, BASE = `http://127.0.0.1:${PORT}/`;
const iso = new Date().toISOString().slice(0, 10);
const PAGES = ['#/', `#/d/${iso}`, `#/r/chumash/${iso}`, `#/r/tanya/${iso}`, `#/r/tehillim/${iso}`, `#/r/ravyomi/${iso}`, `#/r/hayomyom/${iso}`, `#/r/dafyomi/${iso}`, '#/siddur', '#/lib', '#/search', '#/zmanim', '#/kivun', '#/sources', '#/about', '#/offline', '#/settings', '#/tehillim'];
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext(), p = await ctx.newPage(), res = { coi: null, pages: [] };
let errs = [];
p.on('pageerror', e => errs.push('pageerror: ' + e.message));
p.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
p.on('requestfailed', r => { if (r.url().startsWith(BASE)) errs.push('failed: ' + r.url() + ' ' + (r.failure()?.errorText || '')); });
p.on('response', r => { if (r.url().startsWith(BASE) && r.status() >= 400 && !/flags\.json/.test(r.url())) errs.push(`HTTP ${r.status()} ${r.url()}`); });
await p.goto(BASE); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
await p.evaluate(async () => { await (await caches.open('pro-state')).put('coi-device', new Response('1')); navigator.serviceWorker.controller.postMessage({ type: 'coi-device' }); });
await p.reload(); await p.waitForTimeout(800);
res.coi = await p.evaluate(() => crossOriginIsolated);
for (const h of PAGES) {
  errs = [];
  await p.goto(BASE + h); await p.waitForTimeout(2500);
  const st = await p.evaluate(() => ({ coi: crossOriginIsolated, text: document.body.innerText.length, imgsBroken: [...document.images].filter(i => i.complete && !i.naturalWidth).length, fonts: document.fonts.status }));
  res.pages.push({ h, ...st, errors: errs.slice(0, 8), ok: st.coi && st.text > 50 && !st.imgsBroken && !errs.length });
  console.log(res.pages.at(-1).ok ? 'ok  ' : 'FAIL', h, JSON.stringify(st), errs.slice(0, 3).join(' | '));
}
// kill switch: with the opt-in removed, the next navigation is not isolated
await p.evaluate(async () => { await (await caches.open('pro-state')).delete('coi-device'); navigator.serviceWorker.controller.postMessage({ type: 'coi-device' }); });
await p.goto(BASE + '#/about'); await p.reload(); await p.waitForTimeout(800);
res.afterOptOut = await p.evaluate(() => crossOriginIsolated);
console.log(JSON.stringify({ coi: res.coi, afterOptOut: res.afterOptOut, pass: res.coi && !res.afterOptOut && res.pages.every(x => x.ok) }));
await b.close();
process.exit(res.coi && !res.afterOptOut && res.pages.every(x => x.ok) ? 0 : 1);
