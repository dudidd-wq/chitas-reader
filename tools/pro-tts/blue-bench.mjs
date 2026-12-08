// G0 bench for the pro voice (BlueV3) in onnxruntime-web WASM under Node: RTF per length, threads, steps, RSS, tensor hygiene,
// numerical fingerprint (for the on-device equivalence self-test). Used on x86 and on GitHub arm64 runners.
// Usage: node tools/pro-tts/blue-bench.mjs --pack <dir> --voices <dir> --voice daniel [--threads 1] [--steps 8] [--ort <dist dir>] [--out x.json] [--wav dir] [--long 900]
import fs from 'node:fs'; import os from 'node:os'; import { pathToFileURL } from 'node:url';
import { createBlue, SR } from '../../site/js/blue-core.js';
const A = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? a.push([x.slice(2), arr[i + 1]?.startsWith('--') || arr[i + 1] == null ? '1' : arr[i + 1]]) : 0, a), []));
const ORT = A.ort || new URL('../../site/voice/ort/', import.meta.url).pathname;
const ortMod = fs.existsSync(ORT + 'ort.wasm.min.mjs') ? ORT + 'ort.wasm.min.mjs' : ORT + 'ort.wasm.bundle.min.mjs';
const ort = await import(pathToFileURL(ortMod));
const threads = +(A.threads || 1), steps = +(A.steps || 8);
if (ort.env.wasm) { ort.env.wasm.numThreads = threads; if (fs.existsSync(ORT + 'ort-wasm-simd-threaded.mjs')) ort.env.wasm.wasmPaths = ORT; else ort.env.wasm.wasmBinary = fs.readFileSync(ORT + 'ort-wasm-simd-threaded.wasm'); }
const f = n => async () => new Uint8Array(fs.readFileSync(A.pack + '/' + n)); // loader: one buffer alive at a time
let peak = 0; const tick = () => { peak = Math.max(peak, process.memoryUsage().rss); }; const iv = setInterval(tick, 50);
const t0 = performance.now();
const blue = await createBlue(ort, { files: { dp: f('duration_predictor_style.onnx'), te: f('text_encoder.onnx'), ve: f('vector_estimator.onnx'), voc: f('vocoder.onnx') }, vocab: JSON.parse(fs.readFileSync(A.pack + '/vocab.json', 'utf8')) });
const loadMs = performance.now() - t0; tick();
const voice = JSON.parse(fs.readFileSync(`${A.voices}/${A.voice || 'daniel'}.json`, 'utf8'));
const SHORT = "bereʃˈit baʁˈa ʔelohˈim ʔˈet haʃamˈajim veʔˈet haʔˈaʁets.";
const LONG = "vehaʔˈaʁets hajtˈa tˈohu vavˈohu, veχˈoʃeχ ʕal pnˈej tehˈom, veʁˈuaχ ʔelohˈim meʁaχˈefet ʕal pnˈej hamˈajim. vajˈomeʁ ʔelohˈim jehˈi ʔˈoʁ, vajhˈi ʔˈoʁ.";
/** coarse log-mel-ish envelope: 20 bands x frames of 46 ms (fingerprint for cross-backend equivalence) */
function env(a) { const hop = 2048, out = []; for (let i = 0; i + hop <= a.length; i += hop) { let e = 0; for (let j = i; j < i + hop; j++) e += a[j] * a[j]; out.push(Math.log10(e / hop + 1e-9)); } return out; }
const res = { node: process.version, arch: os.arch(), cpu: os.cpus()[0]?.model, cores: os.cpus().length, threads, steps, voice: A.voice || 'daniel', loadMs: Math.round(loadMs), runs: [] };
for (const [name, ipa] of [['short', SHORT], ['long', LONG], ['short', SHORT], ['long', LONG]]) {
  const t = performance.now(); const r = await blue.synth(ipa, { voice, steps }); const ms = performance.now() - t; tick();
  res.runs.push({ name, ms: Math.round(ms), sec: +(r.audio.length / SR).toFixed(2), rtf: +(ms / 1000 / (r.audio.length / SR)).toFixed(3), unknown: r.unknown });
  if (A.wav) { fs.mkdirSync(A.wav, { recursive: true }); fs.writeFileSync(`${A.wav}/${name}_${res.voice}_s${steps}_t${threads}.f32`, Buffer.from(r.audio.buffer)); }
  if (name === 'short' && !res.fingerprint) res.fingerprint = env(r.audio).map(v => +v.toFixed(3));
}
res.rtf = { short: Math.max(...res.runs.filter(r => r.name === 'short').slice(-1).map(r => r.rtf)), long: Math.max(...res.runs.filter(r => r.name === 'long').slice(-1).map(r => r.rtf)) };
if (A.long) { // soak: repeated synthesis for N seconds of audio; RSS drift and RTF drift (first vs last minute)
  const target = +A.long; let audio = 0, first = null, last = null, rss0 = process.memoryUsage().rss; const per = [];
  while (audio < target) { const t = performance.now(); const r = await blue.synth(LONG, { voice, steps, seed: per.length + 7 }); const sec = r.audio.length / SR; audio += sec; per.push((performance.now() - t) / 1000 / sec); tick(); }
  const k = Math.max(1, Math.round(per.length / 10)); first = per.slice(0, k).reduce((a, b) => a + b) / k; last = per.slice(-k).reduce((a, b) => a + b) / k;
  res.soak = { audioSec: Math.round(audio), chunks: per.length, rtfFirst: +first.toFixed(3), rtfLast: +last.toFixed(3), drift: +(last / first).toFixed(3), rssStartMB: Math.round(rss0 / 1e6), rssEndMB: Math.round(process.memoryUsage().rss / 1e6) };
}
clearInterval(iv); res.peakRssMB = Math.round(peak / 1e6);
await blue.release();
const s = JSON.stringify(res, null, 1); if (A.out) fs.writeFileSync(A.out, s); console.log(JSON.stringify({ ...res, fingerprint: undefined }));
