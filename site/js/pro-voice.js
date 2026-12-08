// Pro read-aloud voice (plan §4.1–§4.2): BlueV3 on the device, analysed text (analyzer.js), optional Phonikud.
// Hidden behind flags.js (pro: hidden) – nothing here runs, downloads or changes behaviour until the reader unlocks it,
// installs the pack and passes the self-test. Files: 'voice-pro-v1' cache only (separate from Piper's 'voice-v1').
import { PiperSpeaker, floatToWavBlob, synthWithPiper, voiceStatus } from './piper.js';
import { PRO_PACK, VOCLEX, PHONIKUD_VOCAB, PHONIKUD_MODEL } from './pro-files.js';
import { VOICE_FILES } from './voice-files.js';
import { analyze, splitChunk, estSec, CUT_KINDS, niqqudLevel } from './analyzer.js';
import { chunkForPhonikud } from './phonikud-core.js';
import { Sha256 } from './pro-sha256.js';
import { Governor, sentinelWrite, sentinelClear, sentinelOpen, SENTINEL_KEY, isLowMem, isIOS, isMobile } from './pro-checks.js';

export const PRO_CACHE = 'voice-pro-v1';
/** 2 male + 2 female (plan §4.4), unique Hebrew display names (never "נועה" – Piper's noa). Choice from G0:
 *  T-ACOUSTIC pilot at 4 steps (daniel 35/40, jonathan 33, noa 32, yael 29) and CER (noa 0.052, yael 0.064). */
export const PRO_VOICES = [
  { id: 'daniel', gender: 'male', name: 'אליהו' }, { id: 'jonathan', gender: 'male', name: 'שמעון' },
  { id: 'yael', gender: 'female', name: 'רחל' }, { id: 'noa', gender: 'female', name: 'שרה' },
];
/** approved flow steps per voice (G0: 4 steps keep CER within +0.005; 6/8 better quality, slower) – minimum first */
export const APPROVED_STEPS = { daniel: [4, 6, 8], jonathan: [4, 6, 8], yael: [4, 6, 8], noa: [4, 6, 8] };
export const RTF_MAX = 0.8;
const abs = u => new URL(u, document.baseURI).href;
const SHARED = ['ort', 'wasm', 'stress'];
export const packBytes = () => Object.values(PRO_PACK).reduce((a, f) => a + f.size, 0) + VOCLEX.size + PHONIKUD_VOCAB.size + SHARED.reduce((a, k) => a + VOICE_FILES[k].size, 0);

