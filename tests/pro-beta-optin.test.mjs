import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { proVisible, sanitizeFlags } from '../site/js/flags.js';

// 16.12.2026 (owner): the pro voice can be enabled from the read-aloud settings, with no unlock code.
// flags.json pro:"beta" shows the pro section to everyone; the engine itself stays "לא בשימוש" until the reader picks it.
test('shipped flags: pro is "beta" (section visible, engine off by default)', () => {
  const site = JSON.parse(fs.readFileSync(new URL('../site/flags.json', import.meta.url), 'utf8'));
  assert.equal(site.pro, 'beta');
  assert.equal(sanitizeFlags(site).pro, 'beta');
});
test('beta: pro section visible without any unlock; pro:off and ?safe=1 still hide it; hidden still needs the unlock', () => {
  const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  assert.equal(proVisible({ pro: 'beta' }, mem(), false), true);
  assert.equal(proVisible({ pro: 'off' }, mem(), false), false);
  assert.equal(proVisible({ pro: 'beta' }, mem(), true), false);
  assert.equal(proVisible({ pro: 'hidden' }, mem(), false), false);
});
test('pro settings: default engine choice is "לא בשימוש" unless the reader chose pro/cloud', () => {
  const src = fs.readFileSync(new URL('../site/js/pro-ui.js', import.meta.url), 'utf8');
  assert.match(src, /name="proEngine" value="off" \$\{\!\['pro', 'cloud'\]\.includes\(prefs\.ttsEngine\) \? 'checked' : ''\}/);
  const store = fs.readFileSync(new URL('../site/js/store.js', import.meta.url), 'utf8');
  assert.match(store, /ttsEngine: 'web'/);
});
