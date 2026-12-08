// Pro voice (BlueV3 v3.0.1, weights MIT; vocoder OpenRAIL-M; voices LibriTTS-R CC BY 4.0) for chitas-reader:
// IPA -> 44.1 kHz audio. Port of the blue_onnx release path (MIT, Maxim Melichov): tagged text ids,
// duration_predictor_style, text_encoder, Euler flow steps (CFG baked into the graph), vocoder.
// Pure module: no DOM, works in a Worker and in Node (tests/bench). Every ORT tensor is disposed.
export const SR = 44100, FRAME = 512 * 6, LDIM = 144;
const REPL = { '“': '"', '”': '"', '‘': "'", '’': "'", '´': "'", '`': "'", '–': '-', '‑': '-', '—': '-', '_': ' ', '[': ' ', ']': ' ', '|': ' ', '^': ' ', '$': ' ' };
/** same normalisation as blue_onnx ipa_text.normalize_ipa */
export function normalizeIPA(t) {
  t = String(t).trim().normalize('NFD');
  for (const [k, v] of Object.entries(REPL)) t = t.split(k).join(v);
  for (const p of [',', '.', '!', '?', ';', ':', "'"]) t = t.split(' ' + p).join(p);
  t = t.replace(/r/g, 'ʁ').replace(/g/g, 'ɡ').replace(/\s+/g, ' ').trim();
  if (!/[.!?;:,'"')\]}…]$/.test(t)) t += '.';
  return t;
}
/** characters we map onto symbols the model knows (verified by tests); anything else is reported, never id 0 */
const FOLD = { 'ʃ': 'ʃ', 'ˌ': '', '\u0300': '', '\u0301': '', 'ː': '', 'x': 'χ', 'ħ': 'χ', 'ʕ': 'ʔ', 'ɑ': 'a', 'ɛ': 'e', 'ɔ': 'o', 'ɪ': 'i', 'ʊ': 'u', 'ə': 'e', 'w': 'v' };
/** -> { ids, unknown: [chars that had to be folded or dropped] } ; lang tag wraps the text like encode_tagged */
export function encodeIPA(ipa, c2i, lang = 'he') {
  const t = normalizeIPA(ipa), open = `<${lang}>`, close = `</${lang}>`, ids = [], unknown = [];
  for (const c of open) ids.push(c2i[c]);
  for (const ch of t) {
    if (c2i[ch] != null) { ids.push(c2i[ch]); continue; }
    const f = FOLD[ch];
    if (f != null) { unknown.push(ch); for (const c of f) if (c2i[c] != null) ids.push(c2i[c]); continue; }
    unknown.push(ch); // dropped: the analyzer guarantees this never happens for words (it announces instead)
  }
  for (const c of close) ids.push(c2i[c]);
  if (ids.some(i => i == null)) throw new Error('blue-vocab-tag');
  return { ids, unknown };
}
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
export function randn(n, seed) { const r = rng(seed), a = new Float32Array(n); for (let i = 0; i < n; i += 2) { const u = Math.max(r(), 1e-12), v = r(), m = Math.sqrt(-2 * Math.log(u)); a[i] = m * Math.cos(2 * Math.PI * v); if (i + 1 < n) a[i + 1] = m * Math.sin(2 * Math.PI * v); } return a; }
/** FNV-1a of the IPA: a stable per-text seed, so the same chunk always renders the same audio */
export function seedOf(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
/** trim to the predicted length, cut trailing low-energy tail, 8 ms fades, fixed per-voice gain + soft limiter */
export function finish(wav, dur, gain = 1) {
  let n = Math.min(wav.length, Math.round(dur * SR));
  const win = 441; let end = n;
  for (let i = n - win; i > n * 0.6; i -= win) { let e = 0; for (let j = i; j < i + win; j++) e += wav[j] * wav[j]; if (Math.sqrt(e / win) > 0.004) { end = Math.min(n, i + 2 * win); break; } }
  n = end;
  const out = new Float32Array(n), fade = Math.round(SR * 0.008);
  for (let i = 0; i < n; i++) {
    let v = wav[i] * gain;
    v = Math.abs(v) > 0.8 ? Math.sign(v) * (0.8 + 0.2 * Math.tanh((Math.abs(v) - 0.8) / 0.2)) : v; // soft limit, ceiling ~ -1 dBFS
    const f = i < fade ? i / fade : (i > n - fade ? (n - i) / fade : 1);
    out[i] = v * f;
  }
  return out;
}
export async function createBlue(ort, { files, vocab, opts = {} }) {
  const so = { executionProviders: opts.ep || ['wasm'], graphOptimizationLevel: 'all' };
  const sessions = {};
  for (const k of ['dp', 'te', 've', 'voc']) { sessions[k] = await ort.InferenceSession.create(files[k], so); files[k] = null; } // serial: lower peak memory
  const { dp, te, ve, voc } = sessions, c2i = vocab.char_to_id;
  const T = (type, data, dims) => new ort.Tensor(type, data, dims);
  const styles = new Map();
  function styleTensors(voice) {
    if (!styles.has(voice)) styles.set(voice, {
      sdp: T('float32', Float32Array.from(voice.style_dp.data.flat(3)), voice.style_dp.dims),
      sttl: T('float32', Float32Array.from(voice.style_ttl.data.flat(3)), voice.style_ttl.dims),
    });
    return styles.get(voice);
  }
  const live = new Set(); // tensors created by us in this call: disposed in finally
  const mk = (...a) => { const t = T(...a); live.add(t); return t; };
  const own = o => { for (const v of Object.values(o)) live.add(v); return o; };
  async function synth(ipa, { voice, steps = 8, cfg = 4, speed = 1, seed, lang = 'he', gain = 1 } = {}) {
    const { ids, unknown } = encodeIPA(ipa, c2i, lang), n = ids.length;
    const { sdp, sttl } = styleTensors(voice);
    try {
      const tid = mk('int64', BigInt64Array.from(ids.map(BigInt)), [1, n]), tmask = mk('float32', new Float32Array(n).fill(1), [1, 1, n]);
      let dur = own(await dp.run({ text_ids: tid, style_dp: sdp, text_mask: tmask })).duration.data[0];
      dur /= Math.max(speed * (voice.speed_scale?.[lang] ?? 1), 1e-6);
      const emb = own(await te.run({ text_ids: tid, style_ttl: sttl, text_mask: tmask })).text_emb;
      const L = Math.max(1, Math.ceil(Math.floor(dur * SR) / FRAME));
      let x = mk('float32', randn(LDIM * L, seed ?? seedOf(ipa)), [1, LDIM, L]);
      const lmask = mk('float32', new Float32Array(L).fill(1), [1, 1, L]), tot = mk('float32', Float32Array.of(steps), [1]), cs = mk('float32', Float32Array.of(cfg), [1]);
      for (let s = 0; s < steps; s++) {
        const cur = mk('float32', Float32Array.of(s), [1]);
        const r = await ve.run({ noisy_latent: x, text_emb: emb, style_ttl: sttl, latent_mask: lmask, text_mask: tmask, current_step: cur, total_step: tot, cfg_scale: cs });
        const nx = r.denoised_latent; live.delete(x); x.dispose?.(); x = nx; live.add(x);
        live.delete(cur); cur.dispose?.();
      }
      const wv = own(await voc.run({ latent: x })).waveform;
      const audio = finish(wv.data, dur, gain);
      return { audio, sampleRate: SR, duration: dur, phonemes: n - 9, unknown };
    } finally { for (const t of live) { try { t.dispose?.(); } catch { /* already released */ } } live.clear(); }
  }
  async function release() { for (const t of styles.values()) { t.sdp.dispose?.(); t.sttl.dispose?.(); } styles.clear(); for (const s of Object.values(sessions)) await s.release?.(); }
  return { synth, release, sampleRate: SR };
}
