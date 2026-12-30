// 1.0.272 Track C: continuous gapless audio flow (edge analysis, pause hierarchy, soft seams, loudness continuity,
// scheduler precision, safe suspect split, runtime check hardening). Runs in the partial bundle: missing modules are
// stubbed in memory (only when they are missing; the full repo loads the real ones).
import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const STUBS = {
  'shin-vav-lex.js': 'export const SHIN_VAV_LEX = {};',
  'unvocal-lex.js': 'export const applyUnvocalLex = w => w;',
  'tts-prep.js': "export const HASHEM = 'הַשֵּׁם'; export const hasWrittenName = () => false; export const rewriteWrittenNames = t => t; export function* pauseChunks(t){ yield { c: String(t), gap: 0.38 }; }",
  'divine-tts.js': 'export const prepareSpeechForTTS = h => String(h);',
  'tts-live-hl.js': 'export function* followPauseChunks(xs){ yield* xs; }',
  'voice-pitch.js': 'export const webPitch = () => 1; export const clampPitch = p => p;',
  'piper.js': "import { Speaker } from './tts.js'; export class PiperSpeaker extends Speaker {} export const floatToWavBlob = () => null; export const synthWithPiper = async () => { throw Object.assign(new Error('stub'), { code: 'no-piper' }); }; export const timbreFor = () => null; export const voiceStatus = async () => ({});",
  'pro-files.js': "export const PRO_PACK = {}; export const VOCLEX = { size: 0, url: 'x' }; export const PHONIKUD_VOCAB = { size: 0, url: 'x' }; export const PHONIKUD_MODEL = { size: 0, url: 'x' };",
  'voice-files.js': "export const VOICE_FILES = { ort: { size: 0, url: 'x' }, wasm: { size: 0, url: 'x' }, stress: { size: 0, url: 'voice/stress-he.json' } };",
  'pro-sha256.js': 'export class Sha256 {}',
  'blue-core.js': 'export const SR = 44100; export const seedOf = () => 1; export const createBlue = async () => ({});',
};
registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); }
    catch (e) {
      const name = spec.split('/').pop();
      if (e.code === 'ERR_MODULE_NOT_FOUND' && Object.hasOwn(STUBS, name) && ctx.parentURL?.includes('/site/js/'))
        return { url: new URL('./' + name, ctx.parentURL).href + '?stub', shortCircuit: true };
      throw e;
    }
  },
  load(url, ctx, next) {
    if (url.endsWith('?stub')) return { format: 'module', source: STUBS[new URL(url).pathname.split('/').pop()], shortCircuit: true };
    return next(url, ctx);
  },
});
globalThis.document ??= { baseURI: 'http://localhost/' };
const PV = await import(new URL('../site/js/pro-voice.js', import.meta.url));
const PC = await import(new URL('../site/js/pro-checks.js', import.meta.url));
const AN = await import(new URL('../site/js/analyzer.js', import.meta.url));

// ---------------- fixtures ----------------
const RATES = [22050, 24000, 44100, 48000];
const tone = (sec, sr, amp = 0.3, freq = 180) => Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => amp * Math.sin(2 * Math.PI * freq * i / sr));
const silence = (sec, sr) => new Float32Array(Math.round(sec * sr));
function cat(...parts) { const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; }
function rng(seed = 1) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const noise = (sec, sr, ampAt, seed = 7) => { const r = rng(seed), n = Math.round(sec * sr); return Float32Array.from({ length: n }, (_, i) => ampAt(i / sr) * (2 * r() - 1)); };
const energy = (x, a = 0, b = x.length) => { let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return e; };
const peak = x => { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); return p; };
const maxDelta = (x, a = 1, b = x.length) => { let d = 0; for (let i = Math.max(1, a); i < b; i++) d = Math.max(d, Math.abs(x[i] - x[i - 1])); return d; };
/** offset of `out` inside `inp` (out = inp.slice(s, ...) with faded edges): matched on unfaded middle samples */
function offsetOf(out, inp) {
  // every sample of the unfaded middle 90 % (includes the random noise, so a periodic tone cannot match a wrong offset)
  const c0 = Math.floor(out.length * 0.05), c1 = Math.ceil(out.length * 0.95);
  for (let s = 0; s + out.length <= inp.length; s++) { let c = c0; while (c < c1 && out[c] === inp[s + c]) c++; if (c >= c1) return s; }
  return -1;
}
/** energy of input region [a,b) still present in the output */
function kept(out, inp, a, b) { const s = offsetOf(out, inp); assert.ok(s >= 0, 'offset found'); let e = 0; for (let i = Math.max(a, s); i < Math.min(b, s + out.length); i++) e += out[i - s] ** 2; return e; }
function speaker(rate = 1) { const sp = new PV.ProSpeaker({}); sp.opts = { rate }; return sp; }
const measured = {}; // numbers for REPORT_TRACK_C.md (printed at the end)

// pre-change levelLoudness outputs, captured from the 1.0.264 code before the first Track C edit
const LEVEL_REF_QUIET = [0, 0.045095235109329224, 0.06898147612810135, 0.06042465567588806, 0.02344917133450508, 0.8919864892959595, -0.06101030483841896, -0.06877168267965317, -0.044188663363456726, 0.0011769731063395739, 0.04598906263709068, 0.06917177885770798, 0.059821922332048416, 0.02233688347041607, -0.0256535392254591];
const LEVEL_REF_LOUD = [0, 0.3665969967842102, 0.4557606875896454, 0.20001377165317535, -0.2070995569229126, -0.45748406648635864, -0.36165377497673035, 0.007868905551731586, 0.37143656611442566, 0.45390844345092773, 0.19287145137786865, -0.2141267955303192, -0.4590781331062317, -0.3566083312034607, 0.01573558710515499];
const levelQuietIn = Float32Array.from({ length: 60 }, (_, i) => 0.05 * Math.sin(i * 0.7) + (i % 17 === 5 ? 0.66 : 0));
const levelLoudIn = Float32Array.from({ length: 60 }, (_, i) => 0.6 * Math.sin(i * 0.9));

