// G0 lever: 2-worker pipeline without SharedArrayBuffer/COI. Worker A: duration+text encoder+vector estimator; worker B: vocoder.
// Chunk i+1's flow steps overlap chunk i's vocoder. Reports throughput RTF over a sequence of chunks, and per-worker RSS is the process RSS (Node).
// Usage: node blue-pipe-bench.mjs --pack DIR --voices DIR --voice daniel --steps 4 [--ve file] [--cfg 4] [--n 12] [--out x.json]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs'; import os from 'node:os'; import { pathToFileURL, fileURLToPath } from 'node:url';
const ORTD = new URL('../../site/voice/ort/', import.meta.url).pathname;
if (!isMainThread) {
  const { createBlue } = await import('../../site/js/blue-core.js');
  const ort = await import(pathToFileURL(ORTD + 'ort.wasm.bundle.min.mjs'));
  ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = fs.readFileSync(ORTD + 'ort-wasm-simd-threaded.wasm');
  const { pack, parts, ve } = workerData; const f = n => async () => new Uint8Array(fs.readFileSync(n));
  const files = { dp: f(pack + '/duration_predictor_style.onnx'), te: f(pack + '/text_encoder.onnx'), ve: f(ve || pack + '/vector_estimator.onnx'), voc: f(pack + '/vocoder.onnx') };
  const blue = await createBlue(ort, { files, vocab: JSON.parse(fs.readFileSync(pack + '/vocab.json', 'utf8')), opts: { parts } });
  parentPort.postMessage({ ready: true });
  parentPort.on('message', async m => {
    if (m.ipa) { const r = await blue.synth(m.ipa, m.o); parentPort.postMessage({ i: m.i, lat: r }, [r.latent.buffer]); }
    if (m.lat) { const r = await blue.vocode(m.lat); parentPort.postMessage({ i: m.i, sec: r.audio.length / 44100 }); }
  });
} else {
  const A = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? a.push([x.slice(2), arr[i + 1]]) : 0, a), []));
  const voice = JSON.parse(fs.readFileSync(`${A.voices}/${A.voice || 'daniel'}.json`, 'utf8')), steps = +(A.steps || 4), cfg = +(A.cfg || 4), N = +(A.n || 12);
  const me = fileURLToPath(import.meta.url);
  const wa = new Worker(me, { workerData: { pack: A.pack, parts: ['dp', 'te', 've'], ve: A.ve } }), wb = new Worker(me, { workerData: { pack: A.pack, parts: ['voc'] } });
  const ready = w => new Promise(r => w.once('message', r)); await Promise.all([ready(wa), ready(wb)]);
  const S = ["vehaʔˈaʁets hajtˈa tˈohu vavˈohu, veχˈoʃeχ ʕal pnˈej tehˈom.", "veʁˈuaχ ʔelohˈim meʁaχˈefet ʕal pnˈej hamˈajim.", "vajˈomeʁ ʔelohˈim jehˈi ʔˈoʁ, vajhˈi ʔˈoʁ."];
  let peak = 0; const iv = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 50);
  const t0 = performance.now(); let audio = 0, done = 0, first = null;
  await new Promise(res => {
    wb.on('message', m => { audio += m.sec; if (first == null) first = performance.now() - t0; if (++done === N) res(); });
    wa.on('message', m => wb.postMessage({ i: m.i, lat: m.lat }, [m.lat.latent.buffer]));
    for (let i = 0; i < N; i++) wa.postMessage({ i, ipa: S[i % 3], o: { voice, steps, cfg, latentOnly: true } });
  });
  const wall = (performance.now() - t0) / 1000; clearInterval(iv);
  const res = { arch: os.arch(), cpu: os.cpus()[0]?.model, cores: os.cpus().length, mode: 'pipeline2', steps, cfg, ve: A.ve ? 'custom' : 'pack', chunks: N, audioSec: +audio.toFixed(1), wallSec: +wall.toFixed(1), rtf: +(wall / audio).toFixed(3), firstChunkMs: Math.round(first), peakRssMB: Math.round(peak / 1e6) };
  if (A.out) fs.writeFileSync(A.out, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
  await wa.terminate(); await wb.terminate();
}
