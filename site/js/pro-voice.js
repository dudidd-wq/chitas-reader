// Pro read-aloud voice (plan §4.1–§4.2): BlueV3 on the device, analysed text (analyzer.js), optional Phonikud.
// Hidden behind flags.js (pro: hidden) – nothing here runs, downloads or changes behaviour until the reader unlocks it,
// installs the pack and passes the self-test. Files: 'voice-pro-v1' cache only (separate from Piper's 'voice-v1').
import { PiperSpeaker, floatToWavBlob, synthWithPiper, timbreFor, voiceStatus } from './piper.js';
import { PRO_PACK, VOCLEX, PHONIKUD_VOCAB, PHONIKUD_MODEL } from './pro-files.js';
import { VOICE_FILES } from './voice-files.js';
import { analyze, splitChunk, estSec, CUT_KINDS, phonikudInput, alignPhonikud, needsPhonikud, carryPrimary, skel } from './analyzer.js';
import * as AN from './analyzer.js';
import { chunkForPhonikud } from './phonikud-core.js';
import { hasUnresolvedEin } from './pro-guard.js';
import { markFraction } from './tts-live-hl.js';
import { Sha256 } from './pro-sha256.js';
import { Governor, runtimeCheck, sentinelWrite, sentinelClear, sentinelOpen, SENTINEL_KEY, CRASH_KEY, isLowMem, isIOS, isMobile } from './pro-checks.js';

export const PRO_CACHE = 'voice-pro-v1';
/** In-player interleaved-serial Phonikud swaps are disabled: ARM run 47979515537 measured peak renderer RSS 1937-1984 MB
 *  even with 1.5 s settle (single swap 1972 MB, > 1.4 GB cap). Per plan §7.1, serial K9(f) failed and Phonikud runs only
 *  as a pre-pass before BlueV3 loads. Kept unit-tested via opts.serialSwap for a future .ort model. */
export const SERIAL_SWAP = false;
export const PREPASS_MAX_CHARS = 3000;
const unsafePronunciation = code => code === 'divine-text' || code === 'divine-ipa' || code === 'geresh-bare' || code === 'ein-unresolved';
/** 2 male + 2 female (plan §4.4), unique Hebrew display names (never "נועה" – Piper's noa). Choice from G0:
 *  T-ACOUSTIC pilot at 4 steps (daniel 35/40, jonathan 33, noa 32, yael 29) and CER (noa 0.052, yael 0.064). */
export const PRO_VOICES = [
  { id: 'daniel', gender: 'male', name: 'אליהו' }, { id: 'jonathan', gender: 'male', name: 'שמעון' },
  { id: 'yael', gender: 'female', name: 'רחל' }, { id: 'noa', gender: 'female', name: 'שרה' },
];
/** approved flow steps per voice (G0: 4 steps keep CER within +0.005; 6/8 better quality, slower) – minimum first */
export const APPROVED_STEPS = { daniel: [4, 6, 8], jonathan: [4, 6, 8], yael: [4, 6, 8], noa: [4, 6, 8] };
export const RTF_MAX = 1.8;
const abs = u => new URL(u, document.baseURI).href;
const SHARED = ['ort', 'wasm', 'stress'];
export const packBytes = () => Object.values(PRO_PACK).reduce((a, f) => a + f.size, 0) + VOCLEX.size + PHONIKUD_VOCAB.size + SHARED.reduce((a, k) => a + VOICE_FILES[k].size, 0);