// ---------------- exports-preserved ----------------
test('exports-preserved: every pro-voice / pro-checks export still exists; RTF_MAX is 1.8', () => {
  const pv = ['PRO_CACHE', 'SERIAL_SWAP', 'PREPASS_MAX_CHARS', 'PRO_VOICES', 'APPROVED_STEPS', 'RTF_MAX', 'packBytes', 'proSupported', 'proBitness', 'proStatus', 'mimeOf', 'STAGING', 'installPro', 'installPhonikud', 'removePhonikud', 'removePro', 'loadVoclex', 'blueTimeouts', 'schedTimeouts', 'workerCrashes', 'getBlue', 'terminateBlue', 'blueAlive', 'proIPA', 'runPhonikud', 'SELFTEST_KEY', 'selfTestResult', 'PACK_VERSION', 'runSelfTest', 'threadsNow', 'selfTestValid', 'proReady', 'swapPlan', 'cycleD', 'repointPiece', 'trimSilence', 'compressInternalSilence', 'levelLoudness', 'streamPlaybackSupported', 'ProSpeaker', 'floatToWavBlob'];
  const missing = pv.filter(k => !(k in PV) || PV[k] === undefined && k !== 'floatToWavBlob');
  assert.deepEqual(missing, [], 'pro-voice exports');
  for (const k of pv) assert.notEqual(typeof PV[k], 'undefined', k);
  const pc = ['runtimeCheck', 'SENTINEL_KEY', 'CRASH_KEY', 'isCrash', 'crashState', 'sentinelOpen', 'sentinelWrite', 'sentinelClear', 'resetCrashes', 'isIOS', 'isLowMem', 'isMobile', 'Governor'];
  for (const k of pc) assert.notEqual(typeof PC[k], 'undefined', k);
  assert.equal(PV.RTF_MAX, 1.8);
  assert.equal(PV.SERIAL_SWAP, false);
  assert.equal(PV.PREPASS_MAX_CHARS, 3000);
  assert.deepEqual(PV.schedTimeouts, { clockStallMs: 2500, endGraceMs: 3000 });
  assert.deepEqual(PV.blueTimeouts, { initMs: 45000, stallMs: 30000 });
  const src = fs.readFileSync(new URL('../site/js/pro-voice.js', import.meta.url), 'utf8');
  assert.ok(src.includes('export const RTF_MAX = 1.8;'), 'RTF_MAX byte for byte');
  for (const k of ['analyzeEdges', 'trimEdges', 'levelWithGain', 'planJoin', 'pauseMs', 'PAUSE_MS_FALLBACK', 'nextStartAt', 'safeSplitIndex']) assert.equal(typeof PV[k] === 'object' ? 'function' : typeof PV[k], 'function', 'new export ' + k);
  assert.equal(typeof new PV.ProSpeaker({}).padFor, 'function', 'ProSpeaker constructs with the stub base class');
});

// ---------------- legacy-compat (mirrors pro-gapless-261 / pro-fluency-264 / pro-voice / pro-stability-262) ----------------
test('legacy-compat: trimSilence default removes 0.38–0.43 s, keeps the peak, internal pause, same object for silence', () => {
  const SR = 22050, a = cat(silence(0.15, SR), tone(1.0, SR), silence(0.3, SR)), b = PV.trimSilence(a, SR);
  const removed = (a.length - b.length) / SR; measured.legacyRemoved = removed;
  assert.ok(removed > 0.38 && removed < 0.43, 'removed ' + removed);
  assert.ok(Math.abs(peak(a) - peak(b)) < 1e-6);
  assert.ok(b.length > SR * 1.0);
  const inner = cat(tone(0.4, SR), silence(0.25, SR), tone(0.4, SR));
  assert.equal(PV.trimSilence(inner, SR).length, inner.length, 'no edge silence: unchanged');
  const withInner = cat(silence(0.1, SR), inner, silence(0.1, SR)), t = PV.trimSilence(withInner, SR);
  assert.ok(t.length < withInner.length && t.length >= inner.length, 'edges trimmed, inner pause kept');
  const quiet = new Float32Array(1000);
  assert.equal(PV.trimSilence(quiet, SR), quiet, 'all-zero: the same object');
  assert.equal(PV.trimSilence(new Float32Array(0), SR).length, 0);
  const c = cat(silence(0.2, SR), tone(0.5, SR, 0.3, 997), silence(0.2, SR)), cc = PV.trimSilence(c, SR);
  assert.ok(Math.abs(cc[0]) < 1e-6 && Math.abs(cc[cc.length - 1]) < 1e-6, 'cut edges start/end at zero');
});

test('legacy-compat: an explicit rel selects the 1.0.261 algorithm bit for bit', () => {
  const SR = 22050, a = cat(silence(0.15, SR), tone(1.0, SR), silence(0.3, SR)), b = PV.trimSilence(a, SR, { rel: 0.02 });
  assert.ok(b !== a && b.length < a.length);
  const win = Math.round(SR * 0.005), start = Math.floor(Math.round(0.15 * SR) / win) * win - Math.round(0.008 * SR);
  assert.equal(b[100], a[start + 100], 'legacy offset (5 ms frames, 8 ms lead)');
  assert.equal(b[1], a[start + 1] * (1 / Math.round(SR * 0.004)), 'legacy 4 ms linear fade');
});

