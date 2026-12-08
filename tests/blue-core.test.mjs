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
test('release(): waits for the in-flight synth, then later synth() rejects with blue-released', async () => {
  const { createBlue } = await import('../site/js/blue-core.js');
  const log = [];
  class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } dispose() {} }
  const tick = () => new Promise(r => setTimeout(r, 5));
  const sess = name => ({ async run(f) { await tick(); log.push(name);
    if (name === 'dp') return { duration: new Tensor('float32', Float32Array.of(0.2), [1]) };
    if (name === 'te') return { text_emb: new Tensor('float32', new Float32Array(4), [1]) };
    if (name === 've') return { denoised_latent: new Tensor('float32', f.noisy_latent.data.slice(), f.noisy_latent.dims) };
    return { waveform: new Tensor('float32', new Float32Array(Math.round(0.2 * 44100)).fill(0.1), [1]) }; }, async release() { log.push('release-' + name); } });
  const ort = { Tensor, InferenceSession: { create: async b => sess(b.name) } };
  const vocab = { char_to_id: Object.fromEntries([...'<>/heloa .,'].map((c, i) => [c, i])) };
  const files = Object.fromEntries(['dp', 'te', 've', 'voc'].map(k => [k, { name: k }]));
  const blue = await createBlue(ort, { files, vocab });
  const voice = { style_dp: { data: [[[[0]]]], dims: [1, 1, 1] }, style_ttl: { data: [[[[0]]]], dims: [1, 1, 1] } };
  const inflight = blue.synth('lo', { voice, steps: 2 });
  const rel = blue.release();
  await assert.rejects(blue.synth('lo', { voice, steps: 2 }), /blue-released/);
  const r = await inflight; assert.ok(r.audio.length > 0); await rel;
  assert.ok(log.indexOf('voc') < log.indexOf('release-dp'), 'sessions released only after the in-flight synth finished');
});
test('empty or punctuation-only chunks become empty text, never a stray mark', () => {
  assert.equal(normalizeIPA(''), ''); assert.equal(normalizeIPA('   ', { final: false, cont: ',' }), ''); assert.equal(normalizeIPA(' . '), '');
});
