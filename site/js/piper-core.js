// Local Piper voice core (no DOM): text → IPA (g2p.js) → phoneme ids → ONNX Runtime Web (MIT) → Float32 PCM at the
// model's sample rate. Runs in the voice worker (piper-worker.js) and in Node for tests. Inference code is our own; no
// code from Piper (GPL) is used – only the model file and its published config (phoneme id map, scales).
import { textToIPA, ipaToIds, accentStressMap } from './g2p.js';
import { maleTimbre } from './voice-pitch.js';
import { guardSpeech, assertSafeIPA } from './pro-guard.js';
import { trimSilenceEdges, normalizeLoudness, TARGET_RMS_DB } from './audio-post.js';

/** 1.0.225 (A2): less random synthesis than the stock Piper config values (0.667 / 0.8), which both shipped voices
 *  list under inference. Those stock values are ignored; length_scale still comes from the voice config.
 *  Fluency fix: the exported VITS graph draws its noise with an unseeded RandomNormalLike, so it cannot be made
 *  deterministic from the feeds; noise_w (duration noise) is lowered 0.6 -> 0.5 so the speaking rate varies less
 *  between consecutive chunks. noise_scale (timbre/prosody detail) stays 0.5. */
export const DEFAULT_NOISE_SCALE = 0.5, DEFAULT_NOISE_W = 0.5;

/** ort: the onnxruntime-web module; wasm: ArrayBuffer of ort-wasm-simd-threaded.wasm; model: Uint8Array of the .onnx;
 *  config: the model's .onnx.json; stress: stress-he.json. */
export async function createVoice(ort, { wasm, model, config, stress }) {
  ort.env.wasm.numThreads = 1;          // GitHub Pages cannot send COOP/COEP headers → no shared memory / threads
  ort.env.wasm.proxy = false;
  if (wasm) ort.env.wasm.wasmBinary = wasm;
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  const inf = config.inference || {}, idMap = config.phoneme_id_map, pad = config.chitas_pad !== false, sampleRate = config.audio?.sample_rate || 22050;
  return {
    sampleRate,
    /** text: one prepared chunk (tts-prep output); opt.accents: the raw accented verse (or a Map from accentStressMap), or {primary: markedPreparedChunk};
     *  opt.rate: speed (1 = normal); opt.timbre: null (the model's own female voice) or {semitones, formant} for the
     *  male timbre (voice-pitch.js); opt.havara (1.0.91): 'israeli' (default) | 'chabad' – g2p.js HAVAROT. With formant < 1 the model speaks 1/formant faster, so the tempo stays the same.
     *  opt.raw: the model output unprocessed (the offline builder trims / levels whole units itself).
     *  Returns {audio: Float32Array, ipa, ids, leadQuietSec, tailQuietSec} (quiet kept at each edge after trimming). */
    async synth(text, opt = {}) {
      const input = opt.guardNames ? guardSpeech(text, opt.accents) : { text, accents: opt.accents };
      const acc = input.accents;
      const accents = acc instanceof Map || acc?.primary ? acc : acc ? accentStressMap(acc) : null;
      const trace = opt.guardNames ? [] : undefined;
      const ipa = opt.ipa || textToIPA(input.text, { data: stress, accents, trace, noShvaNa: opt.noShvaNa, havara: opt.havara });
      if (trace) assertSafeIPA(ipa, trace);
      const ids = ipaToIds(ipa, idMap, pad);
      if (ids.length <= 3) return { audio: new Float32Array(0), ipa, ids, leadQuietSec: 0, tailQuietSec: 0 };
      const tim = opt.timbre && (opt.timbre.semitones || (opt.timbre.formant && opt.timbre.formant !== 1)) ? opt.timbre : null;
      const rate = (opt.rate || 1) / (tim?.formant > 0 && tim.formant < 1 ? tim.formant : 1);
      const feeds = {
        input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
        input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
        scales: new ort.Tensor('float32', Float32Array.from([DEFAULT_NOISE_SCALE, (inf.length_scale ?? 1) / rate, DEFAULT_NOISE_W]), [3]),
      };
      if (session.inputNames.includes('sid')) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
      const out = await session.run(feeds);
      const audio = out[session.outputNames[0]].data;
      if (opt.raw) return { audio: Float32Array.from(audio), ipa, ids, leadQuietSec: 0, tailQuietSec: 0 };
      const f = finishAudioInfo(audio, sampleRate);
      return { audio: tim ? maleTimbre(f.audio, sampleRate, tim) : f.audio, ipa, ids, leadQuietSec: f.leadQuietSec, tailQuietSec: f.tailQuietSec };
    },
    release: () => session.release?.(),
  };
}
// drop near-silent edges so the chunks follow each other without long gaps (legacy helper, kept for callers)
export function trim(a) {
  let s = 0, e = a.length; const th = 0.004;
  while (s < e && Math.abs(a[s]) < th) s++;
  while (e > s && Math.abs(a[e - 1]) < th) e--;
  return a.slice(Math.max(0, s - 220), Math.min(a.length, e + 1100));
}
/** Fluency fix (replaces 1.0.225 peak normalisation): frame-based edge trim that keeps 15 ms before the onset and
 *  70 ms after the release (consonant / vowel tails intact), raised-cosine micro fades (edge samples exactly 0), then
 *  active-speech RMS normalisation to -18 dBFS (gain clamped ±6 dB, soft limiter, ceiling -1 dBFS). Near-silent input
 *  (no frame above the floor) is not boosted. Returns {audio, leadQuietSec, tailQuietSec, gainDb}. */
export function finishAudioInfo(a, sampleRate = 22050, { targetDb = TARGET_RMS_DB } = {}) {
  const t = trimSilenceEdges(a, sampleRate);
  if (!t.audio.length) return { audio: new Float32Array(0), leadQuietSec: 0, tailQuietSec: 0, gainDb: 0 };
  const l = normalizeLoudness(t.audio, sampleRate, { targetDb });
  return { audio: l.audio, leadQuietSec: t.leadQuietSec, tailQuietSec: t.tailQuietSec, gainDb: l.gainDb };
}
export function finishAudio(a, sampleRate = 22050, opts) { return finishAudioInfo(a, sampleRate, opts).audio; }