test('legacy-compat: padFor 60 ms / 0 without endPunct, q.gap path exact; levelLoudness unchanged without options', () => {
  const SR = 44100, sp = speaker(1), prev = globalThis.__ttsPauseScale;
  try {
    delete globalThis.__ttsPauseScale;
    assert.equal(sp.padFor({ gap: 0, final: false }, { sampleRate: SR }), Math.round(0.06 * SR));
    assert.equal(sp.padFor({ gap: 0, final: true }, { sampleRate: SR }), 0);
    // fluency fix: q.gap is the TOTAL pause – the measured kept tail (75 ms) and the assumed lead (12 ms) are part of it
    for (const sr of RATES) assert.equal(sp.padFor({ gap: 0.38, final: true, endPunct: 'period', brk: 4 }, { sampleRate: sr, tailQuietSec: 0.075 }), Math.round((0.38 - 0.075 - 0.012) * sr), 'gap path: kept margins subtracted');
    const sp2 = speaker(1.5); assert.equal(sp2.padFor({ gap: 0.38 }, { sampleRate: SR }), Math.round(0.38 * SR / 1.5));
  } finally { if (prev !== undefined) globalThis.__ttsPauseScale = prev; }
  assert.deepEqual(Array.from(PV.levelLoudness(levelQuietIn, 1000)).slice(0, 15), LEVEL_REF_QUIET);
  assert.deepEqual(Array.from(PV.levelLoudness(levelLoudIn, 1000)).slice(0, 15), LEVEL_REF_LOUD);
  const q = Float32Array.from({ length: 2000 }, (_, i) => 0.26 * Math.sin(i / 5) * Math.SQRT2);
  assert.equal(PV.levelLoudness(q, 1000), q, '|g-1| < 0.04: the same object');
  const quiet = tone(1, 44100, 0.14, 140), loud = tone(1, 44100, 0.55, 140);
  const qn = PV.levelLoudness(quiet, 44100), ln = PV.levelLoudness(loud, 44100);
  assert.ok(peak(ln) <= 1 && peak(qn) <= 1);
});

test('legacy-compat: runtimeCheck sine fixtures keep their reasons (sr 1000; speed 0.7–2)', () => {
  const sr = 1000, ipa = 'ʃalom alejxem'.repeat(2), t = n => Float32Array.from({ length: n }, (_, i) => Math.sin(i / 3) * 0.3);
  assert.equal(PC.runtimeCheck(t(1800), sr, ipa).ok, true);
  assert.equal(PC.runtimeCheck(t(300), sr, ipa).reason, 'too-short');
  assert.equal(PC.runtimeCheck(t(9000), sr, ipa).reason, 'too-long');
  const a = t(4000); a.fill(0, 1000, 2600); assert.equal(PC.runtimeCheck(a, sr, ipa).reason, 'internal-silence');
  const SR = 44100, ip2 = 'ʃalom olam bokeʁ tov meod todah ʁabah', tn = s => tone(s, SR, 0.25, 140);
  assert.equal(PC.runtimeCheck(tn(0.65), SR, ip2, 2.0).ok, true);
  assert.equal(PC.runtimeCheck(tn(0.65), SR, ip2, 1.0).reason, 'too-short');
  assert.equal(PC.runtimeCheck(tn(9.5), SR, ip2, 0.7).ok, true);
  assert.equal(PC.runtimeCheck(tn(0.15), SR, ip2, 2.0).reason, 'too-short');
  assert.equal(PC.runtimeCheck(new Float32Array(0), SR, ip2).reason, 'too-short', 'empty audio: legacy result');
  assert.equal(PC.runtimeCheck(new Float32Array(10), SR, '').ok, true, 'no IPA: ok');
});

// fake Web Audio (as in pro-gapless-261)
function fakeAC(log) {
  return class AC {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = { name: 'dest' }; }
    resume() { return Promise.resolve(); }
    createBuffer(ch, length, sr) { const d = new Float32Array(length); return { length, duration: length / sr, sampleRate: sr, copyToChannel: a => d.set(a), getChannelData: () => d }; }
    createBufferSource() { const s = { connect: n => { s.out = n; }, start: at => { log.push({ kind: 'start', at: at ?? 0, dur: s.buffer.duration, src: s, data: s.buffer.getChannelData(0) }); }, stop: () => log.push({ kind: 'stop', src: s }) }; return s; }
  };
}
function schedSpeaker(chunks, ready, SR) {
  const log = [], AC = fakeAC(log), ac = new AC(), sp = speaker(1);
  sp.queue = chunks.map((c, k) => ({ si: c.si ?? 0, entry: c.entry ?? k, text: c.text || String(k), gap: c.gap || 0, frac: 0, final: c.final, brk: c.brk, endPunct: c.endPunct }));
  sp.segCount = chunks.length; sp.audio = new Map(); sp.state = 'playing'; sp.played = -1; sp.gov = { steps: 4 };
  sp.ctx = () => ac; sp.usesForegroundAudio = () => false;
  chunks.forEach((c, k) => {
    if (ready(k) === 'failed') { const p = Promise.reject(new Error('x')); p.catch(() => {}); p.done = true; p.failed = true; p.sec = 0; sp.audio.set(sp.keyFor(k), p); }
    else if (ready(k)) { const v = c.m || { audio: tone(c.sec, SR), sampleRate: SR }; const p = Promise.resolve(v); p.done = true; p.value = v; p.sec = v.audio.length / SR; sp.audio.set(sp.keyFor(k), p); }
    else { const q = new Promise(() => {}); q.done = false; sp.audio.set(sp.keyFor(k), q); }
  });
  sp.fetchChunk = function (k) { return this.audio.get(this.keyFor(k)) || null; };
  return { sp, ac, log };
}

test('legacy-compat: gapless hand-off – a gap:0.38 chunk is exactly 0.8 + 0.38 s, chunks back to back', async () => {
  const SR = 22050, { sp, log } = schedSpeaker([{ sec: 1.0 }, { sec: 0.8, gap: 0.38 }, { sec: 1.2 }], () => true, SR);
  sp.i = 0; sp.token = Symbol(); sp.played = 0;
  sp.playPcm(await sp.fetchChunk(0), 0, sp.token);
  const starts = log.filter(e => e.kind === 'start');
  assert.equal(starts.length, 3, 'all ready chunks scheduled at once');
  assert.ok(Math.abs(starts[1].at - (starts[0].at + starts[0].dur)) < 1e-9);
  assert.ok(Math.abs(starts[2].at - (starts[1].at + starts[1].dur)) < 1e-9);
  assert.ok(Math.abs(starts[1].dur - (0.8 + 0.38)) < 1e-6, 'sentence gap kept');
  sp.stopScheduled();
});

