// L1 / §8.2: Service-worker upgrade + offline + K12 start-time check (Playwright).
// Usage: CHROME=/usr/bin/google-chrome node tools/pro-tts/sw-upgrade.mjs [--old path/to/old/site]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const NEW_SITE = path.join(ROOT, 'site');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain',
};

function findChrome() {
  const candidates = [
    process.env.CHROME, process.env.CHROME_PATH, process.env.EDGE_PATH,
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const p of candidates) { try { if (fs.existsSync(p)) return p; } catch { /* next */ } }
  try { const pw = chromium.executablePath(); if (pw && fs.existsSync(pw)) return pw; } catch { /* not installed */ }
  return undefined;
}

function buildOldSite(tmp) {
  const argIdx = process.argv.indexOf('--old');
  if (argIdx > 0) {
    if (!process.argv[argIdx + 1]) throw new Error('--old needs a site directory');
    const dir = path.resolve(process.argv[argIdx + 1]);
    return { dir, baseline: dir };
  }
  const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  for (const ref of ['refs/heads/main', 'refs/remotes/origin/main']) {
    let commit;
    try { commit = git(['rev-parse', '--verify', ref + '^{commit}']); }
    catch { continue; }
    const archive = path.join(tmp, 'baseline.tar');
    git(['archive', '--format=tar', '--output=' + archive, commit, 'site']);
    execFileSync('tar', ['-xf', archive, '-C', tmp]);
    return { dir: path.join(tmp, 'site'), baseline: ref + '@' + commit };
  }
  throw new Error('No main or origin/main baseline. Pass --old with a baseline site directory.');
}

function startServer(initialDir) {
  let dir = initialDir;
  const srv = http.createServer((req, rsp) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(dir, p);
    if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); rsp.end(); return; }
    rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(f).pipe(rsp);
  });
  return new Promise(res => srv.listen(0, '127.0.0.1', () => res({
    url: `http://127.0.0.1:${srv.address().port}/`,
    setDir: d => { dir = d; },
    close: () => srv.close(),
  })));
}

const median = xs => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

async function measureStartTime(browser, url) {
  const ctx = await browser.newContext();
  try {
    const p = await ctx.newPage();
    await p.addInitScript(() => localStorage.setItem('chitas-reader.v1', JSON.stringify({ prefs: { il: true, locationChosen: true } })));
    const t0 = performance.now();
    await p.goto(url, { waitUntil: 'load' });
    await p.waitForFunction(() => document.body && document.body.innerText.trim().length > 20, null, { timeout: 15000 });
    return +(performance.now() - t0).toFixed(2);
  } finally {
    await ctx.close();
  }
}

const exe = findChrome();
if (!exe) { console.error('Chrome/Chromium not found (set CHROME=/usr/bin/google-chrome)'); process.exit(2); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chitas-sw-old-'));
let srv, browser;

try {
  const { dir: oldDir, baseline } = buildOldSite(tmp);
  srv = await startServer(oldDir);
  browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
  const newVer = fs.readFileSync(path.join(NEW_SITE, 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/)[1];
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  const seenHeaders = new Map();
  p.on('response', r => {
    const pathName = new URL(r.url()).pathname;
    if (pathName === '/' || pathName === '/js/app.js') seenHeaders.set(pathName, r.headers());
  });

  // 1. Install old SW and record baseline headers (no COI marker)
  await p.goto(srv.url);
  await p.evaluate(async () => { await navigator.serviceWorker.ready; });
  await p.reload();
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  const oldDocHeaders = { ...seenHeaders.get('/') };
  const oldAppHeaders = { ...seenHeaders.get('/js/app.js') };

  // 2. Upgrade to new SW without COI marker -> headers must remain byte-identical (no COOP/COEP/CORP)
  srv.setDir(NEW_SITE);
  await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  await p.waitForFunction(async v => {
    const c = navigator.serviceWorker.controller;
    if (!c) return false;
    return new Promise(res => {
      const t = setTimeout(() => res(false), 400);
      navigator.serviceWorker.addEventListener('message', e => { clearTimeout(t); res(e.data?.version === v); }, { once: true });
      c.postMessage('version');
    });
  }, newVer, { timeout: 20000 });

  seenHeaders.clear();
  await p.reload();
  const newDocHeaders = seenHeaders.get('/') || {};
  const newAppHeaders = seenHeaders.get('/js/app.js') || {};
  for (const h of ['cross-origin-opener-policy', 'cross-origin-embedder-policy', 'cross-origin-resource-policy']) {
    assert.equal(newDocHeaders[h], oldDocHeaders[h], `unexpected doc header change for ${h}`);
    assert.equal(newAppHeaders[h], oldAppHeaders[h], `unexpected app.js header change for ${h}`);
  }
  assert.equal(await p.evaluate(() => crossOriginIsolated), false);
  assert.equal(await p.evaluate(() => caches.has('pro-state')), false, 'non-opted device must not create pro-state cache');

  // 3. Opt-in COI marker -> COI active on next navigation
  await p.evaluate(async () => {
    await (await caches.open('pro-state')).put('coi-device', new Response('1'));
    navigator.serviceWorker.controller.postMessage({ type: 'coi-device' });
    await new Promise(r => setTimeout(r, 100));
  });
  seenHeaders.clear();
  await p.reload();
  assert.equal(await p.evaluate(() => crossOriginIsolated), true, 'crossOriginIsolated must be true with marker');
  assert.equal(seenHeaders.get('/')?.['cross-origin-opener-policy'], 'same-origin');
  assert.equal(seenHeaders.get('/')?.['cross-origin-embedder-policy'], 'credentialless');
  assert.equal(seenHeaders.get('/js/app.js')?.['cross-origin-embedder-policy'], 'credentialless');

  // 4. Offline after upgrade (with marker active -> still isolated & renders cleanly)
  await ctx.setOffline(true);
  await p.reload();
  assert.equal(await p.evaluate(() => crossOriginIsolated), true, 'offline after upgrade keeps COI');
  assert.ok(await p.evaluate(() => document.body.innerText.trim().length > 20), 'offline page renders');
  await ctx.close();

  // 5. K12. Warm each site, then alternate pair order and use a clean browser context for every sample.
  const times = { old: [], new: [] }, dirs = { old: oldDir, new: NEW_SITE };
  for (let i = -2; i < 10; i++) {
    for (const variant of i % 2 === 0 ? ['old', 'new'] : ['new', 'old']) {
      srv.setDir(dirs[variant]);
      const ms = await measureStartTime(browser, srv.url);
      if (i >= 0) times[variant].push(ms);
    }
  }
  const { old: oldTimes, new: newTimes } = times;
  const oldMed = median(oldTimes), newMed = median(newTimes), ratio = newMed / Math.max(1, oldMed);
  console.log(JSON.stringify({ ok: ratio <= 1.05, baseline, newVer, oldMed, newMed, ratio: +ratio.toFixed(3), oldTimes, newTimes }));
  assert.ok(ratio <= 1.05, `K12 start-time regression: old=${oldMed}ms new=${newMed}ms ratio=${ratio.toFixed(3)}`);
} finally {
  await browser?.close();
  srv?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
