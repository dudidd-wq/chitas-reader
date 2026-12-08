// Smoke test of the G0 bench worker (tools/pro-tts/coi-bench/worker.js) against a stub ORT: catches reference errors
// before an ARM run is spent on them (r9 review M1).
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../tools/pro-tts/coi-bench/worker.js', import.meta.url), 'utf8')
  .replace(/^import .*$/mg, '').replace("await import('./js/piper-core.js')", '__piperCore').replace('onmessage =', '__box.onmessage =');
class Tensor { constructor(t, d, dims) { this.type = t; this.data = d; this.dims = dims; } dispose() { this.disposed = true; } }
const ort = { Tensor, env: { wasm: {} }, InferenceSession: { create: async () => ({ async run() { return { y: new Tensor('float32', new Float32Array(1), [1]) }; }, async release() {} }) } };
const fetch = async () => ({ arrayBuffer: async () => new ArrayBuffer(8), json: async () => ({}) });
const __piperCore = { createVoice: async () => ({ sampleRate: 22050, synth: async () => ({ audio: new Float32Array(22050) }) }) };
async function call(data) {
  const msgs = []; const __box = {};
  new Function('ort', 'createBlue', 'SR', 'fetch', 'postMessage', 'location', 'self', '__piperCore', '__box', src)(ort, null, 44100, fetch, m => msgs.push(m), { href: 'http://x/' }, { crossOriginIsolated: true }, __piperCore, __box);
  await __box.onmessage({ data }); return msgs.at(-1);
}
test('phonikud() runs to completion (buffer and url)', async () => {
  for (const src of ['buffer', 'url']) { const r = await call({ engine: 'phonikud', durSec: 0, src }); assert.equal(r.ok, true, r.err); assert.equal(typeof r.loadMs, 'number'); assert.ok(r.nRuns >= 3); }
});
test('piper() runs to completion', async () => { const r = await call({ engine: 'piper', variant: 'v.onnx', reps: 1 }); assert.equal(r.ok, true, r.err); assert.ok(r.runs.length === 5); });