// ---------------- C-1 ----------------
test('C-1: a weak fricative tail is kept (new >= 90 % of its energy, legacy keeps less), at 22.05/24/44.1/48 kHz', () => {
  measured.tail = {};
  for (const sr of RATES) {
    // (a) the brief's fixture: white noise at -30 dB re peak, decaying 30 dB over 90 ms (a release); (b) a steady -40 dB fricative
    for (const [name, ampAt] of [['decay-30dB', t => 0.3 * 10 ** (-1.5) * 10 ** (-1.5 * t / 0.09)], ['steady-40dB', () => 0.3 * 10 ** (-2)]]) {
      const head = cat(silence(0.1, sr), tone(0.4, sr)), nz = noise(0.09, sr, ampAt), x = cat(head, nz, silence(0.2, sr));
      const a = head.length, b = head.length + nz.length, tot = energy(x, a, b);
      const nu = PV.trimSilence(x, sr), old = PV.trimSilence(x, sr, { rel: 0.02 });
      const rNew = kept(nu, x, a, b) / tot, rOld = kept(old, x, a, b) / tot;
      (measured.tail[name] ??= {})[sr] = { new: +rNew.toFixed(3), old: +rOld.toFixed(3) };
      assert.ok(rNew >= 0.9, `${name}@${sr}: new keeps ${rNew}`);
      assert.ok(rOld < rNew, `${name}@${sr}: old ${rOld} < new ${rNew}`);
      assert.ok(nu.length < x.length, 'the silence after the tail is still trimmed');
    }
  }
});

test('C-1: DC offset on silence still trims; speech touching an edge is not cut there; NaN does not throw', () => {
  for (const sr of RATES) {
    const x = cat(silence(0.15, sr), tone(0.5, sr), silence(0.25, sr)).map(v => v + 0.01);
    const y = PV.trimSilence(x, sr);
    assert.ok(y.length < x.length - 0.25 * sr, `DC@${sr}: trimmed (${x.length} -> ${y.length})`);
    const s0 = cat(tone(0.5, sr), silence(0.3, sr)), t0 = PV.trimEdges(s0, sr);
    assert.equal(t0.audio[100], s0[100], 'onset at sample 0: lead not cut');
    assert.ok(t0.audio.length < s0.length, 'tail still cut');
    assert.equal(t0.leadQuietSec, 0);
    const s1 = cat(silence(0.3, sr), tone(0.5, sr)), t1 = PV.trimEdges(s1, sr);
    assert.equal(t1.audio[t1.audio.length - 1], s1[s1.length - 1], 'speech to the last sample: tail not cut');
    assert.equal(t1.tailQuietSec, 0);
  }
  const bad = tone(0.3, 24000); bad[500] = NaN;
  assert.doesNotThrow(() => PV.trimSilence(bad, 24000));
  assert.doesNotThrow(() => PV.analyzeEdges(bad, 24000));
});

test('C-1: trimEdges reports kept quiet; final keeps a longer release; fade inside the margin; speed', () => {
  const sr = 24000, x = cat(silence(0.2, sr), tone(0.6, sr), silence(0.3, sr));
  const t = PV.trimEdges(x, sr, { final: true }), c = PV.trimEdges(x, sr, { final: false });
  assert.ok(Math.abs(t.tailQuietSec - 0.075) < 0.006 && Math.abs(c.tailQuietSec - 0.045) < 0.006, `${t.tailQuietSec} ${c.tailQuietSec}`);
  assert.ok(Math.abs(t.leadQuietSec - 0.012) < 0.006);
  assert.ok(t.audio.length - c.audio.length === Math.round(0.03 * sr), 'final keeps 30 ms more');
  assert.ok(Math.abs(peak(t.audio) - peak(x)) < 1e-6, 'speech core never attenuated');
  const big = cat(silence(0.5, sr), tone(9, sr), silence(0.5, sr));
  PV.trimEdges(big, sr);
  const t0 = performance.now(); for (let k = 0; k < 5; k++) PV.trimEdges(big, sr, { final: true }); const ms = (performance.now() - t0) / 5;
  measured.edgeMsPer10s = +ms.toFixed(2);
  assert.ok(ms <= 150, `10 s at 24 kHz took ${ms} ms (target 30 ms, 5x allowance)`);
});

// ---------------- C-2 / contract ----------------
test('C-2: planJoin arithmetic', () => {
  assert.deepEqual(PV.planJoin({ targetMs: 380, tailQuietMs: 75, leadQuietMs: 12 }), { padMs: 293, overlapMs: 0, expectedSilenceMs: 380 });
  assert.deepEqual(PV.planJoin({ targetMs: 30, tailQuietMs: 45, leadQuietMs: 12 }), { padMs: 0, overlapMs: 0, expectedSilenceMs: 57 });
  assert.deepEqual(PV.planJoin({ targetMs: 30, tailQuietMs: 45, leadQuietMs: 12, overlapOk: true }), { padMs: 0, overlapMs: 6, expectedSilenceMs: 51 });
  assert.equal(PV.planJoin({ targetMs: NaN, tailQuietMs: 10, leadQuietMs: 10 }).padMs, 0);
});

