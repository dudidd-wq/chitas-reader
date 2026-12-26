import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const store = fs.readFileSync('site/js/store.js', 'utf8');
const app = fs.readFileSync('site/js/app.js', 'utf8');
const css = fs.readFileSync('site/css/app.css', 'utf8');
const sw = fs.readFileSync('site/sw.js', 'utf8');

test('1.0.270: local-only fullscreen read-aloud prefs default and sanitize', () => {
  assert.match(store, /ttsFullScreen:\s*'auto'/);
  assert.match(store, /ttsFullScreenSize:\s*'xlarge'/);
  assert.match(store, /\['off', 'manual', 'auto'\]\.includes\(prefs\.ttsFullScreen\)/);
  assert.match(store, /\['large', 'xlarge', 'xxlarge'\]\.includes\(prefs\.ttsFullScreenSize\)/);
});

test('1.0.270: fullscreen overlay, toggle button, settings fields, and Android Auto car toggle exist', () => {
  assert.match(app, /id="tts-fs"/);
  assert.match(app, /id="t-fs"/);
  assert.match(app, /id="fs-mode-set"/);
  assert.match(app, /id="fs-size-set"/);
  assert.match(app, /ChitasAutoDisplay/);
  assert.match(app, /updateFullScreenContent\(el, chunk\)/);
  assert.match(css, /\.tts-fs\[data-fs-size="xxlarge"\] \.tts-fs-text/);
  assert.match(sw, /const VERSION = '1\.0\.270'/);
});
