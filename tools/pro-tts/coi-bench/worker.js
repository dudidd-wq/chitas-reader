// G0 COI bench worker: BlueV3 via site ORT bundle, threads only when isolated. Reports coi/SAB inside the worker.
import * as ort from './voice/ort/ort.wasm.bundle.min.mjs';
import { createBlue, SR } from './js/blue-core.js';
const SENT = [
  "vehaʔˈaʁets hajtˈa tˈohu vavˈohu, veχˈoʃeχ ʕal pnˈej tehˈom, veʁˈuaχ ʔelohˈim meʁaχˈefet ʕal pnˈej hamˈajim.",
  "bereʃˈit baʁˈa ʔelohˈim ʔˈet haʃamˈajim veʔˈet haʔˈaʁets.",
  "vajˈomeʁ ʔelohˈim jehˈi ʔˈoʁ, vajehˈi ʔˈoʁ. vajˈaʁ ʔelohˈim ʔˈet haʔˈoʁ ki tˈov, vajavdˈel ʔelohˈim bˈen haʔˈoʁ uvˈen haχˈoʃeχ.",
  "lo taʕasˈe leχˈa fˈesel veχˈol tmunˈa.",
];
const HE = ['בְּרֵאשִׁית בָּרָא אֱלֹהִים אֵת הַשָּׁמַיִם וְאֵת הָאָרֶץ.', 'וְהָאָרֶץ הָיְתָה תֹהוּ וָבֹהוּ, וְחֹשֶׁךְ עַל פְּנֵי תְהוֹם, וְרוּחַ אֱלֹהִים מְרַחֶפֶת עַל פְּנֵי הַמָּיִם.',
  'וַיֹּאמֶר אֱלֹהִים יְהִי אוֹר, וַיְהִי אוֹר.', 'לֹא תַעֲשֶׂה לְךָ פֶסֶל וְכָל תְּמוּנָה.', 'שְׁמַע יִשְׂרָאֵל, ה׳ אֱלֹהֵינוּ, ה׳ אֶחָד.'];