test('C-2: padFor follows the pause hierarchy (monotonic, minus kept quiet), scale 0 -> 0, rate shortens but keeps >= 60 % for sentences', () => {
  const prev = globalThis.__ttsPauseScale;
  try {
    delete globalThis.__ttsPauseScale;
    measured.pauses = {};
    for (const sr of RATES) {
      const sp = speaker(1), tail = 0.045, m = { sampleRate: sr, tailQuietSec: tail };
      const keys = ['tech', 'comma', 'semicolon', 'period', 'paragraph'], pads = keys.map(k => sp.padFor({ gap: 0, final: k !== 'period' && k !== 'paragraph' ? false : true, endPunct: k, brk: PV.PAUSE_MS_FALLBACK && ({ tech: 0, comma: 2, semicolon: 3, period: 4, paragraph: 5 })[k] }, m));
      for (let k = 1; k < pads.length; k++) assert.ok(pads[k] >= pads[k - 1], `monotonic ${keys[k]}`);
      keys.forEach((k, j) => {
        const T = PV.PAUSE_MS_FALLBACK[k] / 1000;
        assert.ok(Math.abs(pads[j] - Math.round(Math.max(0, T - tail - 0.012) * sr)) <= 1, `${k}@${sr}`);
      });
      if (sr === 48000) keys.forEach((k, j) => { measured.pauses[k] = { padMs: +(pads[j] / sr * 1000).toFixed(1), totalSilenceMs: +(pads[j] / sr * 1000 + 45 + 12).toFixed(1) }; });
      assert.equal(sp.padFor({ gap: 0, final: true, endPunct: 'period', brk: 4 }, { sampleRate: sr }), Math.round((0.38 - 0.02 - 0.012) * sr), 'default tail quiet 20 ms');
    }
    const sr = 24000, m = { sampleRate: sr, tailQuietSec: 0 };
    globalThis.__ttsPauseScale = 0;
    assert.equal(speaker(1).padFor({ gap: 0, endPunct: 'period', brk: 4 }, m), 0, 'scale 0');
    delete globalThis.__ttsPauseScale;
    const p1 = speaker(1).padFor({ gap: 0, endPunct: 'period', brk: 4 }, m), p2 = speaker(2).padFor({ gap: 0, endPunct: 'period', brk: 4 }, m);
    assert.ok(p2 < p1, 'rate 2 shorter');
    assert.ok(p2 + 0.012 * sr >= 0.6 * 0.38 * sr - 1, 'sentence pause floor 60 %');
    const c1 = PV.pauseMs({ endPunct: 'comma', brk: 2 }, { rate: 2 }); assert.ok(c1 < 150 * 0.7, 'a comma has no floor');
    measured.rate2PeriodMs = +PV.pauseMs({ endPunct: 'period', brk: 4 }, { rate: 2 }).toFixed(1);
  } finally { if (prev !== undefined) globalThis.__ttsPauseScale = prev; else delete globalThis.__ttsPauseScale; }
});

test('contract: PAUSE_MS_FALLBACK equals analyzer PAUSE_MS and pauseMs equals pauseMsFor (when Track B is merged)', t => {
  if (typeof AN.pauseMsFor !== 'function') { t.skip('Track B not merged yet'); return; }
  if (AN.PAUSE_MS) assert.deepEqual({ ...PV.PAUSE_MS_FALLBACK }, { ...AN.PAUSE_MS });
  for (const k of Object.keys(PV.PAUSE_MS_FALLBACK)) for (const rate of [0.7, 1, 1.5, 2]) for (const scale of [0, 1, 1.3]) {
    const b = { endPunct: k, brk: AN.BRK_OF?.[k] };
    assert.equal(PV.pauseMs(b, { rate, scale }), AN.pauseMsFor(b, { rate, scale }), `${k} ${rate} ${scale}`);
  }
});

test('contract: load() carries brk/endPunct/cue on non-last pieces, the last piece keeps q.gap; keys unchanged without register', () => {
  const sp = new PV.ProSpeaker({});
  const longSent = 'ויאמר משה אל העם לאמר שמע ישראל את החוקים ואת המשפטים אשר אנכי דבר באזניכם היום ולמדתם אתם ושמרתם לעשתם ואהבת את השם אלקיך בכל לבבך ובכל נפשך ובכל מאדך והיו הדברים האלה אשר אנכי מצוך היום על לבבך ושננתם לבניך.';
  sp.load([{ parts: [longSent] }], { rate: 1, proVoice: 'daniel' });
  assert.ok(sp.queue.length >= 2);
  const last = sp.queue.at(-1);
  assert.equal(last.gap, 0.38, 'last piece keeps the entry gap');
  for (const q of sp.queue.slice(0, -1)) {
    assert.equal(q.gap, 0);
    if (q.endPunct !== undefined) assert.ok(Object.hasOwn(PV.PAUSE_MS_FALLBACK, q.endPunct), 'known endPunct ' + q.endPunct);
  }
  assert.equal(sp.keyFor(3), '3@1@daniel@israeli@4', 'cache key unchanged without register');
  sp.opts.register = 'formal';
  assert.equal(sp.synthesisSettings().register, 'formal');
  assert.equal(sp.keyFor(3), '3@1@daniel@israeli@4@formal');
  delete sp.opts.register;
  assert.equal('register' in sp.synthesisSettings(), false);
  const src = fs.readFileSync(new URL('../site/js/pro-voice.js', import.meta.url), 'utf8');
  assert.ok(src.includes("cont: q.cue || ','"), 'cue travels as cont');
  assert.ok(/import \{ analyze, splitChunk, estSec, CUT_KINDS, phonikudInput, alignPhonikud, needsPhonikud, carryPrimary, skel \} from '\.\/analyzer\.js';/.test(src), 'named analyzer imports unchanged');
});

