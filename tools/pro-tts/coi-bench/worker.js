// G0 COI bench worker: BlueV3 via site ORT bundle, threads only when isolated. Reports coi/SAB inside the worker.
import * as ort from './voice/ort/ort.wasm.bundle.min.mjs';
import { createBlue, SR } from './js/blue-core.js';
const SENT = [
  "vehaʔˈaʁets hajtˈa tˈohu vavˈohu, veχˈoʃeχ ʕal pnˈej tehˈom, veʁˈuaχ ʔelohˈim meʁaχˈefet ʕal pnˈej hamˈajim.",
  "bereʃˈit baʁˈa ʔelohˈim ʔˈet haʃamˈajim veʔˈet haʔˈaʁets.",
  "vajˈomeʁ ʔelohˈim jehˈi ʔˈoʁ, vajehˈi ʔˈoʁ. vajˈaʁ ʔelohˈim ʔˈet haʔˈoʁ ki tˈov, vajavdˈel ʔelohˈim bˈen haʔˈoʁ uvˈen haχˈoʃeχ.",
  "lo taʕasˈe leχˈa fˈesel veχˈol tmunˈa.",
];
const HE = ['בְּרֵאשִׁית בָּרָא אֱלֹהִים אֵת הַשָּׁמַיִם וְאֵת הָאָרֶץ.', 'וְהָאָרֶץ הָיְתָה תֹהוּ וָבֹהוּ, וְחֹשֶׁךְ עַל פְּנֵי תְהוֹם, וְרוּחַ אֱלֹהִים מְרַחֶפֶת עַל פְּנֵי הַמָּיִם.'];
async function piper(variant) { // existing voice, unchanged core (numThreads = 1): RTF with vs without COI (plan K12, r6 M6)
  const { createVoice } = await import('./js/piper-core.js');
  const f = n => fetch('./voice/' + n);
  const [wasm, model, config, stress] = await Promise.all([f('ort/ort-wasm-simd-threaded.wasm').then(r => r.arrayBuffer()), f(variant).then(r => r.arrayBuffer()), f(variant + '.json').then(r => r.json()), f('stress-he.json').then(r => r.json())]);
  const v = await createVoice(ort, { wasm, model: new Uint8Array(model), config, stress }); await v.synth(HE[0]);
  const runs = []; for (let i = 0; i < 3; i++) for (const t of HE) { const t0 = performance.now(); const r = await v.synth(t); runs.push(+((performance.now() - t0) / 1000 / (r.audio.length / v.sampleRate)).toFixed(3)); }
  return { engine: 'piper', variant, coi: self.crossOriginIsolated, runs, rtfMedian: runs.slice().sort((a, b) => a - b)[runs.length >> 1] };
}
onmessage = async ({ data: { threads, steps, voice: vn = 'daniel', soakSec = 0, engine, variant } }) => {
  try {
    if (engine === 'piper') { ort.env.wasm.wasmPaths = { wasm: new URL('./voice/ort/ort-wasm-simd-threaded.wasm', location.href).href }; postMessage({ ok: true, ...(await piper(variant)) }); return; }
    const iso = self.crossOriginIsolated && typeof SharedArrayBuffer === 'function';
    ort.env.wasm.numThreads = iso ? threads : 1;
    ort.env.wasm.wasmPaths = { wasm: new URL('./voice/ort/ort-wasm-simd-threaded.wasm', location.href).href };
    const P = './voice/pro/v3.0.1-q1/'; const ld = n => async () => new Uint8Array(await (await fetch(P + n)).arrayBuffer());
    const vocab = await (await fetch(P + 'vocab.json')).json(), voice = await (await fetch(P + 'voices/' + vn + '.json')).json();
    const t0 = performance.now();
    const blue = await createBlue(ort, { files: { dp: ld('duration_predictor_style.onnx'), te: ld('text_encoder.onnx'), ve: ld('vector_estimator.onnx'), voc: ld('vocoder.onnx') }, vocab });
    const loadMs = performance.now() - t0;
    const t1 = performance.now(); const r0 = await blue.synth(SENT[1], { voice, steps }); const coldRtf = (performance.now() - t1) / 1000 / (r0.audio.length / SR);
    const rtfOf = async (s, k) => { const a = []; for (let i = 0; i < k; i++) { const t = performance.now(); const r = await blue.synth(s, { voice, steps, seed: i + 3 }); a.push(+((performance.now() - t) / 1000 / (r.audio.length / SR)).toFixed(3)); } return a; };
    const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
    const shortRuns = await rtfOf(SENT[3], 3), longRuns = await rtfOf(SENT[0] + ' ' + SENT[2], 3), short = med(shortRuns), long = med(longRuns);
    const chunks = [];
    if (soakSec > 0) { let audio = 0, i = 0; const ts = performance.now();
      while (audio < soakSec) { const s = SENT[i % SENT.length]; const t = performance.now(); const r = await blue.synth(s, { voice, steps, seed: i }); const sec = r.audio.length / SR, ms = performance.now() - t; audio += sec; chunks.push([+sec.toFixed(2), Math.round(ms)]); i++;
        if (i % 20 === 0) postMessage({ progress: { audio: Math.round(audio), wallSec: Math.round((performance.now() - ts) / 1000) } }); } }
    let drift = null; if (chunks.length > 40) { const rtf = a => a.reduce((x, c) => x + c[1], 0) / 1000 / a.reduce((x, c) => x + c[0], 0); const n = Math.max(10, Math.floor(chunks.length / 15)); drift = +(rtf(chunks.slice(-n)) / rtf(chunks.slice(0, n))).toFixed(3); }
    postMessage({ ok: true, threads: ort.env.wasm.numThreads, steps, voice: vn, coi: self.crossOriginIsolated, sab: typeof SharedArrayBuffer, loadMs: Math.round(loadMs), coldRtf: +coldRtf.toFixed(3), rtfShort: short, rtfLong: long, shortRuns, longRuns, soakChunks: chunks.length, drift, chunks });
  } catch (e) { postMessage({ ok: false, err: String(e && e.stack || e) }); }
};
