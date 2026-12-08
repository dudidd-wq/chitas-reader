// Smoke test of the G0 bench worker (tools/pro-tts/coi-bench/worker.js) against a stub ORT: catches reference errors
// before an ARM run is spent on them (r9 review M1).
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../tools/pro-tts/coi-bench/worker.js', import.meta.url), 'utf8')
  .replace(/^import .*$/mg, '').replace("await import('./js/piper-core.js')", '__piperCore').replace('onmessage =', '__box.onmessage =');
class Tensor { constructor(t, d, dims) { this.type = t; this.data = d; this.dims = dims; } dispose() { this.disposed = true; } }
const ort = { Tensor, env: { wasm: {} }, InferenceSession: { create: async () => ({ async run() { return { y: new Tensor('float32', new Float32Array(1), [1]) }; }, async release() {} }) } };
const fetch = async () => ({ arrayBuffer: async () => new ArrayBuffer(8), json: async () => ({}) });
const __piperCore = { createVoice: async () => ({ sampleRate: 22050, synth: async () => ({ audio: new Float32Array(22050) }) }) };
const createBlue = async () => ({ async synth() { return { audio: new Float32Array(44100) }; }, async release() {} });
async function call(data) {
  const msgs = []; const __box = {};
  new Function('ort', 'createBlue', 'SR', 'fetch', 'postMessage', 'location', 'self', '__piperCore', '__box', src)(ort, createBlue, 44100, fetch, m => msgs.push(m), { href: 'http://x/' }, { crossOriginIsolated: true }, __piperCore, __box);
  await __box.onmessage({ data }); return msgs.at(-1);
}
test('phonikud() runs to completion (buffer and url)', async () => {
  for (const src of ['buffer', 'url']) { const r = await call({ engine: 'phonikud', durSec: 0, src }); assert.equal(r.ok, true, r.err); assert.equal(typeof r.loadMs, 'number'); assert.equal(r.nRuns, 1); assert.equal(typeof r.blockMs, 'number'); }
  const b = await call({ engine: 'phonikud', durSec: 0, tokens: 500, pthreads: 4 }); assert.equal(b.ok, true, b.err); assert.equal(b.nRuns, 7); assert.equal(b.threads, 4);
});
test('piper() runs to completion', async () => { const r = await call({ engine: 'piper', variant: 'v.onnx', reps: 1 }); assert.equal(r.ok, true, r.err); assert.ok(r.runs.length === 5); });
test('BlueV3 branch runs to completion (stub createBlue)', async () => { const r = await call({ threads: 4, steps: 4, voice: 'daniel', soakSec: 0 }); assert.equal(r.ok, true, r.err); assert.equal(r.shortRuns.length, 3); assert.equal(typeof r.coldRtf, 'number'); });
test('BlueV3 soak path produces drift (stub createBlue)', async () => { const r = await call({ threads: 4, steps: 4, soakSec: 50 }); assert.equal(r.ok, true, r.err); assert.ok(r.soakChunks > 40); assert.equal(typeof r.drift, 'number'); });
test('BlueV3 swapMode skips the RTF benchmark synths and counts the cold synth audio', async () => {
  const r = await call({ threads: 4, steps: 4, soakSec: 5, swapMode: true }); assert.equal(r.ok, true, r.err);
  assert.equal(r.shortRuns.length, 0); assert.equal(r.longRuns.length, 0); assert.equal(r.swapMode, true); assert.equal(r.chunks.length, 5); // cold synth (1 s) + 4 soak chunks
});