// ---------------- C-3 ----------------
test('C-3: soft (tech) seams and silent seams are click-free', () => {
  measured.seam = {};
  for (const sr of RATES) {
    const sp = speaker(1);
    const A = cat(silence(0.05, sr), tone(0.4, sr), silence(0.1, sr)), B = cat(silence(0.08, sr), tone(0.4, sr), silence(0.1, sr));
    const ta = PV.trimEdges(A, sr, { final: false, fadeOutMs: 10 }), tb = PV.trimEdges(B, sr, { final: true, fadeInMs: 6 });
    const pad = sp.padFor({ gap: 0, final: false, brk: 0, endPunct: 'tech' }, { sampleRate: sr, tailQuietSec: ta.tailQuietSec });
    const j = cat(ta.audio, new Float32Array(pad), tb.audio), seamA = ta.activeEnd, seamB = ta.audio.length + pad + tb.activeStart;
    const dAll = maxDelta(j), dSeam = maxDelta(j, seamA, seamB);
    assert.ok(dAll < 0.02, `tech seam @${sr}: ${dAll}`);
    assert.ok(dSeam < 0.01, `silent seam @${sr}: ${dSeam}`);
    // speech reaching the edge: at most 3 ms fade, still no click
    const C = tone(0.30137, sr, 0.3, 140), D = tone(0.3, sr, 0.3, 140);
    assert.ok(Math.abs(C[C.length - 1]) > 0.05, 'fixture ends mid-wave');
    const tc = PV.trimEdges(C, sr, { fadeOutMs: 10 }), td = PV.trimEdges(D, sr, { fadeInMs: 6 });
    const p2 = sp.padFor({ gap: 0, final: false, brk: 0, endPunct: 'tech' }, { sampleRate: sr, tailQuietSec: tc.tailQuietSec });
    const j2 = cat(tc.audio, new Float32Array(p2), td.audio), d2 = maxDelta(j2);
    assert.ok(d2 < 0.02, `edge seam @${sr}: ${d2}`);
    assert.ok(maxDelta(cat(C, new Float32Array(p2), D)) > 0.05, 'without the fade it would click');
    assert.ok(tc.audio.length === C.length && Math.abs(tc.audio[C.length - 1 - Math.round(0.004 * sr)] - C[C.length - 1 - Math.round(0.004 * sr)]) < 1e-9, 'edge fade <= 3 ms');
    measured.seam[sr] = { tech: +dAll.toFixed(4), silent: +dSeam.toFixed(5), edge: +d2.toFixed(4) };
  }
});

// ---------------- C-4 ----------------
test('C-4: loudness continuity – gain step clamped to 1.5 dB, ramped <= 0.5 dB / 10 ms, never clips', () => {
  for (const sr of RATES) {
    const A = tone(1, sr, 0.14, 140), B = tone(1, sr, 0.55, 140);
    const a = PV.levelWithGain(A, sr), b = PV.levelWithGain(B, sr, { prevGain: a.gain });
    const dbStep = Math.abs(20 * Math.log10(b.gain / a.gain));
    assert.ok(dbStep <= 1.5 + 1e-9, `gain step ${dbStep} dB`);
    const free = PV.levelWithGain(B, sr).gain, lo = a.gain / 10 ** (1.5 / 20), hi = a.gain * 10 ** (1.5 / 20), target = Math.max(lo, Math.min(hi, free));
    const rmsDb = x => 10 * Math.log10(energy(x, Math.round(0.05 * sr)) / (x.length - Math.round(0.05 * sr)));
    assert.ok(Math.abs(rmsDb(b.audio) - rmsDb(B.map(v => v * target))) <= 1.5, 'voiced RMS at the clamp target');
    // gain slope inside the 40 ms ramp, measured on the per-sample gain
    const step = Math.round(0.01 * sr); let maxSlope = 0;
    for (let i = 0; i + step < Math.round(0.04 * sr); i += 7) {
      if (Math.abs(B[i]) < 0.05 || Math.abs(B[i + step]) < 0.05) continue;
      maxSlope = Math.max(maxSlope, Math.abs(20 * Math.log10((b.audio[i + step] / B[i + step]) / (b.audio[i] / B[i]))));
    }
    assert.ok(maxSlope <= 0.5 + 1e-6, `slope ${maxSlope} dB/10 ms`);
    assert.ok(peak(b.audio) <= 1 && peak(a.audio) <= 1);
    if (sr === 48000) measured.loudness = { gainA: +a.gain.toFixed(3), gainB: +b.gain.toFixed(3), unchainedB: +free.toFixed(3), stepDb: +dbStep.toFixed(2), slopeDbPer10ms: +maxSlope.toFixed(3) };
  }
  const hot = Float32Array.from({ length: 4800 }, (_, i) => (i % 50 === 0 ? 0.99 : 0.02 * Math.sin(i)));
  assert.ok(peak(PV.levelWithGain(hot, 48000, { prevGain: 1.4 }).audio) <= 1, 'peak <= 1.0 after chained leveling');
});

test('C-4: play-order leveling chains inside a sentence group, resets across si / brk >= 5, never levels twice', () => {
  const sr = 24000, sp = speaker(1);
  sp.queue = [{ si: 0, entry: 0 }, { si: 0, entry: 0 }, { si: 1, entry: 1 }, { si: 1, entry: 1, brk: 5 }, { si: 1, entry: 2 }];
  const ms = [0.14, 0.55, 0.55, 0.14, 0.55].map(a => ({ audio: tone(0.5, sr, a, 140), sampleRate: sr, levelPending: true }));
  ms.forEach((m, k) => sp.levelForPlay(k, m));
  const db = (x, y) => Math.abs(20 * Math.log10(x.gain / y.gain));
  assert.ok(db(ms[1], ms[0]) <= 1.5 + 1e-9, 'chained within si');
  assert.ok(db(ms[2], ms[1]) > 1.5 || ms[2].gain === PV.levelWithGain(tone(0.5, sr, 0.55, 140), sr).gain, 'new si: free gain');
  assert.equal(ms[4].gain, PV.levelWithGain(tone(0.5, sr, 0.55, 140), sr).gain, 'after brk >= 5: free gain');
  const before = ms[0].audio; sp.levelForPlay(0, ms[0]); assert.equal(ms[0].audio, before, 'leveled once');
  const pre = { audio: tone(0.5, sr, 0.14), sampleRate: sr, leveled: true, levelPending: false }, a0 = pre.audio;
  sp.levelForPlay(0, pre); assert.equal(pre.audio, a0, 'suspectChunk results (leveled:true) are not leveled again');
  const src = fs.readFileSync(new URL('../site/js/pro-voice.js', import.meta.url), 'utf8');
  assert.ok((src.match(/this\.lastLevel = null/g) || []).length >= 5, 'reset on startAt/skip/replay/voice/stop');
});

// ---------------- C-5 ----------------
test('C-5: nextStartAt never starts early; late joins start at now + minLead', () => {
  const r = rng(42);
  for (let k = 0; k < 1000; k++) {
    const now = r() * 100, nextAt = now + (r() - 0.3) * 0.05, at = PV.nextStartAt(nextAt, now);
    if (nextAt >= now + 0.005) assert.equal(at, nextAt);
    else assert.equal(at, now + 0.005);
    assert.ok(at >= nextAt || at === now + 0.005);
    assert.ok(at >= now);
  }
  assert.equal(PV.nextStartAt(null, 3.2), 3.2);
  assert.equal(PV.nextStartAt(1.0, 1.0), 1.005);
  assert.equal(PV.nextStartAt(1.007, 1.0), 1.007, 'old code started 2 ms early here (threshold 10 ms)');
});