/** Can this browser run the pro voice? 64-bit is checked asynchronously in proBitness(). */
export function proSupported() {
  return typeof WebAssembly === 'object' && typeof Worker === 'function' && typeof caches === 'object' && !!(globalThis.AudioContext || globalThis.webkitAudioContext) && typeof BigInt64Array === 'function';
}
export async function proBitness() {
  try { const v = await navigator.userAgentData?.getHighEntropyValues?.(['bitness']); if (v?.bitness) return Number(v.bitness); } catch { /* not exposed */ }
  // a shared memory grown to 256 MB (as the threaded runtime does); a failure under memory pressure is not proof of a
  // 32-bit browser: "unknown" (null), tested again next time – never a permanent "32 סיביות"
  try { const m = new WebAssembly.Memory({ initial: 1, maximum: 4096, shared: typeof SharedArrayBuffer === 'function' }); m.grow(4095); return 64; } catch { return null; }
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
export const STAGING = 'voice-pro-tmp';
/** fetch -> hash while streaming into a staging cache -> verify size and SHA-256 -> copy into the pack cache.
 *  One reader (a TransformStream hashes each chunk on its way to the cache: no tee, no unbounded buffer, no second
 *  in-memory copy of a 308 MB file). The service worker never serves the staging cache, so an unverified file is never
 *  read, and a tab that dies mid-way leaves only a staging entry (deleted on the next install). */
async function fetchVerified(c, url, f, onBytes, signal) {
  const r = await fetch(url, { cache: 'no-store', signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const h = new Sha256(); let n = 0; const tmp = await caches.open(STAGING);
  const headers = { 'Content-Type': mimeOf(url) };
  try {
    if (!r.body) { const b = new Uint8Array(await r.arrayBuffer()); h.update(b); n = b.length; onBytes(n); await tmp.put(url, new Response(b, { headers })); }
    else {
      const hashing = new TransformStream({ transform(chunk, ctl) { h.update(chunk); n += chunk.length; onBytes(chunk.length); ctl.enqueue(chunk); } });
      await tmp.put(url, new Response(r.body.pipeThrough(hashing), { headers }));
    }
    if (n !== f.size || (f.sha256 && h.hex() !== f.sha256)) throw new Error(n !== f.size ? `size mismatch (${n})` : 'checksum mismatch');
    const ok = await tmp.match(url); if (!ok) throw new Error('staging lost');
    await c.put(url, new Response(ok.body, { headers }));
  } finally { await tmp.delete(url).catch(() => {}); }
}
async function storageCheck(need) {
  try { const e = await navigator.storage?.estimate?.(); if (e && e.quota && e.quota - e.usage < need * 1.1) throw Object.assign(new Error('quota'), { code: 'quota' }); } catch (e) { if (e.code === 'quota') throw e; }
}
/** Download (once) the pro pack + voc-lex. Shared ORT files are copied from Piper's cache when present (no second download). */
export async function installPro(onProgress = () => {}, signal) {
  const total = packBytes(); await storageCheck(total); await caches.delete(STAGING).catch(() => {});
  const c = await caches.open(PRO_CACHE), piper = await caches.open('voice-v1'); let done = 0;
  const step = n => { done += n; onProgress(Math.min(done, total), total); };
  for (const k of SHARED) {
    const url = abs(VOICE_FILES[k].url);
    if (await c.match(url)) { step(VOICE_FILES[k].size); continue; }
    // Piper's copy was verified when Piper installed it; re-stored with the module MIME type the import needs
    const m = await piper.match(url); if (m) { await c.put(url, new Response(m.body, { headers: { 'Content-Type': mimeOf(url) } })); step(VOICE_FILES[k].size); continue; }
    await fetchVerified(c, url, { size: VOICE_FILES[k].size, sha256: VOICE_FILES[k].sha256 }, step, signal);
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
export async function removePro() { terminateBlue(); await caches.delete(PRO_CACHE); await caches.delete(STAGING).catch(() => {}); try { localStorage.removeItem(SELFTEST_KEY); } catch { /* blocked */ } }

let lexP = null;
export function loadVoclex() { lexP ??= caches.open(PRO_CACHE).then(c => c.match(abs(VOCLEX.url))).then(r => r ? r.json() : null).catch(() => null); return lexP; }

// ---------------- workers ----------------
let blue = null, blueReady = null, blueThreads = 0, blueIdleTimer, blueInitTimer, blueStallTimer, seq = 0; const pending = new Map();
/** Progress-based worker watchdogs (1.0.262): a hung WASM/pthread worker is terminated instead of freezing the app. */
export const blueTimeouts = { initMs: 45000, stallMs: 30000 };
/** Scheduler stall thresholds (1.0.262): detects a frozen/suspended AudioContext or dropped onended event on mobile. */
export const schedTimeouts = { clockStallMs: 2500, endGraceMs: 3000 };
function clearBlueTimers() { clearTimeout(blueInitTimer); blueInitTimer = null; clearTimeout(blueStallTimer); blueStallTimer = null; }
function armBlueStall() {
  clearTimeout(blueStallTimer); blueStallTimer = null;
  if (!blue || !pending.size || !(blueTimeouts.stallMs > 0)) return;
  blueStallTimer = setTimeout(() => { if (blue && pending.size) terminateBlue('timeout'); }, blueTimeouts.stallMs);
}
// The swap lock (§4.1.8): BlueV3 and Phonikud are never alive together. While a Phonikud pass runs, getBlue() waits
// for it; runPhonikud() terminates BlueV3 before it loads.
let phLock = null;
/** worker crashes in this page (K18): the second one stops the pro voice for the session */
export const workerCrashes = { n: 0 };
const err = (code, message = code) => Object.assign(new Error(message), { code });
export function getBlue(threads = Math.min(selfTestResult()?.threads || 4, threadsNow())) {
  clearTimeout(blueIdleTimer);
  if (phLock) return phLock.then(() => getBlue(threads));
  if (blue && blueThreads === threads) return blueReady;
  terminateBlue(); blueThreads = threads;
  sentinelWrite('blue-load');
  const w = blue = new Worker(new URL('./blue-worker.js', import.meta.url), { type: 'module' });
  blueReady = new Promise((res, rej) => {
    if (blueTimeouts.initMs > 0) {
      blueInitTimer = setTimeout(() => { if (blue === w) { rej(err('timeout', 'blue init timeout')); terminateBlue('timeout'); } }, blueTimeouts.initMs);
    }
    w.onmessage = ({ data: m }) => {
      if (blue !== w) return;
      if (m.type === 'ready') { clearTimeout(blueInitTimer); blueInitTimer = null; sentinelWrite(stageNow()); res(m); }
      else if (m.type === 'error' && m.id == null) { clearTimeout(blueInitTimer); blueInitTimer = null; rej(err(m.code, m.message)); terminateBlue('crashed'); }
      else { const p = pending.get(m.id); if (!p) return; pending.delete(m.id); armBlueStall(); m.type === 'error' ? p.rej(err(m.code, m.message)) : p.res(m); }
    };
    // a worker-level error (out of memory, a WASM abort) is a crash, never mistaken for a swap: recorded (K18), and the
    // pending requests fail with 'crashed' (fetchChunk does not resend those)
    w.onerror = e => { if (blue !== w) return; workerCrashes.n++; recordCrash('pro', 'worker'); rej(err('crashed', e.message || 'worker error')); terminateBlue('crashed'); };
  });
  w.postMessage({ type: 'init', threads });
  return blueReady;
}
/** code: why the worker goes – 'terminated-by-swap' (a Phonikud pass; requests are resent after it), 'crashed',
 *  'timeout' (hung worker), or 'released' (idle / page hidden / delete). */
export function terminateBlue(code = 'released') { clearBlueTimers(); blue?.terminate(); blue = null; blueReady = null; blueThreads = 0; for (const p of pending.values()) p.rej(err(code)); pending.clear(); }
export const blueAlive = () => !!blue;
function blueCall(msg) { const id = ++seq; return new Promise((res, rej) => { if (!blue) { rej(err('released')); return; } pending.set(id, { res, rej }); armBlueStall(); blue.postMessage({ ...msg, id }); }); }
export async function proIPA(text, opts = {}) { await getBlue(); return blueCall({ type: 'ipa', text, ...opts }); }
// the sentinel stage shown by whoever owns the pro workers right now (a playing speaker sets its own)
let stageOwner = null, activePhAbort = null;
const stageNow = () => stageOwner?.stage || 'synth';
function abortPhonikud() { activePhAbort?.abort(); }
function recordCrash(comp, stage) { try { const log = JSON.parse(localStorage.getItem(CRASH_KEY) || '[]'); log.push({ ts: Date.now(), stage, comp }); localStorage.setItem(CRASH_KEY, JSON.stringify(log.slice(-20))); } catch { /* storage blocked */ } }

/** One Phonikud pass in its own worker; the worker is terminated afterwards (WASM memory never shrinks).
 *  Takes the swap lock: BlueV3 is terminated first and cannot load until the pass ends. A watchdog (timeoutMs) and
 *  optional AbortSignal end a hung or cancelled load/run immediately: the worker is terminated and the call fails with
 *  'phonikud-timeout' or 'phonikud-aborted'. Input is stripped of all marks here as well as in the worker (§4.1.2). */
export async function runPhonikud(sentences, { threads = 4, timeoutMs = 120000, keepSentinel = false, onProgress, signal } = {}) {
  if (signal?.aborted) throw err('phonikud-aborted');
  while (phLock) await phLock.catch(() => {});
  if (signal?.aborted) throw err('phonikud-aborted');
  let release; phLock = new Promise(r => { release = r; });
  terminateBlue('terminated-by-swap');
  const w = new Worker(new URL('./phonikud-worker.js', import.meta.url), { type: 'module' });
  const ac = new AbortController(); activePhAbort = ac;
  const onSig = () => ac.abort();
  signal?.addEventListener('abort', onSig, { once: true });
  let timer, rejAbort;
  const dog = new Promise((_, rej) => { timer = setTimeout(() => rej(err('phonikud-timeout')), timeoutMs); });
  const abortP = new Promise((_, rej) => { rejAbort = rej; ac.signal.addEventListener('abort', () => { w.terminate(); rej(err('phonikud-aborted')); }, { once: true }); });
  if (ac.signal.aborted) { w.terminate(); rejAbort(err('phonikud-aborted')); }
  const call = msg => Promise.race([dog, abortP, new Promise((res, rej) => { w.onmessage = ({ data: m }) => m.type === 'error' ? rej(err(m.code, m.message)) : res(m); w.onerror = e => { recordCrash('phonikud', 'worker'); rej(err('phonikud-crashed', e.message || 'phonikud worker')); }; w.postMessage(msg); })]);
  try {
    sentinelWrite('phonikud-load'); if (stageOwner) stageOwner.stage = 'phonikud-load';
    const r = await call({ type: 'init', threads });
    sentinelWrite('phonikud-run'); if (stageOwner) stageOwner.stage = 'phonikud-run';
    const clean = sentences.map(x => String(x).replace(/[\u0591-\u05C7]/g, ''));
    if (!onProgress || clean.length <= 4) {
      const o = await call({ type: 'run', id: 1, sentences: clean });
      onProgress?.(clean.length, clean.length);
      return { out: o.out, loadMs: r.ms, runMs: o.ms };
    }
    const out = []; let runMs = 0, id = 1;
    for (let k = 0; k < clean.length; k += 4) {
      if (ac.signal.aborted) throw err('phonikud-aborted');
      const o = await call({ type: 'run', id: id++, sentences: clean.slice(k, k + 4) });
      out.push(...o.out); runMs += o.ms || 0;
      onProgress(Math.min(clean.length, k + 4), clean.length);
    }
    return { out, loadMs: r.ms, runMs };
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onSig); if (activePhAbort === ac) activePhAbort = null; w.terminate(); if (!keepSentinel) sentinelClear(); phLock = null; release(); }
}

// ---------------- self-test (§4.2) ----------------
export const SELFTEST_KEY = 'pro-selftest';
let selfTesting = false;
export function selfTestResult() { try { return JSON.parse(localStorage.getItem(SELFTEST_KEY) || 'null'); } catch { return null; } }
const TEST_SHORT = 'לֹא תַעֲשֶׂה לְךָ פֶסֶל וְכָל תְּמוּנָה.';
const TEST_LONG = 'וְהָאָרֶץ הָיְתָה תֹהוּ וָבֹהוּ, וְחֹשֶׁךְ עַל פְּנֵי תְהוֹם, וְרוּחַ אֱלֹהִים מְרַחֶפֶת עַל פְּנֵי הַמָּיִם. וַיֹּאמֶר אֱלֹהִים יְהִי אוֹר, וַיְהִי אוֹר.';
/** WASM threads tried: 2 and min(4, cores) under COI (the fastest wins – small cores can slow a synchronised pool), else 1.
 *  RTF warm on two lengths, judged by the slower; pass = RTF <= 0.8 at the minimum approved steps. */
export const PACK_VERSION = 'v3.0.1-q1';
export async function runSelfTest(onStep = () => {}) {
  if (stageOwner?.state === 'playing' || phLock) throw err('playing', 'עצור את ההקראה לפני הבדיקה העצמית');
  const coi = globalThis.crossOriginIsolated === true, hc = navigator.hardwareConcurrency || 2;
  const cands = coi ? [...new Set([2, Math.min(4, hc)])] : [1];
  const res = { ts: Date.now(), coi, pack: PACK_VERSION, bitness: await proBitness(), tried: [] };
  if (res.bitness === 32) { res.ok = false; res.reason = '32bit'; try { localStorage.setItem(SELFTEST_KEY, JSON.stringify(res)); } catch { /* blocked */ } return res; }
  selfTesting = true;
  try { return await selfTestRuns(res, cands, onStep); } finally { selfTesting = false; if (!stageOwner) { sentinelClear(); terminateBlue('released'); } }
}
async function selfTestRuns(res, cands, onStep) {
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
  try { localStorage.setItem(SELFTEST_KEY, JSON.stringify(res)); } catch { /* blocked */ }
  return res;
}
/** threads this page can give the worker now */
export const threadsNow = () => (globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer === 'function' ? Math.min(4, navigator.hardwareConcurrency || 2) : 1);
/** Is a stored self-test still this device's verdict? Only if it was measured in the same isolation state with no more
 *  threads than exist now, for the same pack. After the coi kill switch, or a lost marker, the voice is tested again
 *  (a 4-thread pass would otherwise run on 1 thread with constant gaps). */
export function selfTestValid(t, { coi = globalThis.crossOriginIsolated === true, threads = threadsNow() } = {}) {
  if (!t) return false;
  if (t.pack && t.pack !== PACK_VERSION) return false;
  if (!!t.coi !== coi) return false;
  if (t.ok && (t.threads || 1) > threads) return false;
  return true;
}
/** Is the pro voice usable here now (installed, self-test passed, not disabled by two crashes in 24 h)? */
export async function proReady() {
  if (!proSupported()) return { ok: false, reason: 'unsupported' };
  const crash = sentinelOpen(); if (crash.proDisabled) return { ok: false, reason: 'crashes' };
  const st = await proStatus(); if (!st.pack) return { ok: false, reason: 'not-installed' };
  if (workerCrashes.n >= 2) return { ok: false, reason: 'crashes' };
  const t = selfTestResult();
  if (!selfTestValid(t)) return { ok: false, reason: 'no-selftest' };
  if (!t.ok && !(t.reason === 'slow' && typeof t.rtf === 'number' && t.rtf <= RTF_MAX)) return { ok: false, reason: t.reason || 'slow' };
  return { ok: true, phonikud: st.phonikud && !crash.phonikudDisabled && !isLowMem() };
}

// ---------------- the speaker ----------------
/** Wait for WASM memory to settle after worker termination (§4.1.8 (3)): polls measureUserAgentSpecificMemory
 *  when available (COI Chrome) until memory drops or maxMs elapses, otherwise waits maxMs. */
async function settleMemory(maxMs = 1500) {
  if (maxMs <= 0) return;
  const measure = globalThis.performance?.measureUserAgentSpecificMemory;
  if (typeof measure !== 'function') { await new Promise(r => setTimeout(r, maxMs)); return; }
  const end = performance.now() + maxMs; let prev = Infinity;
  while (performance.now() < end) {
    try { const m = await measure.call(performance); if (m?.bytes <= prev && prev < Infinity) return; prev = m?.bytes ?? prev; } catch { break; }
    const left = end - performance.now(); if (left <= 0) break;
    await new Promise(r => setTimeout(r, Math.min(250, left)));
  }
}
/** Interleaved-serial / pre-pass Phonikud parameters (§4.1.8): T = measured swap cost + 3 s; scaled by measured threads. */
export function swapPlan({ loadMs = 2500, msPer82, blueLoadMs = 2500, settleMs = 1500, threads } = {}, blockChars = 900) {
  const th = Math.max(1, Math.min(4, threads || threadsNow()));
  const per82 = msPer82 ?? Math.round(600 * (4 / th));
  const runMs = Math.ceil(blockChars / 80) * per82, costSec = (loadMs + runMs + settleMs + blueLoadMs) / 1000;
  return { T: costSec + 3, costSec, prepassSec: (loadMs + runMs) / 1000 };
}
/** cycle feasibility (§4.1.8 (4)): D = (swap time + BlueV3 synthesis of the block) / the block's audio. > 0.85: the swap
 *  cannot keep ahead of playback – switch to pre-pass mode (Phonikud off for this reading, with a notice). */
export const cycleD = ({ swapSec, blockAudioSec, rtf }) => (swapSec + (rtf || 0) * blockAudioSec) / Math.max(1, blockAudioSec);
const hebWordsNeedingNiqqud = t => (String(t).match(/[\u05D0-\u05EA][\u05D0-\u05EA\u0591-\u05C7"״׳']*/g) || []).filter(needsPhonikud);
const WORD_CORE = /^[^\u05D0-\u05EA]+|[^\u05D0-\u05EA\u0591-\u05C7"״׳']+$/g;
/** Re-point the Hebrew words of one piece from a new analysis of its entry. The pieces of an entry hold, in order, exactly
 *  the analysis' words (pieces are cut from ana.text), so a running word index maps piece words to analysis words.
 *  Only words the new analysis took from Phonikud change. Returns {text, next}. */
export function repointPiece(text, words, from) {
  let k = from;
  const out = String(text).split(/(\s+)/).map(tok => {
    if (!/[\u05D0-\u05EA]/.test(tok)) return tok;
    const core = tok.replace(WORD_CORE, ''), w = words[k];
    if (!w || skel(core) !== skel(w.niq)) { k++; return tok; }
    k++; return w.src === 'phonikud' ? tok.replace(core, w.niq) : tok;
  }).join('');
  return { text: out, next: k };
}

// ---------------- 1.0.272 (Track C): continuous gapless flow ----------------
/** pause hierarchy fallback, identical to analyzer.js PAUSE_MS (Track B contract v1); used only while
 *  analyzer.pauseMsFor does not exist */
export const PAUSE_MS_FALLBACK = Object.freeze({
  tech: 30, weak: 90, aside: 120, comma: 150, dash: 190, colonQuote: 200, colon: 225, etnachta: 240,
  semicolon: 270, ellipsis: 330, exclamation: 370, period: 380, question: 410, verse: 460, paragraph: 650, heading: 750 });
const BRK_OF_FALLBACK = { tech: 0, weak: 1, aside: 2, comma: 2, dash: 2, colonQuote: 3, colon: 3, etnachta: 3, semicolon: 3, ellipsis: 3, exclamation: 4, period: 4, question: 4, verse: 4, paragraph: 5, heading: 6 };
export function pauseMs(b, { rate = 1, scale = 1 } = {}) {
  if (typeof AN.pauseMsFor === 'function') return AN.pauseMsFor(b, { rate, scale });
  const base = PAUSE_MS_FALLBACK[b?.endPunct] ?? (b?.brk >= 4 ? PAUSE_MS_FALLBACK.period : PAUSE_MS_FALLBACK.tech);
  if (!(scale > 0)) return 0;
  const r = Math.max(0.25, Number(rate) || 1), t = base * scale / Math.pow(r, 0.6);
  return (b?.brk ?? BRK_OF_FALLBACK[b?.endPunct] ?? 0) >= 4 ? Math.max(t, 0.6 * base * scale) : t;
}
/** lead quiet assumed at the head of the next chunk (trimEdges' default lead margin) */
export const LEAD_ASSUMED = 0.012;
const fin = (v, d = 0) => (Number.isFinite(v) ? v : d);
/** the silence of one join: target pause = kept tail quiet + pad + kept lead quiet (all ms). An overlap (crossfade inside
 *  verified silence) only with overlapOk, when the kept quiet alone is longer than the target. */
export function planJoin({ targetMs, tailQuietMs, leadQuietMs, overlapOk = false, maxOverlapMs = 6 } = {}) {
  const T = Math.max(0, fin(targetMs)), tq = Math.max(0, fin(tailQuietMs)), lq = Math.max(0, fin(leadQuietMs));
  const padMs = Math.max(0, T - tq - lq);
  const overlapMs = overlapOk && T < tq + lq ? Math.min(Math.max(0, fin(maxOverlapMs)), tq + lq - T) : 0;
  return { padMs, overlapMs, expectedSilenceMs: tq + lq + padMs - overlapMs };
}
/** start time of the next scheduled chunk on the audio clock: exactly nextAt when it is still ahead by minLead, else
 *  now + minLead (late; never earlier than nextAt). */
export function nextStartAt(nextAt, now, { minLead = 0.005 } = {}) {
  if (nextAt == null) return now;
  return nextAt >= now + minLead ? nextAt : now + minLead;
}
/** split point (index of the first word of half B) for a suspect chunk: near the middle, only where AN.boundaryOK allows
 *  a cut (never inside a negation, a Divine Name or a construct), preferring the strongest boundary within ±2 words.
 *  -1: no legal split. */
export function safeSplitIndex(words) {
  const ws = (words || []).filter(Boolean), n = ws.length; if (n < 2) return -1;
  const ok = h => { try { return typeof AN.boundaryOK !== 'function' || AN.boundaryOK(ws, h - 1); } catch { return false; } };
  const brkAt = h => {
    if (typeof AN.boundaryOf === 'function') { try { const b = AN.boundaryOf(ws.slice(0, h).join(' '), ws.slice(h).join(' ')); if (Number.isFinite(b?.brk)) return b.brk; } catch { /* contract not met: punctuation below */ } }
    const w = ws[h - 1]; return /[.!?׃]["״”')\]]*$/.test(w) ? 4 : /[;:]$/.test(w) ? 3 : /[,—–-]$/.test(w) ? 2 : 0;
  };
  const mid = Math.floor(n / 2); let best = -1, bestBrk = -1, bestD = Infinity;
  for (let h = Math.max(1, mid - 2); h <= Math.min(n - 1, mid + 2); h++) {
    if (!ok(h)) continue;
    const b = brkAt(h), d = Math.abs(h - mid);
    if (b > bestBrk || (b === bestBrk && d < bestD)) { best = h; bestBrk = b; bestD = d; }
  }
  if (best > 0) return best;
  for (let d = 3; d < n; d++) for (const h of [mid - d, mid + d]) if (h >= 1 && h <= n - 1 && ok(h)) return h;
  return -1;
}
const pctl = (arr, p) => { if (!arr.length) return 0; const s = Float64Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))]; };
/** Edge analysis of one rendered chunk (linear in time): 5 ms frames, 2.5 ms hop, RMS (DC removed) and first-difference
 *  RMS (fricative noise). Per-edge noise floor = 15th percentile of the outer 120 ms when a stable quiet run exists.
 *  Speech core: 2 frames above hi; scanned outward until >= 25 ms below lo and below the dRms floor, keeping a weak
 *  continuous segment / burst up to 45 ms from the core and fricative noise (dRms > 2.5·dNoise) up to 120 ms.
 *  Returns sample positions; an edge reached by speech, or a low-confidence analysis, is not to be cut. */
export function analyzeEdges(audio, sr, { floor = 0.003 } = {}) {
  const n = audio?.length || 0, none = { activeStart: 0, activeEnd: n, noise: 0, confidence: 0, leadOk: false, tailOk: false };
  if (!n || !(sr > 0)) return none;
  const S1 = new Float64Array(n + 1), S2 = new Float64Array(n + 1), D2 = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const v = audio[i]; if (!Number.isFinite(v)) return { ...none, invalid: true };
    const d = i ? v - audio[i - 1] : 0; S1[i + 1] = S1[i] + v; S2[i + 1] = S2[i] + v * v; D2[i + 1] = D2[i] + d * d;
  }
  const mu = S1[n] / n, fl = Math.max(1, Math.round(sr * 0.005)), hop = Math.max(1, Math.round(sr * 0.0025));
  const F = n <= fl ? 1 : Math.floor((n - fl) / hop) + 1, rms = new Float64Array(F), drms = new Float64Array(F);
  for (let f = 0; f < F; f++) {
    const a = f * hop, b = Math.min(n, a + fl), L = b - a, s1 = S1[b] - S1[a];
    rms[f] = Math.sqrt(Math.max(0, (S2[b] - S2[a] - 2 * mu * s1 + L * mu * mu) / L));
    drms[f] = Math.sqrt(Math.max(0, (D2[b] - D2[a]) / L));
  }
  const W = Math.max(1, Math.min(F, Math.round(0.12 * sr / hop))), runMin = Math.max(1, Math.round(0.025 * sr / hop));
  const p95 = pctl(Array.from(rms), 0.95);
  // a quiet run is quiet relative to the chunk (<= -20 dB re P95): speech filling the outer 120 ms is not a noise floor
  const edgeNoise = (f0, f1) => {
    const r = Array.from(rms.subarray(f0, f1)), d = Array.from(drms.subarray(f0, f1)), nz = pctl(r, 0.15), dz = pctl(d, 0.15);
    if (!(nz <= 0.1 * p95)) return null;
    const lim = Math.max(1.5 * nz, nz + 5e-4); let run = 0, best = 0;
    for (const x of r) { run = x <= lim ? run + 1 : 0; if (run > best) best = run; }
    return best >= runMin ? { noise: nz, dNoise: dz } : null;
  };
  const nl = edgeNoise(0, W), nt = edgeNoise(F - W, F);
  const thr = e => {
    const noise = e?.noise ?? 0, dNoise = e?.dNoise ?? 0;
    const hi = Math.max(floor, 3 * noise, 0.015 * p95), lo = Math.min(hi, Math.max(0.001, 1.6 * noise, 0.3 * hi));
    return { hi, lo, dLo: Math.max(6e-4, 1.6 * dNoise), dKeep: Math.max(1.2e-3, 2.5 * dNoise) };
  };
  const TL = thr(nl ?? nt), TT = thr(nt ?? nl);
  let c0 = -1; for (let f = 0; f < F; f++) if (rms[f] > TL.hi && (f + 1 >= F || rms[f + 1] > TL.hi)) { c0 = f; break; }
  let c1 = -1; for (let f = F - 1; f >= 0; f--) if (rms[f] > TT.hi && (f === 0 || rms[f - 1] > TT.hi)) { c1 = f; break; }
  const noise = Math.max(nl?.noise ?? 0, nt?.noise ?? 0);
  if (c0 < 0 || c1 < 0 || c1 < c0) return { ...none, noise };
  const snrDb = 20 * Math.log10(p95 / Math.max(noise, 1e-4)), confidence = Math.max(0, Math.min(1, (snrDb - 10) / 20));
  const weakF = Math.round(0.045 * sr / hop), fricF = Math.round(0.12 * sr / hop);
  // scan from the core towards one edge; returns the last active frame, or -1 when no 25 ms quiet run was confirmed
  const scan = (from, step, T) => {
    let last = from, quiet = 0;
    for (let f = from + step; f >= 0 && f < F; f += step) {
      const dist = Math.abs(f - from);
      const active = rms[f] > T.hi || (rms[f] >= T.lo && dist <= weakF) || (drms[f] > T.dKeep && dist <= fricF);
      if (active) { last = f; quiet = 0; continue; }
      if (rms[f] < T.lo && drms[f] < T.dLo) { if (++quiet >= runMin) return last; } else quiet = 0;
    }
    return -1;
  };
  const a = scan(c0, -1, TL), b = scan(c1, 1, TT), conf = confidence >= 0.3;
  const leadOk = conf && a >= 0 && a > 0, tailOk = conf && b >= 0 && b < F - 1;
  return { activeStart: leadOk ? a * hop : 0, activeEnd: tailOk ? Math.min(n, b * hop + fl) : n, noise, confidence, leadOk, tailOk, confident: conf };
}
/** the 1.0.261 algorithm (relative threshold, 4 ms linear fade): kept bit for bit for callers that pass `rel` */
function trimSilenceLegacy(audio, sampleRate, { lead = 0.008, tail = 0.02, rel = 0.02, floor = 0.003 } = {}) {
  const n = audio?.length || 0; if (!n || !sampleRate) return audio;
  const win = Math.max(1, Math.round(sampleRate * 0.005)), frames = [];
  for (let s = 0; s < n; s += win) { let e = 0; const end = Math.min(n, s + win); for (let j = s; j < end; j++) e += audio[j] * audio[j]; frames.push(Math.sqrt(e / (end - s))); }
  const peak = Math.max(...frames); if (!(peak > 0)) return audio;
  const th = Math.max(floor, peak * rel);
  let a = 0; while (a < frames.length && frames[a] < th) a++;
  if (a >= frames.length) return audio; // nothing above the threshold: leave as it is
  let b = frames.length - 1; while (b > a && frames[b] < th) b--;
  const start = Math.max(0, a * win - Math.round(lead * sampleRate));
  const end = Math.min(n, (b + 1) * win + Math.round(tail * sampleRate));
  if (start === 0 && end === n) return audio;
  const out = audio.slice(start, end), fade = Math.min(Math.round(sampleRate * 0.004), out.length >> 1);
  // edges that were cut inside the margin fade quickly, so a cut never clicks
  if (start > 0) for (let k = 0; k < fade; k++) out[k] *= k / fade;
  if (end < n) for (let k = 0; k < fade; k++) out[out.length - 1 - k] *= k / fade;
  return out;
}
const rcos = (k, L) => 0.5 - 0.5 * Math.cos(Math.PI * k / L); // raised cosine, rcos(0) = 0
/** 1.0.272 edge trim. Keeps `lead` s before the speech onset and `tail` s after its release (final: a sentence end keeps
 *  75 ms, a continuation 45 ms); a cut edge gets a raised-cosine fade (<= 12 ms, inside the kept quiet margin, the edge
 *  sample exactly 0). fadeInMs/fadeOutMs (soft seams) override the fade length and, when speech reaches that edge,
 *  apply at most 3 ms there. Returns how much quiet was kept on each side (s) for the join planner. */
export function trimEdges(audio, sampleRate, opts = {}) {
  const n = audio?.length || 0, sr = sampleRate;
  if (!n || !sr) return { audio, leadQuietSec: undefined, tailQuietSec: undefined, activeStart: 0, activeEnd: n };
  if (opts.rel !== undefined) {
    const out = trimSilenceLegacy(audio, sr, opts);
    return { audio: out, leadQuietSec: undefined, tailQuietSec: undefined, activeStart: 0, activeEnd: out.length };
  }
  const { final = false, edges, floor = 0.003, fadeInMs, fadeOutMs } = opts;
  const lead = opts.lead ?? 0.012, tail = opts.tail ?? (final ? 0.075 : 0.045);
  const e = edges || analyzeEdges(audio, sr, { floor });
  const start = e.leadOk ? Math.max(0, e.activeStart - Math.round(lead * sr)) : 0;
  const end = e.tailOk ? Math.min(n, e.activeEnd + Math.round(tail * sr)) : n;
  // quiet kept at each side: the margin when cut; 0 when speech (or unconfirmed sound) reaches an edge; unknown otherwise
  const leadQ = e.leadOk ? e.activeStart - start : (e.confident ? 0 : undefined);
  const tailQ = e.tailOk ? end - e.activeEnd : (e.confident ? 0 : undefined);
  const res = { leadQuietSec: leadQ == null ? undefined : leadQ / sr, tailQuietSec: tailQ == null ? undefined : tailQ / sr, activeStart: e.activeStart - start, activeEnd: e.activeEnd - start };
  const cutL = start > 0, cutT = end < n;
  const wantIn = fadeInMs != null ? Math.round(fadeInMs / 1000 * sr) : 0, wantOut = fadeOutMs != null ? Math.round(fadeOutMs / 1000 * sr) : 0;
  if (!cutL && !cutT && !wantIn && !wantOut) return { ...res, audio };
  const out = cutL || cutT ? audio.slice(start, end) : audio.slice(), len = out.length, maxF = Math.round(0.012 * sr), edgeF = Math.round(0.003 * sr);
  const fadeLen = (cut, quiet, want) => {
    if (cut) return Math.min(want || maxF, Math.max(0, quiet));
    return want ? Math.min(want, edgeF) : 0; // speech reaches this edge (or it is unknown): at most 3 ms
  };
  const fi = Math.min(len >> 1, fadeLen(cutL, leadQ ?? 0, wantIn)), fo = Math.min(len >> 1, fadeLen(cutT, tailQ ?? 0, wantOut));
  for (let k = 0; k < fi; k++) out[k] *= rcos(k, fi);
  for (let k = 0; k < fo; k++) out[len - 1 - k] *= rcos(k, fo);
  return { ...res, audio: out };
}
/** 1.0.261: every BlueV3 chunk carries ~0.1-0.2 s of leading silence and ~0.06-0.45 s of trailing silence. Played one
 *  chunk after another, that silence (plus the hand-off) was heard as a hiccup at every chunk boundary, also in the
 *  middle of a sentence split by the opening planner. Trim the edges to a short margin (8 ms in, 20 ms out – soft
 *  onsets and releases kept) before the chunk is played; the intended pauses stay in the appended gap (q.gap).
 *  1.0.272: edge analysis (trimEdges / analyzeEdges): 12 ms in, 45 ms out (75 ms at a sentence end). Returns the same
 *  object when nothing is cut. Passing `rel` selects the 1.0.261 algorithm unchanged. */
export function trimSilence(audio, sampleRate, opts = {}) {
  const n = audio?.length || 0; if (!n || !sampleRate) return audio;
  return trimEdges(audio, sampleRate, opts).audio;
}
/** 1.0.264: compress overly long internal silences (> 0.65 s) down to a natural pause (0.22 s) in the SAME pro voice
 *  with smooth 8 ms crossfades, salvaging chunks that would otherwise trigger a mid-reading Piper voice switch. */
export function compressInternalSilence(audio, sampleRate, { maxSilence = 0.65, targetSilence = 0.22, floor = 0.003 } = {}) {
  const n = audio?.length || 0; if (!n || !sampleRate) return audio;
  const win = Math.max(1, Math.round(sampleRate * 0.02));
  const margin = Math.round(sampleRate * 0.1);
  if (n <= margin * 2 + win) return audio;
  const maxS = Math.round(maxSilence * sampleRate), tgtS = Math.round(targetSilence * sampleRate);
  const fade = Math.min(Math.round(sampleRate * 0.008), tgtS >> 1);
  const cuts = [];
  let runStart = -1, lastI = margin;
  for (let i = margin; i + win <= n - margin; i += win) {
    lastI = i + win;
    let e = 0; for (let j = i; j < i + win; j++) e += audio[j] * audio[j];
    const silent = Math.sqrt(e / win) < floor;
    if (silent && runStart < 0) runStart = i;
    else if (!silent && runStart >= 0) {
      if (i - runStart > maxS) cuts.push([runStart, i]);
      runStart = -1;
    }
  }
  if (runStart >= 0 && lastI - runStart > maxS) cuts.push([runStart, lastI]);
  if (!cuts.length) return audio;
  let total = 0, pos = 0;
  for (const [a, b] of cuts) { total += (a - pos) + tgtS; pos = b; }
  total += n - pos;
  const out = new Float32Array(total);
  let w = 0; pos = 0;
  for (const [a, b] of cuts) {
    const segLen = a - pos;
    out.set(audio.subarray(pos, a), w);
    // keep 8 ms of the silent run's own tail/head faded so real speech onsets after b are never eroded
    const pre = Math.min(fade, b - a);
    for (let k = 0; k < pre; k++) out[w + segLen + k] = audio[a + k] * (1 - k / pre);
    w += segLen + tgtS;
    const post = Math.min(fade, b - a);
    for (let k = 0; k < post; k++) out[w - post + k] = audio[b - post + k] * (k / post);
    pos = b;
  }
  if (pos < n) out.set(audio.subarray(pos), w);
  return out;
}
/** 1.0.264: gentle per-chunk voiced-RMS loudness leveling so consecutive BlueV3 chunks flow at a steady volume
 *  instead of jumping 3–4 dB between adjacent sentences. Soft limiter prevents clipping.
 *  1.0.272 (C-4): with prevGain (the gain of the chunk played just before, same sentence/paragraph) the gain moves at
 *  most ±maxStepDb from it, ramped linearly in dB over the first rampMs. Without prevGain: exactly as before. */
export function levelWithGain(audio, sampleRate, { targetRms = 0.265, minGain = 0.78, maxGain = 1.4, prevGain, maxStepDb = 1.5, rampMs = 40 } = {}) {
  const n = audio?.length || 0; if (!n || !sampleRate) return { audio, gain: 1 };
  const chain = Number.isFinite(prevGain) && prevGain > 0;
  const win = Math.max(1, Math.round(sampleRate * 0.02));
  let sumSq = 0, voiced = 0;
  for (let i = 0; i + win <= n; i += win) {
    let e = 0; for (let j = i; j < i + win; j++) e += audio[j] * audio[j];
    const r = Math.sqrt(e / win);
    if (r >= 0.015) { sumSq += e; voiced += win; }
  }
  if (!voiced && !chain) return { audio, gain: 1 };
  let g = voiced ? Math.max(minGain, Math.min(maxGain, targetRms / Math.max(Math.sqrt(sumSq / voiced), 1e-4))) : prevGain;
  if (!chain) { if (Math.abs(g - 1) < 0.04) return { audio, gain: 1 }; }
  else {
    const step = Math.pow(10, Math.abs(maxStepDb) / 20);
    g = Math.max(prevGain / step, Math.min(prevGain * step, g));
    if (g === 1 && prevGain === 1) return { audio, gain: 1 };
  }
  const out = new Float32Array(n), ramp = chain ? Math.min(n, Math.max(0, Math.round(rampMs / 1000 * sampleRate))) : 0;
  const d0 = chain ? 20 * Math.log10(prevGain) : 0, d1 = 20 * Math.log10(g);
  for (let i = 0; i < n; i++) {
    const gi = i < ramp ? Math.pow(10, (d0 + (d1 - d0) * i / ramp) / 20) : g;
    let v = audio[i] * gi;
    if (Math.abs(v) > 0.8) v = Math.sign(v) * (0.8 + 0.2 * Math.tanh((Math.abs(v) - 0.8) / 0.2));
    out[i] = v;
  }
  return { audio: out, gain: g };
}
export function levelLoudness(audio, sampleRate, opts) { return levelWithGain(audio, sampleRate, opts).audio; }
// 1.0.272: trim once per message (trimEdges; final pieces keep a longer release). Leveling is deferred to play order
// (levelForPlay), so the gain can follow the chunk played just before. Results already leveled (suspectChunk) stay.
const trimmed = m => {
  if (m && m.audio?.length && !m.edgeTrimmed) {
    const t = trimEdges(m.audio, m.sampleRate, { final: m.final !== false, fadeInMs: m.softIn ? 6 : undefined, fadeOutMs: m.softOut ? 10 : undefined });
    m.audio = t.audio; m.leadQuietSec = t.leadQuietSec; m.tailQuietSec = t.tailQuietSec; m.edgeTrimmed = true;
    if (!m.leveled) m.levelPending = true;
  }
  return m;
};
/** phones: the pro voice plays through one <audio> element (screen-off / lock screen keep playing). A MediaStream from
 *  Web Audio fed into that element keeps this, and lets chunks be scheduled sample-exactly one after another. */
export const streamPlaybackSupported = () => typeof HTMLMediaElement === 'function' && 'srcObject' in HTMLMediaElement.prototype && typeof AudioContext === 'function' && typeof AudioContext.prototype.createMediaStreamDestination === 'function';

export class ProSpeaker extends PiperSpeaker {
  get isPro() { return true; }
  /** opts: Piper opts + proVoice (id), proMale/proFemale, lex (voc-lex), phonikud (bool: allowed and installed) */
  load(segments, opts, meta) {
    super.load(segments, opts, meta);
    this.voiceId = opts.proVoice || 'daniel';
    this.useSerialSwap = opts.serialSwap ?? SERIAL_SWAP;
    const wantPh = !!opts.phonikud && (!!opts.phonikudPrepass || this.useSerialSwap);
    this.gov = new Governor(APPROVED_STEPS[this.voiceId] || [4], { serial: this.useSerialSwap && !!opts.phonikud });
    const st = selfTestResult(); this.secPerPh = st?.secPerPh || undefined;
    this.rtfShort = st?.tried?.find(x => x.threads === st.threads)?.rtfShort || st?.rtf || 0.45;
    this.fallbacks = 0; this.estimated = 0; this.exhausted = 0; this.guarded = 0; this.swaps = 0; this.unknownIpa = 0;
    this.stage = 'synth'; this.played = -1; this.prepassDone = false; this.crashRetried = new Set();
    // analysis (layer A) of every entry: niqqud source per word, punctuation for synthesis, then LONG_CLAUSE cuts
    const out = [];
    this.queue.forEach((q, k) => {
      const ana = analyze(q.text, { lex: opts.lex, edits: opts.edits });
      this.estimated += ana.words.filter(w => w.estimated).length;
      const needPh = wantPh && hebWordsNeedingNiqqud(q.text).length > 0;
      const isLastInSeg = k === this.queue.length - 1 || this.queue[k + 1].si !== q.si;
      const endsSentence = /[.!?׃:;]["״”')\]]*$/.test(q.text.trim());
      const forcedCut = !isLastInSeg && !endsSentence;
      const pieces = splitChunk(ana.text, { opening: Infinity, rate: opts.rate || 1, heading: !!q.heading });
      let wi = 0;
      pieces.forEach((p, j) => {
        const isLast = j === pieces.length - 1;
        const n = (p.text.match(/\S+/g) || []).filter(t => /[\u05D0-\u05EA]/.test(t)).length;
        out.push({ ...q, text: p.text, acc: pieceAcc(q.acc, p.text), src: q.text, ana, w0: wi, final: isLast && forcedCut ? false : p.final, kind: p.kind, frac: q.frac + (j ? 1e-6 * j : 0), gap: isLast ? (forcedCut ? 0 : q.gap) : 0, entry: k, ph: needPh ? 'todo' : 'none', replanned: false, ...(isLast ? {} : boundaryFields(p)), ...pieceMarks(q, wi, n, p.text) });
        wi += n;
      });
    });
    this.queue = out; this.planOpening(0);
  }
  /** opening planner (§4.2): phrase cuts (PHRASE_OPEN / RAMP via chooseCut) for the first 30 s after play/skip/setRate */
  planOpening(i) {
    let acc = 0, changed = false; const rate = this.opts.rate || 1;
    // C-8 (1.0.272): a fast device opens with a longer first piece
    const firstTarget = this.rtfShort > 0 && this.rtfShort <= 0.35 ? 3.5 : Math.max(1.2, Math.min(3, (1.3 - 0.1) / Math.max(0.25, this.rtfShort || 0.45)));
    for (let k = i; k < this.queue.length && acc < 8; ) {
      const q = this.queue[k];
      if (q.replanned || q.kind === CUT_KINDS.HEADING) { acc += estSec(q.text, rate); k++; continue; }
      const pieces = splitChunk(q.text, { opening: acc, target: acc === 0 ? firstTarget : 12, rate, secPerPh: this.secPerPh });
      let wi = q.w0 || 0;
      const repl = pieces.map((p, j) => {
        const nw = (p.text.match(/\S+/g) || []).filter(t => /[\u05D0-\u05EA]/.test(t)).length;
        const r = { ...q, text: p.text, acc: pieceAcc(q.acc, p.text), w0: wi, final: j < pieces.length - 1 ? p.final : q.final, kind: p.kind, gap: j === pieces.length - 1 ? q.gap : 0, replanned: true, ...(j < pieces.length - 1 ? boundaryFields(p) : {}), ...pieceMarks(q, wi - (q.w0 || 0), nw, p.text) };
        wi += nw; return r;
      });
      this.queue.splice(k, 1, ...repl); changed = changed || repl.length > 1;
      acc += repl.reduce((a, p) => a + estSec(p.text, rate), 0); k += repl.length;
    }
    // queue indices moved: every buffered chunk is dropped (the audio map is keyed by index); a running request is
    // cancelled so it is never played for the wrong index
    if (changed) this.dropAudio(-1);
  }
  dropAudio(from) { for (const [k, p] of this.audio || []) if (parseInt(k) > from) { if (p.st) p.st.cancelled = true; this.audio.delete(k); } }
  startAt(segIndex = 0, queueIndex) {
    if (Number.isInteger(queueIndex) && queueIndex >= 0 && queueIndex < this.queue.length) this.i = queueIndex;
    else { const k = this.queue.findIndex(q => q.si >= segIndex); this.i = k < 0 ? 0 : k; }
    this.planOpening(this.i); this.played = this.i - 1; this.lastLevel = null; this.play();
  }
  usesForegroundAudio() { return isMobile() || !!this.opts.lockscreen && isIOS(); } // (3ב) <audio> for the pro voice on every phone
  play() {
    if (!this.queue.length) return false;
    if (this.state === 'playing') return true;
    if (workerCrashes.n >= 2) { this.fail('pro-crashed'); return false; }
    this.ctxRecoveries = 0;
    const start = this.starting = this.token = Symbol();
    this.state = 'playing';
    if (this.usesScheduler()) this.ctx();
    if (this.usesForegroundAudio()) {
      this.ensureAudioEl();
      if (this.usesScheduler()) this.streamOut();
    }
    this.onState?.('playing'); this.mediaSession(true); this.gov.reset(); this.prebufferPending = true;
    this.played = Math.min(this.played, this.i - 1); clearTimeout(blueIdleTimer); stageOwner = this;
    // the heartbeat writes this speaker's current stage (a swap's 'phonikud-run' is never overwritten with 'synth')
    clearInterval(this.hb); this.hb = setInterval(() => sentinelWrite(this.stage), 5000); this.hb.unref?.();
    // never load BlueV3 while a Phonikud pass is alive (getBlue waits on the swap lock; play waits on pre-pass/swap too)
    (async () => {
      while (this.swapping) await this.swapping.catch(() => {});
      if (this.token !== start) return;
      if (this.opts.phonikud && this.opts.phonikudPrepass && !this.prepassDone && this.queue.some(q => q.ph === 'todo')) {
        await this.runPrepass();
        if (this.token !== start) return;
      }
      if (workerCrashes.n >= 2) throw err('crashed');
      await getBlue();
    })().then(() => {
      if (this.token === start) this.speakCurrent();
    }, e => {
      if (this.token === start) this.fail('pro-' + (e.code || 'load-failed'));
    });
    return true;
  }
  /** Pre-pass Phonikud mode (§7.1, ARM run 47979515537): run Phonikud on unpointed entries (capped at PREPASS_MAX_CHARS)
   *  BEFORE BlueV3 loads; cancellable via pause/stop/pagehide/visibilitychange. */
  async runPrepass() {
    if (this.swapping) return this.swapping;
    this.swapping = (async () => {
      terminateBlue('terminated-by-swap');
      const allEntries = [...new Set(this.queue.slice(this.i).filter(q => q.ph === 'todo').map(q => q.entry))];
      if (!allEntries.length) { this.prepassDone = true; return; }
      const entries = [], inputs = []; let totalChars = 0, truncated = false;
      for (const e of allEntries) {
        const inp = phonikudInput(this.queue.find(q => q.entry === e).src);
        if (entries.length && totalChars + inp.length > PREPASS_MAX_CHARS) { truncated = true; break; }
        const clipped = !entries.length && inp.length > PREPASS_MAX_CHARS ? inp.slice(0, PREPASS_MAX_CHARS) : inp;
        if (clipped.length < inp.length) truncated = true;
        entries.push(e); inputs.push(clipped); totalChars += clipped.length;
      }
      if (truncated) {
        const covered = new Set(entries);
        for (const q of this.queue) if (q.ph === 'todo' && !covered.has(q.entry)) q.ph = 'none';
      }
      const plan = swapPlan(this.swapStats || {}, totalChars);
      const estSecTotal = Math.max(1, Math.round(plan.prepassSec));
      this.onNotice?.(`משפר ניקוד לפני הקראה (לא בזמן אמת) – בערך ${estSecTotal} שנ' (0/${entries.length})…`);
      const sents = inputs.flatMap((inp, n) => chunkForPhonikud(inp).map(c => ({ n, c })));
      this.phAbort = new AbortController();
      try {
        const r = await runPhonikud(sents.map(x => x.c), {
          threads: Math.min(4, navigator.hardwareConcurrency || 2),
          keepSentinel: true,
          signal: this.phAbort.signal,
          timeoutMs: Math.max(30000, 2 * plan.prepassSec * 1000 + 10000),
          onProgress: (done, total) => {
            const per82 = this.swapStats?.msPer82 ?? Math.round(600 * (4 / Math.max(1, threadsNow())));
            const rem = Math.max(0, Math.round((total - done) * per82 / 1000));
            this.onNotice?.(`משפר ניקוד לפני הקראה (לא בזמן אמת) – ${done}/${total} מקטעים (נותרו בערך ${rem} שנ')…`);
          },
        });
        const byEntry = entries.map((_, n) => sents.map((x, k) => x.n === n ? r.out[k] : null).filter(x => x != null).join(''));
        entries.forEach((e, n) => this.applyPhonikud(e, byEntry[n], () => false, { includeCurrent: true }));
        this.swapStats = { loadMs: r.loadMs, msPer82: r.runMs / Math.max(1, sents.length), settleMs: 1500, blueLoadMs: this.swapStats?.blueLoadMs || 4000 };
        this.swaps++;
        this.prepassDone = true;
        if (truncated) this.onNotice?.(`שיפור הניקוד חל על ${PREPASS_MAX_CHARS.toLocaleString('he')} התווים הראשונים בלבד – ההמשך בניקוד המשוער.`);
      } catch (e) {
        if (e?.code === 'phonikud-aborted') {
          if (this.state === 'playing') { this.phOff = true; this.prepassDone = true; this.onNotice?.('שיפור הניקוד הופסק ברקע – ממשיכים בניקוד המשוער.'); }
        } else {
          this.phOff = true; this.prepassDone = true;
          this.onNotice?.('הניקוד המשופר לא הגיב – ממשיכים בניקוד המשוער.');
        }
      } finally {
        this.phAbort = null;
        this.stage = 'synth';
        if (this.state === 'playing') await settleMemory(this.opts.settleMs ?? 1500);
      }
    })().finally(() => { this.swapping = null; });
    return this.swapping;
  }
  synthesisSettings() {
    const s = { speed: this.opts.rate || 1, voice: this.voiceId, havara: this.opts.havara || 'israeli', steps: this.gov.steps };
    if (this.opts.register !== undefined) s.register = this.opts.register; // 1.0.272 contract: only when set (keys unchanged otherwise)
    return s;
  }
  keyFor(i, { speed, voice, havara, steps, register } = this.synthesisSettings()) { return `${i}@${speed}@${voice}@${havara}@${steps}` + (register !== undefined ? `@${register}` : ''); }
  /** Reuse an already-fetched chunk for index i with matching rate/voice/havara even if Governor changed flow steps. */
  findCachedChunk(i, settings = this.synthesisSettings()) {
    const exact = this.audio.get(this.keyFor(i, settings));
    if (exact && !exact.failed) return exact;
    const prefix = `${i}@${settings.speed}@${settings.voice}@${settings.havara}@`;
    for (const [k, p] of this.audio) if (k.startsWith(prefix) && k.split('@')[5] === (settings.register === undefined ? undefined : String(settings.register)) && !p.failed) return p;
    return exact || null;
  }
  fetchChunk(i) {
    const q = this.queue[i]; if (!q) return null;
    const settings = this.synthesisSettings(), key = this.keyFor(i, settings);
    const cached = this.findCachedChunk(i, settings);
    if (cached) return cached;
    if (!this.audio.has(key)) {
      const st = { started: false };
      const p = (async () => {
        while (this.swapping) await this.swapping.catch(() => {});
        if (st.cancelled) throw err('replanned');
        if (hasUnresolvedEin(q.text)) throw err('ein-unresolved');
        if (workerCrashes.n >= 2 || this.crashRetried.has(q.entry + ':' + q.text)) throw err('crashed');
        await getBlue(); if (st.cancelled) throw err('replanned'); st.started = true;
        const t0 = performance.now();
        const call = (text, acc = q.acc, final = q.final !== false) => {
          if (st.cancelled) throw err('replanned');
          return blueCall({ type: 'synth', text, accents: acc, ...settings, final, cont: q.cue || ',' });
        };
        // only a request caught by a Phonikud swap is sent again after the swap; a crash is not retried (K18)
        const once = async (text, acc = q.acc, final = q.final !== false) => { for (let a = 0; ; a++) { try { return await call(text, acc, final); } catch (e) { if (e.code === 'crashed') this.crashRetried.add(q.entry + ':' + q.text); const retryable = e.code === 'terminated-by-swap' ? a < 2 : e.code === 'timeout' ? a < 1 : false; if (!retryable || st.cancelled) throw e; while (this.swapping) await this.swapping.catch(() => {}); if (workerCrashes.n >= 2) throw err('crashed'); await getBlue(); } } };
        let m = await once(q.text);
        if (st.cancelled) throw err('replanned');
        if (m.guarded) this.guarded += m.guarded;
        if (m.unknown?.length) this.unknownIpa += m.unknown.length;
        if (m.suspect) m = await this.suspectChunk(q, m, once, settings, () => st.cancelled);
        // RTF from the worker's own synthesis time: wall time would include waiting behind look-ahead chunks in the queue
        m.rtf = ((m.fallback ? null : m.ms) ?? (performance.now() - t0)) / 1000 / Math.max(0.05, m.audio.length / m.sampleRate);
        return m;
      })();
      const prevQ = this.queue[i - 1], softIn = !!prevQ && prevQ.final === false && prevQ.entry === q.entry && softJoin(prevQ);
      p.st = st; p.catch(() => {}); p.then(r => { if (!r.edgeTrimmed) { r.final = q.final; r.softOut = q.final === false && softJoin(q); r.softIn = softIn; } trimmed(r); p.value = r; p.done = true; p.sec = r.audio.length / r.sampleRate; }, () => { p.failed = true; }).then(() => { p.done = true; if (p.failed) p.sec = 0; this.onChunkSettled?.(); }, () => { p.done = true; p.sec = 0; }); this.audio.set(key, p);
    }
    return this.audio.get(key);
  }
  /** A chunk that failed the runtime check twice (K18) is never played as it is: (1) the same text from an installed
   *  Piper voice (same gender first, else the other one, with a short notice; on a low-memory phone BlueV3 is released
   *  first); (2) without Piper, the chunk is rendered again in two halves; (3) if that is still suspect, the pro voice
   *  stops and the app continues with the existing engine (onError -> Piper / the browser's local voice). */
  async suspectChunk(q, m, once, settings, cancelled) {
    // 1.0.264: stay in the SAME pro voice first — (1) trim/compress silence on the rendered pro audio,
    // (2) split any >= 2-word chunk into two halves in the same pro voice, (3) only as last resort fall back to Piper.
    const spd = settings?.speed || this.opts.rate || 1;
    // silent or invalid audio is never "fixed" by trimming: straight to the split / fallback (1.0.272, C-7)
    const salvage = m?.suspect !== 'unknown-ipa' && m.suspect !== 'silent-audio' && m.suspect !== 'invalid-audio' && !(m.dropped?.length);
    if (m?.audio?.length && m.sampleRate && salvage) {
      const t = trimEdges(m.audio, m.sampleRate, { final: q.final !== false }), tAudio = t.audio, quiet = { leadQuietSec: t.leadQuietSec, tailQuietSec: t.tailQuietSec };
      if (runtimeCheck(tAudio, m.sampleRate, m.ipa || '', spd).ok) {
        return { ...m, ...quiet, audio: levelLoudness(tAudio, m.sampleRate), edgeTrimmed: true, leveled: true, levelPending: false, suspect: false };
      }
      if (m.suspect === 'internal-silence' || m.suspect === 'too-long') {
        const cAudio = compressInternalSilence(tAudio, m.sampleRate);
        if (runtimeCheck(cAudio, m.sampleRate, m.ipa || '', spd).ok) {
          return { ...m, ...quiet, audio: levelLoudness(cAudio, m.sampleRate), edgeTrimmed: true, leveled: true, levelPending: false, suspect: false };
        }
      }
    }
    const ws = q.text.split(/\s+/).filter(Boolean);
    // 1.0.272 (C-6): split only where the analyzer allows a cut (never inside a negation, a Divine Name or a construct)
    const half = safeSplitIndex(ws);
    if (half > 0) {
      const tA = ws.slice(0, half).join(' ').replace(/[,;:]$/, ''), tB = ws.slice(half).join(' ');
      const bA = boundaryOfText(ws.slice(0, half).join(' '), tB);
      const a = await once(tA, pieceAcc(q.acc, tA), false), b = await once(tB, pieceAcc(q.acc, tB), q.final !== false);
      if (!a.suspect && !b.suspect && a.sampleRate === b.sampleRate) {
        const ea = trimEdges(a.audio, a.sampleRate, { final: false }), eb = trimEdges(b.audio, b.sampleRate, { final: q.final !== false });
        const aa = ea.audio, bb = eb.audio, sr = a.sampleRate;
        let gap = Math.round(0.06 * sr);
        if (bA?.endPunct != null) {
          const j = planJoin({ targetMs: pauseMs(bA, { rate: spd, scale: globalThis.__ttsPauseScale ?? 1 }), tailQuietMs: (ea.tailQuietSec ?? 0.02) * 1000, leadQuietMs: (eb.leadQuietSec ?? LEAD_ASSUMED) * 1000 });
          gap = Math.round(j.padMs / 1000 * sr);
        }
        const joined = new Float32Array(aa.length + gap + bb.length);
        joined.set(aa, 0); joined.set(bb, aa.length + gap);
        return { ...b, audio: levelLoudness(joined, sr), edgeTrimmed: true, leveled: true, levelPending: false, leadQuietSec: ea.leadQuietSec, tailQuietSec: eb.tailQuietSec, ipa: a.ipa + ' | ' + b.ipa, ms: (m.ms || 0) + a.ms + b.ms, split: true };
      }
    }
    const fb = await this.piperFallback(q, settings, cancelled); if (fb) return fb;
    throw err('suspect', 'runtime check failed: ' + m.suspect);
  }
  async piperFallback(q, { voice, speed, havara } = this.synthesisSettings(), cancelled = () => false) {
    if (this.opts.preview) return null;
    try {
      const male = PRO_VOICES.find(v => v.id === voice)?.gender === 'male', s = await voiceStatus();
      if (cancelled()) return null;
      const same = male ? (s.natural ? 'natural' : null) : (s.full ? 'full' : s.int8 ? 'int8' : null);
      const other = male ? (s.full ? 'full' : s.int8 ? 'int8' : null) : (s.natural ? 'natural' : null);
      const model = same || other; if (!model) return null;
      if (isLowMem()) terminateBlue('terminated-by-swap'); // one engine at a time; queued look-ahead retries cleanly
      const timbre = male && !same ? timbreFor('male', 0) : null;
      const r = await synthWithPiper(model, q.text, q.acc, speed, timbre, havara);
      if (cancelled()) return null;
      // Fluency fix (engine lock): a chunk in another engine is never silent – it is always announced
      this.fallbacks++; this.onNotice?.('קטע זה בקול אחר.');
      return { ...r, fallback: 'piper' };
    } catch (e) {
      if (unsafePronunciation(e.code)) throw e;
      return null;
    }
  }
  /** seconds of audio ready after queue index i – only chunks of the current settings (rate, voice, havara, steps) */
  bufferedSec(i) { const suf = this.keyFor(0).slice(1); let s = 0; for (const [k, p] of this.audio) if (parseInt(k) > i && k.endsWith(suf) && p.done) s += p.sec; return s; }
  /** 1.0.272 (C-5): seconds of rendered audio from i+1 up to the first index not ready (current settings and text);
   *  all: every remaining index is ready */
  contiguousReadySec(i) {
    let sec = 0, k = i + 1;
    for (; k < this.queue.length; k++) { const p = this.findCachedChunk(k); if (!p || !p.done || p.failed || !p.value) break; sec += p.sec ?? (p.value.audio.length / p.value.sampleRate); }
    return { sec, all: k >= this.queue.length, until: k };
  }
  async speakCurrent() {
    if (this.state !== 'playing') return;
    this.chunkStarted = 0;
    if (this.i >= this.queue.length) { this.finish(); return; }
    const i = this.i, q = this.queue[i], token = this.token = Symbol();
    // K4(i): a chunk is voiced once per pass. Play / startAt / skip / replay and settings restarts may rewind `played`
    // (and may voice an index again); any other re-entry (a second ended event, a late timer) moves on instead.
    if (i <= this.played) { this.i = this.played + 1; this.speakCurrent(); return; }
    this.onSegment?.(q.si, q.frac, q);
    let m;
    try {
      m = await this.fetchChunk(i);
    } catch (e) {
      if (this.token !== token) return;
      if (e.code === 'replanned' && this.state === 'playing') { this.speakCurrent(); return; }
      let code = e.code || 'synth-failed';
      if (!unsafePronunciation(code) && !(code === 'crashed' && workerCrashes.n >= 2)) {
        try { if (await this.skipFailed(q, token)) return; }
        catch (fallbackError) { code = fallbackError.code || code; }
      }
      if (this.token === token) this.fail('pro-' + code);
      return;
    }
    if (this.token !== token || this.state !== 'playing') return;
    // Fluency fix: a device that renders slower than real time (RTF >= 0.9, e.g. a single-thread phone WebView at
    // 1.1-1.34) would start, run dry after the first piece and stall mid-sentence. Pre-buffer the next 2 pieces before
    // the first sound of a run (play / skip / setRate), so the scheduler can join them gaplessly.
    if (this.prebufferPending) {
      this.prebufferPending = false;
      if (this.isSlowDevice(m)) { this.prefetchAhead(i); await this.prebuffer(i, token); if (this.token !== token || this.state !== 'playing') return; }
    }
    const sec = m.audio.length / m.sampleRate; this.gov.observe(m.rtf, sec);
    // the step decision comes before the look-ahead, so the chunks requested next carry the steps they will play at
    const next = this.queue[i + 1];
    if (next) {
      // 1.0.272 (C-5): the real ready audio, not 99, near the end; with everything rendered nothing can starve (no notice)
      const tail = this.queue.length - i - 1 <= 4, ready = tail ? this.contiguousReadySec(i) : null;
      const d = this.gov.decide({ paragraph: next.si !== q.si, buffered: ready?.all ? ready.sec : this.bufferedSec(i), next: estSec(next.text, this.opts.rate || 1, this.secPerPh) });
      if (d === 'warn' && !ready?.all) this.onNotice?.('ההקראה עלולה להיקטע במכשיר הזה.');
    }
    this.prefetchAhead(i);
    if (!m.audio.length) { this.played = i; this.i++; this.speakCurrent(); return; }
    const pad = this.padFor(q, m);
    this.played = i;
    this.playPcm(m, pad, token);
    this.chunkStarted = performance.now();
    if (!this.usesScheduler()) this.armMarks(q, 0, sec, token); // the scheduler fires marks on the audio clock
    this.maybeSwap(i);
    if (globalThis.__proLog) globalThis.__proLog.push({ i, si: q.si, entry: q.entry, text: q.text, kind: q.kind, final: q.final, ipa: m.ipa, ms: m.ms, sec, steps: this.gov.steps, fallback: m.fallback || null, split: !!m.split, guarded: m.guarded || 0, ph: q.ph, lateMs: this.sched?.items?.find(x => x.i === i)?.lateMs });
  }
  /** RTF of this device: the measured EWMA once known, else the self-test's */
  isSlowDevice(m) { const r = this.gov?.ewma ?? m?.rtf ?? this.rtfShort; return Number.isFinite(r) && Math.max(r, this.rtfShort || 0) >= 0.9; }
  /** wait (max maxMs) until the next `need` pieces are rendered (or the queue ends) */
  async prebuffer(i, token, need = 2, maxMs = 20000) {
    const t0 = performance.now();
    for (;;) {
      let ok = true;
      for (let k = 1; k <= need && i + k < this.queue.length; k++) { const p = this.findCachedChunk(i + k); if (!p || !p.done) { ok = false; break; } }
      if (ok || this.token !== token || this.state !== 'playing' || performance.now() - t0 > maxMs) return;
      await new Promise(r => { const t = setTimeout(r, 50); t?.unref?.(); });
    }
  }
  prefetchAhead(i) {
    // look-ahead by time (§4.2): >= 25 s of audio or 4 chunks buffered
    // with Phonikud pending, buffer T + 6 s so a swap (BlueV3 out -> Phonikud -> BlueV3 in) fits without a gap (§4.1.8)
    const pend = this.useSerialSwap && this.opts.phonikud && !this.phOff && this.queue.some((x, k) => k > i && x.ph === 'todo');
    const T = pend ? swapPlan(this.swapStats || {}).T : Infinity, want = pend ? Math.max(25, T + 6) : 25;
    let ahead = 0; for (let k = 1; k <= 24 && i + k < this.queue.length && (ahead < want || k <= 4); k++) {
      if (ahead >= T && this.queue[i + k].ph === 'todo') break; // enough buffered for a swap: leave the rest for Phonikud
      this.fetchChunk(i + k); ahead += estSec(this.queue[i + k].text, this.opts.rate || 1, this.secPerPh); }
    for (const k of this.audio.keys()) if (parseInt(k) < i - 1) this.audio.delete(k);
  }
  /** silence appended after a chunk (samples). Legacy q.gap and the 60 ms continuation breath are unchanged; a piece with
   *  a known boundary (endPunct, contract v1) gets the pause hierarchy minus the quiet already kept at the join. */
  padFor(q, m) {
    const scale = globalThis.__ttsPauseScale ?? 1, rate = this.opts.rate || 1;
    // Fluency fix: q.gap is the TOTAL pause; the quiet trimEdges kept at this tail (45-75 ms) and the next head (12 ms)
    // is part of it, so only the rest is appended (it was stacked on top: 0.38 + 0.087 s). Unknown margins: as before.
    if (q.gap) {
      const keep = Number.isFinite(m?.tailQuietSec) ? m.tailQuietSec + LEAD_ASSUMED : 0;
      return Math.round(Math.max(0.6 * q.gap * scale / rate, q.gap * scale / rate - keep) * m.sampleRate);
    }
    if (q.endPunct != null) {
      const j = planJoin({ targetMs: pauseMs(q, { rate, scale }), tailQuietMs: (m.tailQuietSec ?? 0.02) * 1000, leadQuietMs: LEAD_ASSUMED * 1000 });
      return Math.round(j.padMs / 1000 * m.sampleRate);
    }
    return Math.round((q.final === false ? 0.06 : 0) * scale * m.sampleRate / rate);
  }
  /** 1.0.272 (C-4): level a chunk once, in play order: the gain follows the chunk played just before it when both belong
   *  to the same entry or sentence group (no paragraph boundary between them) */
  levelForPlay(k, m) {
    if (!m?.audio?.length || m.leveled || !m.levelPending) return m;
    const q = this.queue[k], prev = this.lastLevel, pq = prev && this.queue[prev.k];
    const chain = !!(q && prev && pq && prev.k === k - 1 && pq.si === q.si && !(pq.brk >= 5));
    const r = levelWithGain(m.audio, m.sampleRate, chain ? { prevGain: prev.gain } : undefined);
    m.audio = r.audio; m.gain = r.gain; m.leveled = true; m.levelPending = false;
    this.lastLevel = q && !(q.brk >= 5) ? { k, gain: r.gain } : null;
    return m;
  }
  // ---------------- 1.0.261 / 1.0.262 / 1.0.264: gapless scheduler with stall recovery ----------------
  /** Web Audio scheduling for every chunk (desktop: straight to the speakers; phones: into one <audio> via MediaStream). */
  usesScheduler() { return !this.usesForegroundAudio() || (streamPlaybackSupported() && !this.streamFailed); }
  fallbackToBlobAudio() {
    this.streamFailed = true;
    this.stopScheduled();
    if (this.el?.srcObject) {
      try { this.el.pause(); } catch { /* not playing */ }
      try { this.el.srcObject = null; } catch { /* readonly in mocks */ }
    }
    if (this.state === 'playing') {
      this.played = this.i - 1;
      this.speakCurrent();
    }
  }
  streamOut() {
    const ac = this.ctx();
    if (!this.streamDest || this.streamDest.context !== ac) this.streamDest = ac.createMediaStreamDestination();
    const el = this.ensureAudioEl();
    if (el.srcObject !== this.streamDest.stream) {
      try { el.pause(); } catch { /* not playing */ }
      if (this.audioUrl) { URL.revokeObjectURL(this.audioUrl); this.audioUrl = null; }
      el.removeAttribute('src'); el.onended = null; el.srcObject = this.streamDest.stream;
    }
    if (el.paused) {
      const tok = this.token;
      const p = el.play();
      p?.catch?.(() => {
        if (this.state !== 'playing' || this.token !== tok) return;
        // 1.0.262: fall back to Blob WAV <audio> in the SAME pro voice instead of killing the pro voice
        if (!this.streamFailed) this.fallbackToBlobAudio();
        else this.fail('pro-play-failed');
      });
    }
    return this.streamDest;
  }
  playPcm(m, pad, token) {
    this.levelForPlay(this.i, m);
    if (!this.usesScheduler()) { super.playPcm(m, pad, token); return; }
    const i = this.i;
    if (!this.sched || this.sched.token !== token) {
      this.stopScheduled();
      const ac = this.ctx();
      const wall = performance.now();
      this.sched = { token, items: [], nextAt: null, waiting: false, blockedIndex: null, advanceCommitted: false, last: i, lastScheduled: -1, first: i, watch: null, lastClock: ac.currentTime, lastClockWall: wall, expectedEndWall: wall };
      this.onChunkSettled = () => this.scheduleAhead();
    }
    if (this.sched.items.some(x => x.i === i)) { this.sched.waiting = false; this.sched.blockedIndex = null; this.sched.advanceCommitted = false; return; } // scheduled ahead already
    this.sched.waiting = false; this.sched.blockedIndex = null; this.sched.advanceCommitted = false;
    this.scheduleChunk(i, m, pad);
    this.scheduleAhead();
  }
  scheduleChunk(k, m, pad) {
    const sc = this.sched, ac = this.ctx();
    const out = this.usesForegroundAudio() ? this.streamOut() : ac.destination;
    const buf = ac.createBuffer(1, m.audio.length + pad, m.sampleRate);
    buf.copyToChannel ? buf.copyToChannel(m.audio, 0) : buf.getChannelData(0).set(m.audio);
    const src = ac.createBufferSource(); src.buffer = buf; src.connect(out);
    if (this.scheduledAhead) { src.__ahead = true; src.__request = m.request; } // joined gaplessly to the chunk before it (tests count playback starts)
    const now = ac.currentTime;
    // the output <audio> adds its own latency, but every chunk goes through the same path: relative timing is exact
    // 1.0.272 (C-5): exactly at nextAt while it is ahead; never earlier than nextAt (a late join is logged as lateMs)
    const at = nextStartAt(sc.nextAt, now), lateMs = sc.nextAt != null && at > sc.nextAt ? (at - sc.nextAt) * 1000 : 0;
    src.start(at);
    const item = { i: k, src, start: at, end: at + buf.duration, token: sc.token, m, lateMs };
    sc.items.push(item); sc.nextAt = item.end; sc.last = k; sc.lastScheduled = k;
    sc.expectedEndWall = Math.max(sc.expectedEndWall, performance.now() + Math.max(0, item.end - now) * 1000);
    src.onended = () => this.scheduledEnded(item);
    this.watchSchedule();
  }
  /** join every following chunk that is already rendered, back to back on the audio clock */
  scheduleAhead() {
    const sc = this.sched;
    if (!sc || this.state !== 'playing' || this.token !== sc.token || sc.waiting) return;
    for (let guard = 0; guard < 64; guard++) {
      if (this.stopAfterCurrent) return;
      const k = sc.last + 1, q = this.queue[k]; if (!q) return;
      const p = this.findCachedChunk(k);
      if (!p || !p.done) return;
      if (p.failed || !p.value) { sc.waiting = true; sc.blockedIndex = k; return; } // the normal path handles the failure when it gets there
      const m = p.value;
      this.played = k;
      if (!m.audio.length) { sc.last = k; continue; }
      this.scheduledAhead = true;
      try { this.levelForPlay(k, m); this.scheduleChunk(k, m, this.padFor(q, m)); } finally { this.scheduledAhead = false; }
    }
  }
  scheduledEnded(item) {
    const sc = this.sched;
    if (!sc || item.token !== sc.token || this.token !== sc.token || this.state !== 'playing') return;
    if (item.i < sc.lastScheduled) return; // a later chunk is already scheduled right after this one
    // last scheduled chunk ended and the next one is not rendered yet (or failed): continue the usual way
    this.finishItemOnce(sc.token, item.i);
  }
  /** advance past the last scheduled chunk exactly once per schedule (an onended and the watchdog may both report it) */
  finishItemOnce(token, index) {
    const sc = this.sched;
    if (!sc || sc.token !== token || this.token !== token || sc.advanceCommitted) return false;
    sc.advanceCommitted = true; sc.waiting = true; sc.finishedIndex = index;
    this.i = Math.max(this.i, sc.last);
    this.advanceFromChunk(null);
    return true;
  }
  /** follow the audio clock: this.i, the highlight and the sleep timer move at the scheduled chunk starts */
  watchSchedule() {
    const sc = this.sched; if (!sc || sc.watch) return;
    const tick = () => {
      if (this.sched !== sc) return;
      sc.watch = null;
      if (this.state !== 'playing' || this.token !== sc.token) return;
      const ac = this.ctx(), now = ac.currentTime, wall = performance.now();
      if (ac.state === 'suspended' || ac.state === 'interrupted') ac.resume?.().catch?.(() => {});
      if (now > sc.lastClock + 1e-4) { sc.lastClock = now; sc.lastClockWall = wall; }
      else if (sc.items.length && schedTimeouts.clockStallMs > 0 && wall - sc.lastClockWall > schedTimeouts.clockStallMs) {
        // 1.0.262: AudioContext froze/suspended (e.g. mobile MediaStream stall or background interrupt) -> recover cleanly
        if (this.usesForegroundAudio() && !this.streamFailed) { this.fallbackToBlobAudio(); return; }
        if ((this.ctxRecoveries || 0) < 2) {
          this.ctxRecoveries = (this.ctxRecoveries || 0) + 1;
          this.stopScheduled();
          try { PiperSpeaker.ac?.close?.(); } catch { /* ignore */ }
          PiperSpeaker.ac = null;
          this.played = this.i - 1;
          this.speakCurrent();
          return;
        }
      }
      // Browser dropped onended: advance cleanly instead of hanging forever. 1.0.272: also while scheduleAhead is blocked
      // on a failed later chunk (sc.waiting/blockedIndex) – only an advance already committed stops this check.
      const lastIt = sc.items.find(x => x.i === sc.lastScheduled);
      if (sc.items.length && !sc.advanceCommitted && schedTimeouts.endGraceMs > 0 && (wall > sc.expectedEndWall + schedTimeouts.endGraceMs || (lastIt && now > lastIt.end + schedTimeouts.endGraceMs / 1000))) {
        this.finishItemOnce(sc.token, sc.lastScheduled);
        return;
      }
      for (const it of sc.items) {
        if (it.shown || !(now - it.start >= -0.005)) continue;
        it.shown = true;
        if (!it.announced && it.i === sc.first) { it.announced = true; continue; } // speakCurrent already announced this chunk
        if (this.stopAfterCurrent) { this.stopAfterCurrent = false; this.stop(); this.onSleepStop?.(); return; }
        this.i = it.i; this.chunkStarted = wall;
        this.prefetchAhead(it.i);
        const q = this.queue[it.i]; if (q) this.onSegment?.(q.si, q.frac, q);
        const m = it.m;
        if (globalThis.__proLog && q && m) globalThis.__proLog.push({ i: it.i, si: q.si, entry: q.entry, text: q.text, kind: q.kind, final: q.final, ipa: m.ipa, ms: m.ms, sec: m.audio.length / m.sampleRate, steps: this.gov.steps, fallback: m.fallback || null, split: !!m.split, guarded: m.guarded || 0, ph: q.ph, ahead: true, lateMs: it.lateMs });
      }
      // highlight marks inside a scheduled piece (followMarks): at their letter-weighted share of the piece's speech
      for (const it of sc.items) {
        const q = this.queue[it.i]; if (!it.shown || !q?.marks?.length || (it.mk ?? 0) >= q.marks.length) continue;
        const dur = it.m.audio.length / it.m.sampleRate; it.mk ??= 0;
        while (it.mk < q.marks.length && now >= it.start + dur * markFraction(q.text, q.marks[it.mk].at)) { const mk = q.marks[it.mk++]; if (this.i === it.i) this.onSegment?.(q.si, q.frac, { ...q, hl: mk.hl }); }
      }
      sc.items = sc.items.filter(it => !(it.shown && it.end < now - 1));
      const hidden = typeof document === 'object' && document.visibilityState === 'hidden';
      sc.watch = (!hidden && typeof requestAnimationFrame === 'function') ? requestAnimationFrame(tick) : setTimeout(tick, hidden ? 120 : 40);
      sc.watch?.unref?.();
    };
    tick();
  }
  stopScheduled() {
    const sc = this.sched; if (!sc) return;
    if (sc.watch) { globalThis.cancelAnimationFrame?.(sc.watch); clearTimeout(sc.watch); }
    for (const it of sc.items) { try { it.src.onended = null; it.src.stop(); } catch { /* not started or already stopped */ } }
    this.sched = null;
    this.onChunkSettled = null;
  }
  cut() {
    this.stopScheduled();
    super.cut();
    if (this.usesForegroundAudio() && this.el?.srcObject) { try { this.el.pause(); } catch { /* already paused */ } }
  }
  async skipFailed(q, token) {
    const m = await this.piperFallback(q, this.synthesisSettings(), () => this.token !== token);
    if (!m || this.token !== token) return false;
    this.played = this.queue.indexOf(q); this.playPcm(m, 0, token); this.chunkStarted = performance.now(); return true;
  }
  /** Interleaved-serial Phonikud (§4.1.8): disabled when SERIAL_SWAP is false (ARM K9(f) RSS > 1.4 GB); kept testable via opts.serialSwap. */
  async maybeSwap(i) {
    if (!this.useSerialSwap || !this.opts.phonikud || this.swapping || this.phOff) return;
    if (!this.queue.some((q, k) => k > i + 1 && q.ph === 'todo')) return;
    const plan = swapPlan(this.swapStats || {});
    if (this.bufferedSec(i) < plan.T) return;
    const started = k => [...this.audio.entries()].some(([x, p]) => parseInt(x) === k && p.st?.started !== false);
    this.swapping = (async () => {
      // let the synthesis already running finish (requests made from now on wait for the swap), then pick the block
      await Promise.all([...this.audio.values()].filter(p => !p.done && p.st?.started).map(p => p.catch(() => {})));
      if (this.state !== 'playing') return;
      const j = this.queue.findIndex((q, k) => k > this.i + 1 && q.ph === 'todo' && !started(k));
      if (j < 0) return;
      // a swap starts at a paragraph boundary, or inside a paragraph when the look-ahead is held for it (the buffer
      // already covers T) – never leaving the buffer to drain below T while it waits
      const block = []; let audio = 0; for (let k = j; k < this.queue.length && audio < 60; k++) { if (this.queue[k].ph !== 'todo') continue; block.push(k); audio += estSec(this.queue[k].text, 1, this.secPerPh); }
      const entries = [...new Set(block.map(k => this.queue[k].entry))];
      const t0 = performance.now(); this.stage = 'swap-load'; sentinelWrite('swap-load');
      terminateBlue('terminated-by-swap');
      await settleMemory(this.opts.settleMs ?? 1500); // settle: let the terminated worker's WASM heap go before the next load
      try {
        if (this.state !== 'playing') return;
        const srcs = entries.map(e => this.queue.find(q => q.entry === e).src);
        const inputs = srcs.map(s => phonikudInput(s));
        const actualChars = inputs.reduce((a, s) => a + s.length, 0);
        const blockPlan = swapPlan(this.swapStats || {}, actualChars);
        const sents = inputs.flatMap((inp, n) => chunkForPhonikud(inp).map(c => ({ n, c })));
        const r = await runPhonikud(sents.map(x => x.c), { threads: Math.min(4, navigator.hardwareConcurrency || 2), keepSentinel: true, timeoutMs: Math.max(30000, 2 * blockPlan.costSec * 1000) });
        const byEntry = entries.map((_, n) => sents.map((x, k) => x.n === n ? r.out[k] : null).filter(x => x != null).join(''));
        entries.forEach((e, n) => this.applyPhonikud(e, byEntry[n], started));
        this.swapStats = { loadMs: r.loadMs, msPer82: r.runMs / Math.max(1, sents.length), settleMs: 1500, blueLoadMs: this.swapStats?.blueLoadMs || 4000 };
        this.swaps++;
      } catch (e) { this.phOff = true; if (e?.code === 'phonikud-timeout') this.onNotice?.('הניקוד המשופר לא הגיב – ממשיכים בניקוד המשוער.'); } // the rest stays on voc-lex / rules ("משוער")
      finally {
        this.stage = 'synth';
        // BlueV3 back only if the reader is still listening (a stop during the swap leaves nothing loaded)
        if (this.state === 'playing') { const tb = performance.now(); sentinelWrite('blue-load'); await getBlue().catch(() => {}); this.swapStats = { ...(this.swapStats || {}), blueLoadMs: performance.now() - tb }; }
        this.lastSwapSec = (performance.now() - t0) / 1000;
      }
      // feasibility (§4.1.8 (4)): the cycle must cost <= 0.85 of the audio it buys, else pre-pass mode
      const D = cycleD({ swapSec: this.lastSwapSec, blockAudioSec: audio, rtf: this.gov.ewma });
      this.lastD = +D.toFixed(3);
      if (audio >= 30 && D > 0.85) { this.phOff = true; this.onNotice?.('המכשיר איטי מדי לניקוד משופר תוך כדי הקראה – ממשיכים בניקוד המשוער.'); return; }
      // exhaustion (§4.1.8 (5)): playback reached text Phonikud has not processed with the buffer < T -> counted; after 2 -> off
      if (this.bufferedSec(this.i) < swapPlan(this.swapStats).T && this.queue[this.i + 1]?.ph === 'todo') { this.exhausted++; if (this.exhausted >= 2) { this.phOff = true; this.onNotice?.('הניקוד המשופר לא מספיק להדביק את ההקראה – ממשיכים בניקוד המשוער.'); } }
    })().finally(() => { this.swapping = null; });
  }
  /** merge Phonikud's output into the not-yet-rendered pieces of one entry (priority: edit > source > Phonikud > voc-lex).
   *  Alignment is by consonant skeleton to the analyzer's own words (a dash, digit or URL never shifts later words).
   *  A piece already rendered or playing keeps its audio; every other piece of the entry is re-pointed word by word. */
  applyPhonikud(e, pointed, started = k => [...this.audio.keys()].some(x => parseInt(x) === k), { includeCurrent = false } = {}) {
    const pieces = this.queue.map((q, k) => [q, k]).filter(([q]) => q.entry === e);
    if (!pieces.length) return 0;
    const src = pieces[0][0].src, base = analyze(src, { lex: this.opts.lex });
    const ana = analyze(src, { lex: this.opts.lex, phonikud: alignPhonikud(base.words, pointed) });
    let changed = 0;
    for (const [q, k] of pieces) {
      q.phSuggest = ana; if (q.ph !== 'todo') continue;
      q.ph = 'done';
      if ((includeCurrent ? k < this.i : k <= this.i) || started(k)) continue; // already voiced / being voiced: shown as a suggestion only
      const r = repointPiece(q.text, ana.words, q.w0 || 0);
      if (r.text !== q.text) { q.text = r.text; q.acc = pieceAcc(q.acc, r.text); changed++; for (const key of [...this.audio.keys()]) if (parseInt(key) === k) { const p = this.audio.get(key); if (p.st) p.st.cancelled = true; this.audio.delete(key); } }
    }
    return changed;
  }
  skip(delta) {
    if (this.shouldRestartCurrent(delta)) { this.replay(); return; }
    const cur = this.queue[this.i]?.si ?? 0, target = Math.max(0, Math.min(this.segCount - 1, cur + delta));
    const k = this.queueIndexFor(target, delta); if (k < 0) return;
    this.i = k; this.gov.reset(); this.played = k - 1; this.lastLevel = null; if (this.state === 'playing') this.cut(); this.planOpening(k);
    if (this.state === 'playing') this.speakCurrent(); else this.onSegment?.(this.queue[k].si, this.queue[k].frac, this.queue[k]);
  }
  replay() { const cur = this.queue[this.i]; const k = cur ? this.queue.findIndex(q => q.si === cur.si) : -1; this.played = (k < 0 ? this.i : k) - 1; this.lastLevel = null; super.replay(); }
  sentenceStart() {
    let i = this.i;
    while (i > 0 && this.queue[i] && this.queue[i - 1].si === this.queue[i].si) {
      const prev = this.queue[i - 1];
      if (prev.final !== false && /[.!?׃:;]["״”']?$/.test(prev.text)) break;
      i--;
    }
    return i;
  }
  restartWithSettings({ replan = false } = {}) {
    this.dropAudio(-1);
    if (this.state === 'stopped') return;
    this.i = this.sentenceStart();
    this.played = this.i - 1;
    if (replan) this.planOpening(this.i);
    if (this.state === 'playing' && this.token !== this.starting) {
      this.cut();
      this.speakCurrent();
    }
  }
  setRate(r) {
    if (r === this.opts.rate) return;
    this.opts.rate = r;
    this.gov.reset();
    this.restartWithSettings({ replan: true });
  }
  setHavara(h) {
    if (h === this.opts.havara) return;
    this.opts.havara = h;
    this.restartWithSettings();
  }
  setPitch(p) { this.opts.pitch = p; } // pitch shifting is for Piper's timbres only; the pro voices are natural recordings
  setGender(g) { const v = PRO_VOICES.find(x => x.gender === (g === 'female' ? 'female' : 'male')); this.setVoice(g === 'female' ? (this.opts.proFemale || v.id) : (this.opts.proMale || v.id)); }
  setVoice(id) {
    if (id === this.voiceId) return;
    this.voiceId = id; this.lastLevel = null;
    this.gov = new Governor(APPROVED_STEPS[id] || [4], { serial: this.useSerialSwap && !!this.opts.phonikud });
    this.restartWithSettings();
  }
  /** BlueV3 is released 60 s after reading stops or pauses (or at once when the page is hidden): phones keep one engine */
  idle() {
    clearInterval(this.hb);
    if (stageOwner !== this) return;
    sentinelClear();
    stageOwner = null;
    if (!blue && !phLock) return;
    blueIdleTimer = setTimeout(() => { if (!stageOwner && !phLock) terminateBlue('released'); }, 60000);
    blueIdleTimer.unref?.();
  }
  pause() { this.phAbort?.abort(); super.pause(); this.idle(); }
  stop(silent) { this.phAbort?.abort(); this.dropAudio(-1); this.lastLevel = null; this.streamFailed = false; super.stop(silent); if (pending.size) terminateBlue('released'); this.idle(); }
  finish() { this.stopScheduled(); this.idle(); super.finish(); if (this.usesForegroundAudio() && this.el?.srcObject) { try { this.el.pause(); } catch { /* already paused */ } } }
  fail(code) { this.phAbort?.abort(); this.idle(); super.fail(code === 'piper-play-failed' ? 'pro-play-failed' : code); }
}
/** the inline stress tags of compiled speech (acc.primary) follow a piece: each piece gets the tagged words it holds */
/** contract v1 boundary fields of a non-last piece (absent fields stay undefined: legacy pauses) */
function boundaryFields(p) { return { brk: p?.brk, endPunct: p?.endPunct, cue: p?.cue }; }
/** a join soft enough for baked seam fades (a technical / weak cut inside a phrase) */
function softJoin(q) { return q?.brk != null ? q.brk <= 1 : (q?.endPunct === 'tech' || q?.endPunct === 'weak'); }
/** the boundary after `text` from the analyzer (contract v1), or null while it does not exist */
function boundaryOfText(text, next) { if (typeof AN.boundaryOf !== 'function') return null; try { return AN.boundaryOf(text, next) || null; } catch { return null; } }
/** Fluency fix: the follow-highlight marks of an entry (char offsets in src.text, followMarks) for one piece cut from
 *  it – w0: index of the piece's first Hebrew word within src, n: its word count. -> {hl, marks} with offsets in text */
function pieceMarks(src, w0, n, text) {
  if (!src?.marks?.length) return {};
  const heb = t => /[\u05D0-\u05EA]/.test(t);
  const wordAt = at => (String(src.text).slice(0, at).match(/\S+/g) || []).filter(heb).length;
  const offsets = []; String(text).replace(/\S+/g, (t, o) => { if (heb(t)) offsets.push(o); return t; });
  let hl = src.hl ?? null; const marks = [];
  for (const mk of src.marks) {
    const w = wordAt(mk.at);
    if (w <= w0) hl = mk.hl; else if (w < w0 + n && offsets[w - w0] != null) marks.push({ hl: mk.hl, at: offsets[w - w0] });
  }
  return { hl, marks };
}
function pieceAcc(acc, text) { return acc && typeof acc === 'object' && typeof acc.primary === 'string' ? { primary: carryPrimary(acc.primary, text) } : acc; }
export { floatToWavBlob };
if (typeof addEventListener === 'function') addEventListener('pagehide', () => { sentinelClear(); abortPhonikud(); if (!phLock) terminateBlue('released'); });
// a page the OS kills in the background is not a crash: keep the sentinel's visibility current; a hidden page that is not
// reading gives its BlueV3 memory or Phonikud worker back
if (typeof document === 'object') document.addEventListener?.('visibilitychange', () => {
  try { const s = JSON.parse(localStorage.getItem(SENTINEL_KEY) || 'null'); if (s) sentinelWrite(s.stage); } catch { /* storage blocked */ }
  if (document.visibilityState === 'hidden') { abortPhonikud(); if (stageOwner?.state !== 'playing' && !phLock && !selfTesting) terminateBlue('released'); }
});
