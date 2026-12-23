import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isMobile } from '../site/js/pro-checks.js';

// 17.12.2026 (owner, phone): "המסך עף" – after the 107 MB pro download finished, the page reloaded itself once to turn on
// cross-origin isolation, the settings closed and the lesson came back. On a phone that reload is gone (self-test runs in place);
// on a computer the reload stays but the הקראה settings reopen afterwards.
const ui = fs.readFileSync(new URL('../site/js/pro-ui.js', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../site/js/app.js', import.meta.url), 'utf8');

test('phones are detected as mobile', () => {
  assert.equal(isMobile({ userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36' }), true);
  assert.equal(isMobile({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', maxTouchPoints: 5, platform: 'iPhone' }), true);
  assert.equal(isMobile({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36' }), false);
});
test('both one-time reloads are skipped on a phone', () => {
  assert.match(ui, /const deferReload = \(\) => isMobile\(\);/);
  const reloads = ui.split('\n').filter(l => /location\.reload\(\)/.test(l));
  assert.equal(reloads.length, 2);
  for (const l of reloads) assert.match(l, /&& !deferReload\(\)\)/);
});
test('a reload started by the pro settings marks the sheet to reopen, and the app reopens it', () => {
  const reloads = ui.split('\n').filter(l => /location\.reload\(\)/.test(l));
  for (const l of reloads) assert.match(l, /lsSet\(REOPEN_SHEET, '1'\)/);
  assert.match(app, /localStorage\.getItem\('pro-reopen-tts-sheet'\) === '1'/);
  assert.match(app, /openSheet\('tts'\)/);
});
test('model loading after the download is guarded so a failure is shown, not thrown', () => {
  assert.match(ui, /await showSelfTest\(\)/);
  assert.match(ui, /await job\.done;[\s\S]*?catch \(e\) \{\s+st\.textContent = 'הבדיקה העצמית נכשלה/);
  assert.match(ui, /ההקראה תמשיך בקול הקיים/);
});
test('service worker is 1.0.267 and the opt-in stays beta', () => {
  assert.match(fs.readFileSync(new URL('../site/sw.js', import.meta.url), 'utf8'), /VERSION = '1\.0\.267'/);
  assert.equal(JSON.parse(fs.readFileSync(new URL('../site/flags.json', import.meta.url), 'utf8')).pro, 'beta');
});