test('C-5: 1000 joins on a fake clock drift <= 1 sample', async () => {
  const SR = 48000, r = rng(9), log = [], AC = fakeAC(log), ac = new AC(), sp = speaker(1);
  sp.ctx = () => ac; sp.usesForegroundAudio = () => false; sp.watchSchedule = () => {};
  sp.sched = { token: 1, items: [], nextAt: null, waiting: false, last: 0, lastScheduled: -1, first: 0, watch: null, lastClock: 0, lastClockWall: 0, expectedEndWall: 0 };
  let samples = 0, worst = 0, late = 0;
  for (let k = 0; k < 1000; k++) {
    const n = 2400 + Math.floor(r() * 96000), m = { audio: new Float32Array(n), sampleRate: SR };
    if (k) ac.currentTime = sp.sched.nextAt - 0.02 - r() * 0.5;
    sp.scheduleChunk(k, m, 0);
    const it = sp.sched.items.at(-1);
    if (k) { worst = Math.max(worst, Math.abs(it.start * SR - samples)); late += it.lateMs > 0; }
    samples += n; sp.sched.items.length = 0;
  }
  measured.driftSamples = +worst.toFixed(6);
  assert.ok(worst <= 1, 'drift ' + worst);
  assert.equal(late, 0);
});

test('C-5: contiguousReadySec stops at the first hole; a lost onended is detected while a later chunk failed', async () => {
  const SR = 24000;
  const { sp } = schedSpeaker([{ sec: 1 }, { sec: 0.5 }, { sec: 0.7 }, { sec: 2 }, { sec: 1 }], k => k !== 3, SR);
  await new Promise(r => setTimeout(r, 0));
  const c = sp.contiguousReadySec(0);
  assert.ok(Math.abs(c.sec - 1.2) < 1e-9 && c.all === false && c.until === 3, JSON.stringify(c));
  const all = sp.contiguousReadySec(3); assert.equal(all.all, true); assert.ok(Math.abs(all.sec - 1) < 1e-9);
  assert.equal(typeof sp.bufferedSec(0), 'number');
  // deadlock: chunk 1 failed (scheduleAhead blocks with sc.waiting); the browser drops chunk 0's onended
  const env = schedSpeaker([{ sec: 0.1 }, { sec: 0.5 }], k => (k === 1 ? 'failed' : true), SR);
  const s2 = env.sp; let advanced = 0; s2.advanceFromChunk = () => { advanced++; };
  s2.i = 0; s2.token = Symbol(); s2.played = 0;
  s2.playPcm(await s2.fetchChunk(0), 0, s2.token);
  assert.equal(s2.sched.waiting, true); assert.equal(s2.sched.blockedIndex, 1);
  env.ac.currentTime = 10; // the clock ran far past the end + grace; no onended came
  for (let k = 0; k < 20 && !advanced; k++) await new Promise(r => setTimeout(r, 30));
  assert.equal(advanced, 1, 'watchdog advanced despite sc.waiting');
  s2.scheduledEnded(s2.sched.items[0]); assert.equal(advanced, 1, 'finishing is idempotent');
  s2.stopScheduled();
});

// ---------------- C-6 ----------------
test('C-6: safeSplitIndex never violates boundaryOK, refuses negation / Divine Name / construct pairs, prefers a comma', () => {
  assert.equal(PV.safeSplitIndex(['לא', 'תעשה']), -1, 'negation + verb is never split');
  assert.equal(PV.safeSplitIndex(['בית', 'המקדש']), -1, 'construct');
  assert.equal(PV.safeSplitIndex(['אלקי', 'ישראל']), -1, 'construct Divine Name');
  assert.equal(PV.safeSplitIndex(['שלום', 'עולם']), 1);
  assert.equal(PV.safeSplitIndex(['ויאמר', 'משה,', 'לעם', 'שמעו', 'נא', 'דברי']), 2, 'comma near the middle');
  assert.equal(PV.safeSplitIndex(['אחד', 'שניים', 'שלושה', 'ארבעה']), 2);
  const vocab = ['לא', 'אל', 'בית', 'כל', 'ה\'', 'צבאות', 'אלקי', 'ישראל', 'משה,', 'העם', 'אמר', 'שלום', 'טוב.', 'ויאמר', 'דברי', 'על', 'הארץ'], r = rng(5);
  let n = 0;
  for (let t = 0; t < 500; t++) {
    const ws = Array.from({ length: 2 + Math.floor(r() * 7) }, () => vocab[Math.floor(r() * vocab.length)]);
    const h = PV.safeSplitIndex(ws);
    if (h > 0) { n++; assert.ok(AN.boundaryOK(ws, h - 1), ws.join(' ') + ' @' + h); assert.ok(h >= 1 && h < ws.length); }
  }
  assert.ok(n > 50);
});