async function phonikud(durSec, src = 'buffer', model = 'int8', lean = false, n = 82, pthreads = 1) { // memory/latency stand-in for the analyzer worker: real Phonikud int8 model, synthetic in-vocab ids (~80 tokens)
  ort.env.wasm.numThreads = self.crossOriginIsolated ? pthreads : 1; // serial swap: BlueV3 is terminated, so Phonikud may use up to 4 threads (plan §4.1.8)
  const url = new URL(model === 'q4' ? './phonikud/phonikud-q4.onnx' : model === 'ort' ? './phonikud/phonikud-1.0.int8.ort' : './phonikud/phonikud-1.0.int8.onnx', location.href).href;
  // lean: memory levers from the r10 review - no CPU arena, no memory pattern, basic graph optimisation (ORT format: initializers straight from the model bytes)
  const so = { executionProviders: ['wasm'], ...(lean ? { enableCpuMemArena: false, enableMemPattern: false, graphOptimizationLevel: 'basic' } : {}), ...(model === 'ort' ? { extra: { session: { use_ort_model_bytes_directly: '1', use_ort_model_bytes_for_initializers: '1' } } } : {}) };
  const t0 = performance.now();
  // src 'url': ORT fetches the model into its own buffer (no extra JS copy alive during create); 'buffer': app-side fetch
  const s = src === 'url' ? await ort.InferenceSession.create(url, so)
    : await ort.InferenceSession.create(new Uint8Array(await (await fetch(url)).arrayBuffer()), so);
  const loadMs = Math.round(performance.now() - t0);
  const C = 82; const mkIds = m => Array.from({ length: m }, (_, i) => BigInt(i === 0 ? 1 : i === m - 1 ? 2 : 100 + (i * 37) % 800));
  const once = async m => { const ids = mkIds(m);
    const feeds = { input_ids: new ort.Tensor('int64', BigInt64Array.from(ids), [1, m]), attention_mask: new ort.Tensor('int64', BigInt64Array.from(ids.map(() => 1n)), [1, m]), token_type_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(() => 0n)), [1, m]) };
    const t = performance.now(); let out;
    try { out = await s.run(feeds); return Math.round(performance.now() - t); }
    finally { for (const v of Object.values(feeds)) v.dispose?.(); if (out) for (const v of Object.values(out)) v.dispose?.(); } };
  const runs = [];
  if (durSec === 0) { // one pass over a block of n tokens, in production-sized chunks of <= 82 (no repeats): the swap cost
    const t = performance.now(); for (let k = 0; k < n; k += C) runs.push(await once(Math.min(C, n - k))); var blockMs = Math.round(performance.now() - t);
  } else { const end = performance.now() + durSec * 1000; while (performance.now() < end || runs.length < 3) runs.push(await once(Math.min(n, C))); }
  await s.release(); return { engine: 'phonikud', src, model, lean, tokens: n, threads: ort.env.wasm.numThreads, blockMs: typeof blockMs === 'number' ? blockMs : null, loadMs, nRuns: runs.length, msMedian: runs.slice().sort((a, b) => a - b)[runs.length >> 1] };
}
async function piper(variant, reps = 3) { // existing voice, unchanged core (numThreads = 1): RTF with vs without COI (plan K12, r6 M6)
  const { createVoice } = await import('./js/piper-core.js');
  const f = n => fetch('./voice/' + n);
  const [wasm, model, config, stress] = await Promise.all([f('ort/ort-wasm-simd-threaded.wasm').then(r => r.arrayBuffer()), f(variant).then(r => r.arrayBuffer()), f(variant + '.json').then(r => r.json()), f('stress-he.json').then(r => r.json())]);
  const v = await createVoice(ort, { wasm, model: new Uint8Array(model), config, stress }); await v.synth(HE[0]);
  const runs = []; for (let i = 0; i < reps; i++) for (const t of HE) { const t0 = performance.now(); const r = await v.synth(t); runs.push(+((performance.now() - t0) / 1000 / (r.audio.length / v.sampleRate)).toFixed(3)); }
  return { engine: 'piper', variant, coi: self.crossOriginIsolated, runs, rtfMedian: runs.slice().sort((a, b) => a - b)[runs.length >> 1] };
}
onmessage = async ({ data: { threads, steps, voice: vn = 'daniel', soakSec = 0, engine, variant, reps, durSec = 60, src, model, lean, tokens, pthreads, swapMode = false } }) => {
  try {
    if (engine === 'piper') { ort.env.wasm.wasmPaths = { wasm: new URL('./voice/ort/ort-wasm-simd-threaded.wasm', location.href).href }; postMessage({ ok: true, ...(await piper(variant, reps)) }); return; }
    if (engine === 'phonikud') { ort.env.wasm.wasmPaths = { wasm: new URL('./voice/ort/ort-wasm-simd-threaded.wasm', location.href).href }; postMessage({ ok: true, ...(await phonikud(durSec, src, model, lean, tokens || 82, pthreads || 1)) }); return; }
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
    // swapMode (plan §4.1.8 sustained swap): no RTF benchmark synths - only load, the cold synth (real per-cycle cost, its audio counted) and the soak
    const shortRuns = swapMode ? [] : await rtfOf(SENT[3], 3), longRuns = swapMode ? [] : await rtfOf(SENT[0] + ' ' + SENT[2], 3), short = swapMode ? null : med(shortRuns), long = swapMode ? null : med(longRuns);
    const chunks = swapMode ? [[+(r0.audio.length / SR).toFixed(2), Math.round(coldRtf * r0.audio.length / SR * 1000)]] : [];
    if (soakSec > 0) { let audio = chunks.reduce((x, c) => x + c[0], 0), i = 0; const ts = performance.now();
      while (audio < soakSec) { const s = SENT[i % SENT.length]; const t = performance.now(); const r = await blue.synth(s, { voice, steps, seed: i }); const sec = r.audio.length / SR, ms = performance.now() - t; audio += sec; chunks.push([+sec.toFixed(2), Math.round(ms)]); i++;
        if (i % 20 === 0) postMessage({ progress: { audio: Math.round(audio), wallSec: Math.round((performance.now() - ts) / 1000) } }); } }
    let drift = null; if (chunks.length > 40) { const rtf = a => a.reduce((x, c) => x + c[1], 0) / 1000 / a.reduce((x, c) => x + c[0], 0); const n = Math.max(10, Math.floor(chunks.length / 15)); drift = +(rtf(chunks.slice(-n)) / rtf(chunks.slice(0, n))).toFixed(3); }
    postMessage({ ok: true, threads: ort.env.wasm.numThreads, steps, voice: vn, coi: self.crossOriginIsolated, sab: typeof SharedArrayBuffer, loadMs: Math.round(loadMs), coldRtf: +coldRtf.toFixed(3), rtfShort: short, rtfLong: long, shortRuns, longRuns, soakChunks: chunks.length, drift, swapMode, chunks });
  } catch (e) { postMessage({ ok: false, err: String(e && e.stack || e) }); }
};