/** Can this browser run the pro voice? 64-bit is checked asynchronously in proBitness(). */
export function proSupported() {
  return typeof WebAssembly === 'object' && typeof Worker === 'function' && typeof caches === 'object' && !!(globalThis.AudioContext || globalThis.webkitAudioContext) && typeof BigInt64Array === 'function';
}
export async function proBitness() {
  try { const v = await navigator.userAgentData?.getHighEntropyValues?.(['bitness']); if (v?.bitness) return Number(v.bitness); } catch { /* not exposed */ }
  try { const m = new WebAssembly.Memory({ initial: 1, maximum: 4096 }); m.grow(4095); return 64; } catch { return 32; } // 256 MB probe, released with m
}
async function has(c, url) { return !!(await c.match(abs(url))); }
export async function proStatus() {
  const st = { pack: false, voclex: false, phonikud: false };
  if (typeof caches !== 'object') return st;
  try {
    const c = await caches.open(PRO_CACHE);
    st.pack = (await Promise.all([...Object.values(PRO_PACK).map(f => has(c, f.url)), ...SHARED.map(k => has(c, VOICE_FILES[k].url))])).every(Boolean);
    st.voclex = await has(c, VOCLEX.url);
    st.phonikud = !!(await c.match(PHONIKUD_MODEL.url)) && await has(c, PHONIKUD_VOCAB.url);
  } catch { /* storage blocked */ }
  return st;
}
// the ORT bundle is imported as a module from this cache: it must carry a JavaScript MIME type (strict module MIME check)
export const mimeOf = url => { const p = String(url).split('?')[0]; return /\.m?js$/.test(p) ? 'text/javascript' : /\.wasm$/.test(p) ? 'application/wasm' : /\.json$/.test(p) ? 'application/json' : 'application/octet-stream'; };
/** fetch -> verify size and SHA-256 while streaming -> store. Never stores a file that does not match. */
async function fetchVerified(c, url, f, onBytes, signal) {
  const r = await fetch(url, { cache: 'no-store', signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const h = new Sha256(); let n = 0;
  if (!r.body) { const b = new Uint8Array(await r.arrayBuffer()); h.update(b); n = b.length; onBytes(n); if (n !== f.size || (f.sha256 && h.hex() !== f.sha256)) throw new Error('checksum mismatch'); await c.put(url, new Response(b, { headers: { 'Content-Type': mimeOf(url) } })); return; }
  // stream: one branch is hashed, the other goes straight into the cache (no second in-memory copy of a 308 MB file);
  // a file that does not match is deleted again, so a bad file is never left behind
  const [toHash, toCache] = r.body.tee();
  const put = c.put(url, new Response(toCache, { headers: { 'Content-Type': mimeOf(url) } }));
  try {
    const rd = toHash.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; h.update(value); n += value.length; onBytes(value.length); }
    await put;
  } catch (e) { put.catch(() => {}); await c.delete(url).catch(() => {}); throw e; }
  if (n !== f.size || (f.sha256 && h.hex() !== f.sha256)) { await c.delete(url); throw new Error(n !== f.size ? `size mismatch (${n})` : 'checksum mismatch'); }
}
async function storageCheck(need) {
  try { const e = await navigator.storage?.estimate?.(); if (e && e.quota && e.quota - e.usage < need * 1.1) throw Object.assign(new Error('quota'), { code: 'quota' }); } catch (e) { if (e.code === 'quota') throw e; }
}
/** Download (once) the pro pack + voc-lex. Shared ORT files are copied from Piper's cache when present (no second download). */
export async function installPro(onProgress = () => {}, signal) {
  const total = packBytes(); await storageCheck(total);
  const c = await caches.open(PRO_CACHE), piper = await caches.open('voice-v1'); let done = 0;
  const step = n => { done += n; onProgress(Math.min(done, total), total); };
  for (const k of SHARED) {
    const url = abs(VOICE_FILES[k].url);
    if (await c.match(url)) { step(VOICE_FILES[k].size); continue; }
    const m = await piper.match(url); if (m) { await c.put(url, m); step(VOICE_FILES[k].size); continue; }
    await fetchVerified(c, url, { size: VOICE_FILES[k].size }, step, signal);
  }
  for (const f of [...Object.values(PRO_PACK), VOCLEX, PHONIKUD_VOCAB]) { const url = abs(f.url); if (await c.match(url)) { step(f.size); continue; } await fetchVerified(c, url, f, step, signal); }
  const want = new Set([...Object.values(PRO_PACK), VOCLEX, PHONIKUD_VOCAB].map(f => abs(f.url)).concat(SHARED.map(k => abs(VOICE_FILES[k].url)), [PHONIKUD_MODEL.url]));
  for (const req of await c.keys()) if (!want.has(req.url)) await c.delete(req); // older file versions
  try { await navigator.storage?.persist?.(); } catch { /* optional */ }
}
/** Optional Phonikud (308 MB, from Hugging Face, pinned commit, SHA-256 checked). Only on regular devices (not lowMem/iOS). */
export async function installPhonikud(onProgress = () => {}, signal) {
  if (isLowMem()) throw Object.assign(new Error('Phonikud is not offered on this device'), { code: 'lowmem' });
  await storageCheck(PHONIKUD_MODEL.size);
  const c = await caches.open(PRO_CACHE); let done = 0;
  await fetchVerified(c, PHONIKUD_MODEL.url, PHONIKUD_MODEL, n => { done += n; onProgress(done, PHONIKUD_MODEL.size); }, signal);
}
export async function removePhonikud() { const c = await caches.open(PRO_CACHE); await c.delete(PHONIKUD_MODEL.url); }
export async function removePro() { terminateBlue(); await caches.delete(PRO_CACHE); try { localStorage.removeItem(SELFTEST_KEY); } catch { /* blocked */ } }

let lexP = null;
export function loadVoclex() { lexP ??= caches.open(PRO_CACHE).then(c => c.match(abs(VOCLEX.url))).then(r => r ? r.json() : null).catch(() => null); return lexP; }

// ---------------- workers ----------------
let blue = null, blueReady = null, blueThreads = 0, seq = 0; const pending = new Map();
export function getBlue(threads = selfTestResult()?.threads || 4) {
  if (blue && blueThreads === threads) return blueReady;
  terminateBlue(); blueThreads = threads;
  sentinelWrite('blue-load');
  blue = new Worker(new URL('./blue-worker.js', import.meta.url), { type: 'module' });
  blueReady = new Promise((res, rej) => {
    blue.onmessage = ({ data: m }) => {
      if (m.type === 'ready') { sentinelWrite('synth'); res(m); }
      else if (m.type === 'error' && m.id == null) { rej(Object.assign(new Error(m.message), { code: m.code })); terminateBlue(); }
      else { const p = pending.get(m.id); if (!p) return; pending.delete(m.id); m.type === 'error' ? p.rej(Object.assign(new Error(m.message), { code: m.code })) : p.res(m); }
    };
    blue.onerror = e => { rej(Object.assign(new Error(e.message || 'worker error'), { code: 'worker' })); terminateBlue(); };
  });
  blue.postMessage({ type: 'init', threads });
  return blueReady;
}
export function terminateBlue() { blue?.terminate(); blue = null; blueReady = null; for (const p of pending.values()) p.rej(Object.assign(new Error('terminated'), { code: 'terminated' })); pending.clear(); }
function blueCall(msg) { const id = ++seq; return new Promise((res, rej) => { if (!blue) { rej(Object.assign(new Error('terminated'), { code: 'terminated' })); return; } pending.set(id, { res, rej }); blue.postMessage({ ...msg, id }); }); }
export async function proIPA(text, opts = {}) { await getBlue(); return blueCall({ type: 'ipa', text, ...opts }); }

/** One Phonikud pass in its own worker; the worker is terminated afterwards (WASM memory never shrinks). */
export async function runPhonikud(sentences, { threads = 4 } = {}) {
  const w = new Worker(new URL('./phonikud-worker.js', import.meta.url), { type: 'module' });
  const call = msg => new Promise((res, rej) => { w.onmessage = ({ data: m }) => m.type === 'error' ? rej(Object.assign(new Error(m.message), { code: m.code })) : res(m); w.onerror = e => rej(new Error(e.message || 'phonikud worker')); w.postMessage(msg); });
  try { sentinelWrite('phonikud-load'); const r = await call({ type: 'init', threads }); sentinelWrite('phonikud-run'); const o = await call({ type: 'run', id: 1, sentences }); return { out: o.out, loadMs: r.ms, runMs: o.ms }; }
  finally { w.terminate(); sentinelClear(); }
}

// ---------------- self-test (§4.2) ----------------
export const SELFTEST_KEY = 'pro-selftest';
export function selfTestResult() { try { return JSON.parse(localStorage.getItem(SELFTEST_KEY) || 'null'); } catch { return null; } }
const TEST_SHORT = 'לֹא תַעֲשֶׂה לְךָ פֶסֶל וְכָל תְּמוּנָה.';
const TEST_LONG = 'וְהָאָרֶץ הָיְתָה תֹהוּ וָבֹהוּ, וְחֹשֶׁךְ עַל פְּנֵי תְהוֹם, וְרוּחַ אֱלֹהִים מְרַחֶפֶת עַל פְּנֵי הַמָּיִם. וַיֹּאמֶר אֱלֹהִים יְהִי אוֹר, וַיְהִי אוֹר.';
/** WASM threads tried: 2 and min(4, cores) under COI (the fastest wins – small cores can slow a synchronised pool), else 1.
 *  RTF warm on two lengths, judged by the slower; pass = RTF <= 0.8 at the minimum approved steps. */
export async function runSelfTest(onStep = () => {}) {
  const coi = globalThis.crossOriginIsolated === true, hc = navigator.hardwareConcurrency || 2;
  const cands = coi ? [...new Set([2, Math.min(4, hc)])] : [1];
  const res = { ts: Date.now(), coi, bitness: await proBitness(), tried: [] };
  if (res.bitness === 32) { res.ok = false; res.reason = '32bit'; localStorage.setItem(SELFTEST_KEY, JSON.stringify(res)); return res; }
  for (const th of cands) {
    onStep(`בודק ${th} תהליכונים…`);
    const ready = await getBlue(th);
    const rtfOf = async t => { const r = await blueCall({ type: 'synth', text: t, voice: 'daniel', steps: 4 }); return { rtf: r.ms / 1000 / (r.audio.length / r.sampleRate), sec: r.audio.length / r.sampleRate, ipa: r.ipa }; };
    await rtfOf(TEST_SHORT); // warm-up
    const a = await rtfOf(TEST_SHORT), b = await rtfOf(TEST_LONG);
    res.tried.push({ threads: ready.threads, coi: ready.coi, loadMs: ready.ms, rtfShort: +a.rtf.toFixed(3), rtfLong: +b.rtf.toFixed(3), secPerPh: +(b.sec / b.ipa.length).toFixed(4) });
  }
  const best = res.tried.reduce((x, y) => (Math.max(y.rtfShort, y.rtfLong) < Math.max(x.rtfShort, x.rtfLong) ? y : x));
  Object.assign(res, { threads: best.threads, rtf: Math.max(best.rtfShort, best.rtfLong), secPerPh: best.secPerPh, steps: 4 });
  res.ok = res.rtf <= RTF_MAX; if (!res.ok) res.reason = 'slow';
  if (best.threads !== blueThreads) terminateBlue();
  localStorage.setItem(SELFTEST_KEY, JSON.stringify(res));
  return res;
}
/** Is the pro voice usable here now (installed, self-test passed, not disabled by two crashes in 24 h)? */
export async function proReady() {
  if (!proSupported()) return { ok: false, reason: 'unsupported' };
  const crash = sentinelOpen(); if (crash.proDisabled) return { ok: false, reason: 'crashes' };
  const st = await proStatus(); if (!st.pack) return { ok: false, reason: 'not-installed' };
  const t = selfTestResult();
  // a result measured before isolation was on (1 thread) is not the device's verdict: test again now that threads exist
  if (!t || (!t.ok && !t.coi && globalThis.crossOriginIsolated === true)) return { ok: false, reason: 'no-selftest' }; if (!t.ok) return { ok: false, reason: t.reason || 'slow' };
  return { ok: true, phonikud: st.phonikud && !crash.phonikudDisabled && !isLowMem() };
}

// ---------------- the speaker ----------------
/** Interleaved-serial Phonikud parameters (§4.1.8): T = measured swap cost + 3 s; M >= 60 s of audio per cycle. */
// defaults before the first measured swap: conservative mid-range phone (G0 ARM: Phonikud load ~1.0 s; box 0.19 s per 82 tokens)
export function swapPlan({ loadMs = 2500, msPer82 = 600, blueLoadMs = 2500, settleMs = 1500 } = {}, blockChars = 900) {
  const runMs = Math.ceil(blockChars / 80) * msPer82, costSec = (loadMs + runMs + settleMs + blueLoadMs) / 1000;
  return { T: costSec + 3, costSec, prepassSec: (loadMs + runMs) / 1000 };
}
const hebWordsNeedingNiqqud = t => (String(t).match(/[\u05D0-\u05EA][\u05D0-\u05EA\u0591-\u05C7"״׳']*/g) || []).filter(w => niqqudLevel(w) !== 'full' && !/["״׳']/.test(w));

export class ProSpeaker extends PiperSpeaker {
  get isPro() { return true; }
  /** opts: Piper opts + proVoice (id), proMale/proFemale, lex (voc-lex), phonikud (bool: allowed and installed) */
  load(segments, opts, meta) {
    super.load(segments, opts, meta);
    this.voiceId = opts.proVoice || 'daniel';
    this.gov = new Governor(APPROVED_STEPS[this.voiceId] || [4], { serial: !!opts.phonikud });
    const st = selfTestResult(); this.secPerPh = st?.secPerPh || undefined; this.fallbacks = 0; this.estimated = 0; this.exhausted = 0;
    // analysis (layer A) of every entry: niqqud source per word, punctuation for synthesis, then LONG_CLAUSE cuts
    const out = [];
    this.queue.forEach((q, k) => {
      const ana = analyze(q.text, { lex: opts.lex });
      this.estimated += ana.words.filter(w => w.estimated).length;
      const needPh = !!opts.phonikud && hebWordsNeedingNiqqud(q.text).length > 0;
      const pieces = splitChunk(ana.text, { opening: Infinity, rate: opts.rate || 1 });
      pieces.forEach((p, j) => out.push({ ...q, text: p.text, src: q.text, ana, final: p.final, kind: p.kind, frac: q.frac + (j ? 1e-6 * j : 0), gap: j === pieces.length - 1 ? q.gap : 0, entry: k, ph: needPh ? 'todo' : 'none', replanned: false }));
    });
    this.queue = out; this.planOpening(0);
  }
  /** opening planner (§4.2): phrase cuts (PHRASE_OPEN / RAMP via chooseCut) for the first 30 s after play/skip/setRate */
  planOpening(i) {
    let acc = 0; const rate = this.opts.rate || 1;
    for (let k = i; k < this.queue.length && acc < 30; ) {
      const q = this.queue[k];
      if (q.replanned || q.kind === CUT_KINDS.HEADING) { acc += estSec(q.text, rate); k++; continue; }
      const pieces = splitChunk(q.text, { opening: acc, rate });
      const repl = pieces.map((p, j) => ({ ...q, text: p.text, final: j < pieces.length - 1 ? false : q.final, kind: p.kind, gap: j === pieces.length - 1 ? q.gap : 0, replanned: true }));
      this.queue.splice(k, 1, ...repl); this.audio?.clear?.();
      acc += repl.reduce((a, p) => a + estSec(p.text, rate), 0); k += repl.length;
    }
  }
  startAt(segIndex = 0, queueIndex) {
    if (Number.isInteger(queueIndex) && queueIndex >= 0 && queueIndex < this.queue.length) this.i = queueIndex;
    else { const k = this.queue.findIndex(q => q.si >= segIndex); this.i = k < 0 ? 0 : k; }
    this.planOpening(this.i); this.play();
  }
  usesForegroundAudio() { return isMobile() || !!this.opts.lockscreen && isIOS(); } // (3ב) <audio> for the pro voice on every phone
  play() {
    if (!this.queue.length) return false;
    if (this.state === 'playing') return true;
    if (!this.usesForegroundAudio()) this.ctx();
    this.state = 'playing'; this.onState?.('playing'); this.mediaSession(true); this.gov.reset();
    this.hb = setInterval(() => sentinelWrite('synth'), 5000);
    getBlue().then(() => this.speakCurrent(), e => this.fail('pro-' + (e.code || 'load-failed')));
    return true;
  }
  fetchChunk(i) {
    const q = this.queue[i]; if (!q) return null;
    const key = `${i}@${this.opts.rate || 1}@${this.voiceId}@${this.opts.havara || 'israeli'}@${this.gov.steps}`;
    if (!this.audio.has(key)) {
      const st = { started: false };
      const p = (async () => {
        while (this.swapping) await this.swapping.catch(() => {});
        if (st.cancelled) throw Object.assign(new Error('replanned'), { code: 'replanned' });
        await getBlue(); st.started = true;
        const t0 = performance.now();
        const call = () => blueCall({ type: 'synth', text: q.text, accents: q.acc, havara: this.opts.havara || 'israeli', voice: this.voiceId, steps: this.gov.steps, final: q.final !== false, cont: ',', speed: this.opts.rate || 1 });
        // a request caught by a Phonikud swap (the worker was terminated under it) is simply sent again after the swap
        let m; for (let a = 0; ; a++) { try { m = await call(); break; } catch (e) { if (e.code !== 'terminated' || a >= 2) throw e; while (this.swapping) await this.swapping.catch(() => {}); await getBlue(); } }
        if (m.suspect) m = (await this.piperFallback(q)) || m; // runtime check failed twice: this one chunk from Piper, same gender
        // RTF from the worker's own synthesis time: wall time would include waiting behind look-ahead chunks in the queue
        m.rtf = ((m.fallback ? null : m.ms) ?? (performance.now() - t0)) / 1000 / Math.max(0.05, m.audio.length / m.sampleRate);
        return m;
      })();
      p.st = st; p.then(r => { p.done = true; p.sec = r.audio.length / r.sampleRate; }, () => { p.done = true; p.sec = 0; }); this.audio.set(key, p);
    }
    return this.audio.get(key);
  }
  async piperFallback(q) {
    try {
      const male = PRO_VOICES.find(v => v.id === this.voiceId)?.gender === 'male', s = await voiceStatus();
      const model = male ? (s.natural ? 'natural' : null) : (s.full ? 'full' : s.int8 ? 'int8' : null);
      if (!model) return null;
      const r = await synthWithPiper(model, q.text, q.acc, this.opts.rate || 1, null, this.opts.havara || 'israeli');
      this.fallbacks++; return { ...r, fallback: 'piper' };
    } catch { return null; }
  }
  bufferedSec(i) { let s = 0; for (const [k, p] of this.audio) if (parseInt(k) > i && p.done) s += p.sec; return s; }
  async speakCurrent() {
    if (this.state !== 'playing') return;
    this.chunkStarted = 0;
    if (this.i >= this.queue.length) { this.finish(); return; }
    const i = this.i, q = this.queue[i], token = this.token = Symbol();
    this.onSegment?.(q.si, q.frac, q);
    let m;
    try { m = await this.fetchChunk(i); } catch (e) { if (this.token === token) { if (await this.skipFailed(q, token)) return; this.fail('pro-' + (e.code || 'synth-failed')); } return; }
    if (this.token !== token || this.state !== 'playing') return;
    const sec = m.audio.length / m.sampleRate; this.gov.observe(m.rtf, sec);
    // look-ahead by time (§4.2): >= 25 s of audio or 4 chunks buffered
    // with Phonikud pending, buffer T + 6 s so a swap (BlueV3 out -> Phonikud -> BlueV3 in) fits without a gap (§4.1.8)
    const want = this.opts.phonikud && !this.phOff && this.queue.some((x, k) => k > i && x.ph === 'todo') ? Math.max(25, swapPlan(this.swapStats || {}).T + 6) : 25;
    const T = want > 25 ? swapPlan(this.swapStats || {}).T : Infinity;
    let ahead = 0; for (let k = 1; k <= 24 && i + k < this.queue.length && (ahead < want || k <= 4); k++) {
      if (ahead >= T && this.queue[i + k].ph === 'todo') break; // enough buffered for a swap: leave the rest for Phonikud
      this.fetchChunk(i + k); ahead += estSec(this.queue[i + k].text, this.opts.rate || 1, this.secPerPh); }
    for (const k of this.audio.keys()) if (parseInt(k) < i - 1) this.audio.delete(k);
    const next = this.queue[i + 1];
    if (next) { const d = this.gov.decide({ paragraph: next.si !== q.si, buffered: this.bufferedSec(i), next: estSec(next.text, this.opts.rate || 1, this.secPerPh) }); if (d === 'warn') this.onNotice?.('ההקראה עלולה להיקטע במכשיר הזה – אפשר "הכן להאזנה".'); }
    if (!m.audio.length) { this.i++; this.speakCurrent(); return; }
    const pad = Math.round((q.gap || 0) * m.sampleRate / (this.opts.rate || 1));
    this.playPcm(m, pad, token);
    this.chunkStarted = performance.now();
    this.maybeSwap(i);
    if (globalThis.__proLog) globalThis.__proLog.push({ text: q.text, kind: q.kind, final: q.final, ipa: m.ipa, ms: m.ms, sec, steps: this.gov.steps, fallback: m.fallback || null });
  }
  async skipFailed(q, token) { const m = await this.piperFallback(q); if (!m || this.token !== token) return false; this.playPcm(m, 0, token); return true; }
  /** Interleaved-serial Phonikud (§4.1.8): at a paragraph boundary, when the buffer holds >= T s, swap BlueV3 out,
   *  run Phonikud on the next block (>= 60 s of audio), swap BlueV3 back. Steps stay at the minimum (Governor serial). */
  async maybeSwap(i) {
    if (!this.opts.phonikud || this.swapping || this.phOff) return;
    if (!this.queue.some((q, k) => k > i + 1 && q.ph === 'todo')) return;
    const plan = swapPlan(this.swapStats || {});
    if (this.bufferedSec(i) < plan.T) return;
    const started = k => [...this.audio.entries()].some(([x, p]) => parseInt(x) === k && p.st?.started !== false);
    this.swapping = (async () => {
      // let the synthesis already running finish (requests made from now on wait for the swap), then pick the block
      await Promise.all([...this.audio.values()].filter(p => !p.done && p.st?.started).map(p => p.catch(() => {})));
      const j = this.queue.findIndex((q, k) => k > this.i + 1 && q.ph === 'todo' && !started(k));
      if (j < 0) return;
      // a swap starts at a paragraph boundary unless the paragraph is long (> 2 T of audio)
      if (this.queue[j - 1]?.si === this.queue[j].si && estSec(this.queue[j].src, 1) <= 2 * plan.T) return;
      const block = []; let audio = 0; for (let k = j; k < this.queue.length && audio < 60; k++) { if (this.queue[k].ph !== 'todo') continue; block.push(k); audio += estSec(this.queue[k].text, 1, this.secPerPh); }
      const entries = [...new Set(block.map(k => this.queue[k].entry))];
      const t0 = performance.now(); terminateBlue(); sentinelWrite('swap-load');
      await new Promise(r => setTimeout(r, 1500)); // settle: let the terminated worker's WASM heap go before the next load
      try {
        const srcs = entries.map(e => this.queue.find(q => q.entry === e).src);
        const sents = srcs.flatMap((s, n) => chunkForPhonikud(s).map(c => ({ n, c })));
        const r = await runPhonikud(sents.map(x => x.c), { threads: Math.min(4, navigator.hardwareConcurrency || 2) });
        const byEntry = entries.map((_, n) => sents.map((x, k) => x.n === n ? r.out[k] : null).filter(x => x != null).join(''));
        entries.forEach((e, n) => this.applyPhonikud(e, byEntry[n], started));
        this.swapStats = { loadMs: r.loadMs, msPer82: r.runMs / Math.max(1, sents.length), settleMs: 1500, blueLoadMs: this.swapStats?.blueLoadMs || 4000 };
        this.swaps = (this.swaps || 0) + 1;
      } catch { this.phOff = true; } // Phonikud failed: the rest stays on voc-lex / rules ("משוער")
      finally { const tb = performance.now(); await getBlue().catch(() => {}); this.swapStats = { ...(this.swapStats || {}), blueLoadMs: performance.now() - tb }; this.lastSwapSec = (performance.now() - t0) / 1000; }
      // exhaustion (§4.1.8 (5)): playback reached text Phonikud has not processed with the buffer < T -> counted; after 2 -> pre-pass mode
      if (this.bufferedSec(this.i) < swapPlan(this.swapStats).T && this.queue[this.i + 1]?.ph === 'todo') { this.exhausted++; if (this.exhausted >= 2) { this.phOff = true; this.onNotice?.('הניקוד המשופר לא מספיק להדביק את ההקראה – אפשר "שפר ניקוד לפני הקראה".'); } }
    })().finally(() => { this.swapping = null; });
  }
  /** merge Phonikud's output into the not-yet-rendered pieces of one entry (priority: edit > source > Phonikud > voc-lex) */
  applyPhonikud(e, pointed, started = k => [...this.audio.keys()].some(x => parseInt(x) === k)) {
    const pieces = this.queue.map((q, k) => [q, k]).filter(([q]) => q.entry === e);
    if (!pieces.length) return;
    const src = pieces[0][0].src, wordsSrc = src.match(/\S+/g) || [], wordsPh = String(pointed).match(/\S+/g) || [];
    const ph = new Map(); if (wordsSrc.length === wordsPh.length) wordsPh.forEach((w, k) => ph.set(k, w.replace(/^[^\u05D0-\u05EA]+|[^\u05D0-\u05EA\u0591-\u05C7]+$/g, '')));
    const ana = analyze(src, { lex: this.opts.lex, phonikud: ph });
    const rendered = pieces.some(([, k]) => k <= this.i || started(k));
    if (rendered) { for (const [q] of pieces) { q.ph = 'done'; q.phSuggest = ana; } return; } // already voiced: shown as a suggestion only
    const parts = splitChunk(ana.text, { opening: Infinity, rate: this.opts.rate || 1 });
    const first = pieces[0][1], base = pieces[0][0];
    this.queue.splice(first, pieces.length, ...parts.map((p, j) => ({ ...base, text: p.text, ana, final: p.final, kind: p.kind, gap: j === parts.length - 1 ? pieces.at(-1)[0].gap : 0, ph: 'done' })));
    for (const [k, p] of [...this.audio.entries()]) if (parseInt(k) >= first) { if (p.st) p.st.cancelled = true; this.audio.delete(k); }
  }
  skip(delta) {
    if (this.shouldRestartCurrent(delta)) { this.replay(); return; }
    const cur = this.queue[this.i]?.si ?? 0, target = Math.max(0, Math.min(this.segCount - 1, cur + delta));
    const k = this.queueIndexFor(target, delta); if (k < 0) return;
    this.i = k; this.gov.reset(); if (this.state === 'playing') this.cut(); this.planOpening(k);
    if (this.state === 'playing') this.speakCurrent(); else this.onSegment?.(this.queue[k].si, this.queue[k].frac, this.queue[k]);
  }
  setRate(r) { this.opts.rate = r; this.gov.reset(); this.planOpening(this.i); if (this.state === 'playing') { this.cut(); this.speakCurrent(); } }
  setPitch(p) { this.opts.pitch = p; } // pitch shifting is for Piper's timbres only; the pro voices are natural recordings
  setGender(g) { const v = PRO_VOICES.find(x => x.gender === (g === 'female' ? 'female' : 'male')); this.setVoice(g === 'female' ? (this.opts.proFemale || v.id) : (this.opts.proMale || v.id)); }
  setVoice(id) { this.voiceId = id; this.gov = new Governor(APPROVED_STEPS[id] || [4], { serial: !!this.opts.phonikud }); if (this.state === 'playing') { this.cut(); this.speakCurrent(); } }
  pause() { super.pause(); clearInterval(this.hb); sentinelClear(); }
  stop(silent) { super.stop(silent); clearInterval(this.hb); sentinelClear(); }
  finish() { clearInterval(this.hb); sentinelClear(); super.finish(); }
}
export { floatToWavBlob };
if (typeof addEventListener === 'function') addEventListener('pagehide', () => sentinelClear());
// a page the OS kills in the background is not a crash: keep the sentinel's visibility current
if (typeof document === 'object') document.addEventListener?.('visibilitychange', () => { try { const s = JSON.parse(localStorage.getItem(SENTINEL_KEY) || 'null'); if (s) sentinelWrite(s.stage); } catch { /* storage blocked */ } });