test('C-6: suspectChunk keeps the legal split, joins with the boundary pause, refuses illegal splits and mixed sample rates', async () => {
  const SR = 44100, sp = speaker(1); let fb = 0; sp.piperFallback = async () => { fb++; return null; };
  const ok = async (t, _a, fin) => ({ audio: cat(silence(0.1, SR), tone(0.5, SR), silence(0.1, SR)), sampleRate: SR, ipa: t, ms: 5, suspect: false, fin });
  const finals = [];
  const r = await sp.suspectChunk({ text: 'ויאמר משה, לעם שמעו נא דברי', acc: null, final: true }, { suspect: 'too-short' }, async (t, a, fin) => { finals.push([t, fin]); return ok(t, a, fin); }, { speed: 1 });
  assert.equal(r.split, true); assert.equal(r.leveled, true); assert.equal(r.edgeTrimmed, true);
  assert.deepEqual(finals.map(x => x[1]), [false, true]);
  assert.equal(finals[0][0], 'ויאמר משה', 'half A ends at the comma (mark stripped)');
  await assert.rejects(sp.suspectChunk({ text: 'לא תעשה', acc: null }, { suspect: 'too-short' }, ok, { speed: 1 }), e => e.code === 'suspect');
  let sr2 = 0;
  await assert.rejects(sp.suspectChunk({ text: 'שלום עולם', acc: null }, { suspect: 'too-short' }, async t => ({ audio: tone(0.5, sr2++ ? 22050 : SR), sampleRate: sr2 > 1 ? 22050 : SR, ipa: t, ms: 1, suspect: false }), { speed: 1 }), e => e.code === 'suspect', 'different sample rates are not joined');
  assert.equal(fb, 2, 'both fell through to the fallback');
});

// ---------------- C-7 ----------------
test('C-7: runtimeCheck rejects silent and invalid audio, keeps a weak voice', () => {
  assert.deepEqual(PC.runtimeCheck(new Float32Array(12000), 24000, 'ʃalom'), { ok: false, reason: 'silent-audio' });
  const nan = tone(0.6, 24000); nan[77] = NaN;
  assert.equal(PC.runtimeCheck(nan, 24000, 'ʃalom').reason, 'invalid-audio');
  const inf = tone(0.6, 24000); inf[3] = Infinity;
  assert.equal(PC.runtimeCheck(inf, 24000, 'ʃalom').reason, 'invalid-audio');
  assert.equal(PC.runtimeCheck(tone(0.6, 24000), 0, 'ʃalom').reason, 'invalid-audio');
  assert.equal(PC.runtimeCheck(tone(0.6, 24000), NaN, 'ʃalom').reason, 'invalid-audio');
  for (const sr of RATES) assert.equal(PC.runtimeCheck(cat(silence(0.1, sr), tone(0.9, sr, 0.02), silence(0.1, sr)), sr, 'ʃalom alejxem').ok, true, 'weak voice @' + sr);
  const sparse = cat(tone(0.02, 24000), silence(1.2, 24000)); assert.equal(PC.runtimeCheck(sparse, 24000, 'ʃalom alejxem').reason, 'silent-audio', '< 5 % voiced windows');
  assert.deepEqual(PC.synthCheck({ audio: tone(0.6, 24000), dropped: ['x'] }, 24000, 'ʃalom'), { ok: false, reason: 'unknown-ipa' });
  assert.equal(PC.synthCheck({ audio: tone(0.6, 24000), dropped: [] }, 24000, 'ʃalom').ok, true);
  assert.equal(PC.contMark('?', 'ʃalom'), '?'); assert.equal(PC.contMark('!', 'x'), '!'); assert.equal(PC.contMark(';', 'x'), ','); assert.equal(PC.contMark(undefined, 'x'), ',');
  assert.equal(PC.contMark(',', 'ʃalom,'), '', 'never a mark both at the IPA end and in cont');
});

test('C-7: silent-audio is not "fixed" by trimming (split / fallback instead)', async () => {
  const SR = 24000, sp = speaker(1); sp.piperFallback = async () => null;
  const good = cat(tone(0.5, SR), silence(1.5, SR));
  const calls = [];
  const r = await sp.suspectChunk({ text: 'שלום עולם', acc: null }, { audio: good, sampleRate: SR, ipa: 'ʃalom olam', suspect: 'silent-audio' }, async t => { calls.push(t); return { audio: tone(0.5, SR), sampleRate: SR, ipa: t, ms: 1, suspect: false }; }, { speed: 1 });
  assert.equal(r.split, true); assert.equal(calls.length, 2);
  const salv = await sp.suspectChunk({ text: 'שלום עולם', acc: null }, { audio: good, sampleRate: SR, ipa: 'ʃalom olam', suspect: 'too-long' }, async () => { throw new Error('no re-synth'); }, { speed: 1 });
  assert.equal(salv.suspect, false); assert.equal(salv.leveled, true);
});

test('C-7: worker keeps the Divine-Name guard before every synth, the two retry seeds, and wires cont/register', () => {
  const src = fs.readFileSync(new URL('../site/js/blue-worker.js', import.meta.url), 'utf8');
  assert.ok(src.includes('for (const delta of [7919, 104729])'));
  assert.ok(src.includes('seedOf(JSON.stringify(ipa))'));
  const synth = src.slice(src.indexOf("m.type === 'synth'"));
  assert.ok(synth.indexOf('assertSafeIPA(ipa, trace)') < synth.indexOf('blue.synth('), 'assertSafeIPA before blue.synth');
  assert.ok(synth.includes('const g = guarded(m)') && synth.includes('ipaOf(g, trace)'));
  assert.ok(src.includes('synthCheck(r, SR, ipa, o.speed)'), 'dropped symbols retried with the next seed');
  assert.ok(src.includes('contMark(m.cont, ipa)'));
  assert.ok(src.includes('...(m.register !== undefined ? { register: m.register } : {})'));
  assert.equal((src.match(/blue\.synth\(/g) || []).length, 2);
});

// ---------------- C-8 ----------------
test('C-8: adaptive opening passes secPerPh and opens with 3.5 s on a fast device', () => {
  const src = fs.readFileSync(new URL('../site/js/pro-voice.js', import.meta.url), 'utf8');
  assert.ok(src.includes('this.rtfShort > 0 && this.rtfShort <= 0.35 ? 3.5'));
  assert.ok(src.includes('rate, secPerPh: this.secPerPh })'));
  const sp = new PV.ProSpeaker({});
  sp.load([{ parts: ['שלום עולם ומלואו בוקר טוב לכולם, ויאמר משה אל העם שמעו נא.'] }], { rate: 1, proVoice: 'daniel' });
  sp.rtfShort = 0.3; assert.doesNotThrow(() => sp.planOpening(0));
});

test('report: measured numbers', () => { console.log('TRACK_C_MEASURED ' + JSON.stringify(measured)); assert.ok(true); });
