import test from 'node:test'; import assert from 'node:assert/strict';
import { normalizeIPA, encodeIPA, finish, SR } from '../site/js/blue-core.js';
test('final chunk gets a full stop, non-final sub-chunk does not (no sentence-final contour)', () => {
  assert.equal(normalizeIPA('lo toχal'), 'lo toχal.');
  assert.equal(normalizeIPA('lo toχal', { final: false }), 'lo toχal');
  assert.equal(normalizeIPA('lo toχal.', { final: false, cont: ',' }), 'lo toχal,');
  assert.equal(normalizeIPA('ma ze?'), 'ma ze?');
});
test('segments: only the last one closes, and final:false reaches it', () => {
  const c2i = {}; for (const ch of '<>/hen loteaχ.,') c2i[ch] = Object.keys(c2i).length;
  const a = encodeIPA([{ lang: 'he', ipa: 'lo' }, { lang: 'en', ipa: 'tea' }], c2i), b = encodeIPA([{ lang: 'he', ipa: 'lo' }, { lang: 'en', ipa: 'tea' }], c2i, 'he', { final: false });
  assert.equal(a.ids.filter(i => i === c2i['.']).length, 1); assert.equal(b.ids.filter(i => i === c2i['.']).length, 0);
});
test('tail trim keeps >= 60 ms after the last voiced window and never cuts before 85%', () => {
  const n = SR, w = new Float32Array(n); for (let i = 0; i < Math.round(n * 0.5); i++) w[i] = 0.3 * Math.sin(i / 7);
  const out = finish(w, 1); assert.equal(out.length, n); // silence starts at 50% < 85%: no cut
  const w2 = new Float32Array(n); for (let i = 0; i < Math.round(n * 0.9); i++) w2[i] = 0.3 * Math.sin(i / 7);
  const o2 = finish(w2, 1); assert.ok(o2.length >= Math.round(n * 0.9) + Math.round(SR * 0.05) && o2.length <= n);
});
test('continuation mark never doubles; a non-last language segment keeps its question mark', () => {
  assert.equal(normalizeIPA('lo toχal,', { final: false, cont: ',' }), 'lo toχal,');
  assert.equal(normalizeIPA('lo toχal ,', { final: false, cont: ',' }), 'lo toχal,');
  const c2i = {}; for (const ch of '<>/hen loteaχ.,?') c2i[ch] = Object.keys(c2i).length;
  const r = encodeIPA([{ lang: 'en', ipa: 'tea?' }, { lang: 'he', ipa: 'lo' }], c2i);
  assert.equal(r.ids.filter(i => i === c2i['?']).length, 1); assert.equal(r.ids.filter(i => i === c2i['.']).length, 1);
});
