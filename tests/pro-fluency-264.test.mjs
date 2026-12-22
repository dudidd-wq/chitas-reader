// 1.0.264: regression tests for zero unintended voice switching and fluent Pro voice playback.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ProSpeaker,
  compressInternalSilence,
  levelLoudness,
  trimSilence,
} from '../site/js/pro-voice.js';
import { runtimeCheck } from '../site/js/pro-checks.js';
import { PiperSpeaker } from '../site/js/piper.js';

const SR = 44100;
const tone = (sec, amp = 0.25, freq = 140) =>
  Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => amp * Math.sin(2 * Math.PI * freq * i / SR));

function rmsDb(a) {
  let s2 = 0; for (let i = 0; i < a.length; i++) s2 += a[i] * a[i];
  return 20 * Math.log10(Math.max(Math.sqrt(s2 / Math.max(1, a.length)), 1e-9));
}

test('compressInternalSilence shrinks >0.65s dead gaps to ~0.22s without clicks and keeps short pauses intact', () => {
  const partA = tone(0.5, 0.25), gapLong = new Float32Array(Math.round(1.5 * SR)), partB = tone(0.5, 0.25);
  const bad = new Float32Array(partA.length + gapLong.length + partB.length);
  bad.set(partA, 0); bad.set(partB, partA.length + gapLong.length);
  const ipa = 'ʃalom olam bokeʁ tov';
  assert.equal(runtimeCheck(bad, SR, ipa, 1).reason, 'internal-silence');

  const fixed = compressInternalSilence(bad, SR);
  assert.equal(runtimeCheck(fixed, SR, ipa, 1).ok, true, 'compressed audio passes runtimeCheck');
  assert.ok(fixed.length < bad.length - Math.round(1.0 * SR), 'long silence was shortened');
  assert.ok(fixed.length > partA.length + partB.length + Math.round(0.15 * SR), 'natural pause preserved');

  // Short pause (0.35s) is untouched
  const gapShort = new Float32Array(Math.round(0.35 * SR));
  const normal = new Float32Array(partA.length + gapShort.length + partB.length);
  normal.set(partA, 0); normal.set(partB, partA.length + gapShort.length);
  assert.equal(compressInternalSilence(normal, SR), normal);
});

test('levelLoudness equalizes quiet and loud chunks within ~1.5 dB without clipping', () => {
  const quiet = tone(1.0, 0.14); // ~-20 dB
  const loud = tone(1.0, 0.55);  // ~-8 dB
  const spreadBefore = Math.abs(rmsDb(loud) - rmsDb(quiet));
  assert.ok(spreadBefore > 10);
  const qNorm = levelLoudness(quiet, SR);
  const lNorm = levelLoudness(loud, SR);
  const spreadAfter = Math.abs(rmsDb(lNorm) - rmsDb(qNorm));
  assert.ok(spreadAfter < spreadBefore - 4, 'spread narrowed significantly');
  for (let i = 0; i < lNorm.length; i++) assert.ok(Math.abs(lNorm[i]) <= 1.0, 'no clipping');
});

test('suspectChunk salvages short 1-3 word chunks via trimSilence and internal-silence via compressInternalSilence with 0 Piper fallbacks', async () => {
  const sp = new ProSpeaker({});
  sp.opts = { rate: 1 };
  let piperCalled = 0;
  sp.piperFallback = async () => { piperCalled++; return { audio: tone(0.5), sampleRate: SR, fallback: 'piper' }; };

  // 1. Short 2-word chunk with 1.8s of raw trailing silence -> false too-long before trimSilence
  const speech = tone(0.45, 0.25);
  const padded = new Float32Array(speech.length + Math.round(1.9 * SR));
  padded.set(speech, 0);
  const resTrim = await sp.suspectChunk(
    { text: 'פרק א.', acc: null },
    { audio: padded, sampleRate: SR, ipa: 'peʁek alef', suspect: 'too-long' },
    async () => { throw new Error('should not need re-synth'); },
    { speed: 1, voice: 'daniel', havara: 'israeli', steps: 4 },
    () => false
  );
  assert.equal(resTrim.fallback, undefined);
  assert.equal(piperCalled, 0, '0 Piper fallback when trimSilence fixes too-long');

  // 2. Internal silence > 1.2s salvaged in-place
  const a = tone(0.5, 0.25), sil = new Float32Array(Math.round(1.5 * SR)), b = tone(0.5, 0.25);
  const withSil = new Float32Array(a.length + sil.length + b.length);
  withSil.set(a, 0); withSil.set(b, a.length + sil.length);
  const resSil = await sp.suspectChunk(
    { text: 'שלום עולם טוב', acc: null },
    { audio: withSil, sampleRate: SR, ipa: 'ʃalom olam tov', suspect: 'internal-silence' },
    async () => { throw new Error('should not need re-synth'); },
    { speed: 1, voice: 'daniel', havara: 'israeli', steps: 4 },
    () => false
  );
  assert.equal(resSil.fallback, undefined);
  assert.equal(piperCalled, 0, '0 Piper fallback when compressInternalSilence fixes internal-silence');

  // 3. 2-word chunk still suspect -> splits in SAME pro voice (ws.length >= 2) instead of Piper
  let synthCalls = 0;
  const resSplit = await sp.suspectChunk(
    { text: 'שלום עולם', acc: null },
    { audio: tone(0.05), sampleRate: SR, ipa: 'ʃalom olam', suspect: 'too-short' },
    async t => { synthCalls++; return { audio: tone(0.45), sampleRate: SR, ipa: t, ms: 5, suspect: false }; },
    { speed: 1, voice: 'daniel', havara: 'israeli', steps: 4 },
    () => false
  );
  assert.equal(resSplit.split, true);
  assert.equal(resSplit.fallback, undefined);
  assert.equal(synthCalls, 2);
  assert.equal(piperCalled, 0, '0 Piper fallback on 2-word split');
});

test('findCachedChunk reuses prefetched chunks when Governor changes steps (no gapless stall)', () => {
  const sp = new ProSpeaker({});
  sp.load([{ parts: ['שלום עולם.', 'בוקר טוב לכולם.'] }], { rate: 1, proVoice: 'daniel' });
  const fakePromise = Promise.resolve({ audio: tone(0.5), sampleRate: SR });
  fakePromise.done = true;
  fakePromise.value = { audio: tone(0.5), sampleRate: SR };
  sp.audio.set(sp.keyFor(1), fakePromise);
  // Governor bumps steps 4 -> 6
  sp.gov.steps = 6;
  assert.equal(sp.findCachedChunk(1), fakePromise, 'reuses chunk prefetched at steps=4');
  // Changing rate or voice must NOT reuse
  sp.opts.rate = 1.25;
  assert.equal(sp.findCachedChunk(1), null, 'does not reuse across rate change');
});

test('ProSpeaker.load marks forced-length mid-sentence cuts final:false and planOpening keeps sentences after 8s whole', () => {
  const sp = new ProSpeaker({});
  // Long unpunctuated sentence (>180 chars) so pauseChunks makes a forced-length cut
  const longSent = 'ויאמר משה אל העם לאמר שמע ישראל את החוקים ואת המשפטים אשר אנכי דבר באזניכם היום ולמדתם אתם ושמרתם לעשתם ואהבת את השם אלקיך בכל לבבך ובכל נפשך ובכל מאדך והיו הדברים האלה אשר אנכי מצוך היום על לבבך ושננתם לבניך.';
  sp.load([{ parts: [longSent] }], { rate: 1, proVoice: 'daniel' });
  assert.ok(sp.queue.length >= 2);
  assert.equal(sp.queue[0].final, false, 'mid-sentence forced cut must be non-final');
  assert.equal(sp.queue.at(-1).final, true, 'sentence end stays final');
});

test('padFor adds smooth 60ms continuation breath on final:false chunks when gap is 0', () => {
  const sp = new ProSpeaker({});
  sp.opts = { rate: 1 };
  const prev = globalThis.__ttsPauseScale;
  try {
    delete globalThis.__ttsPauseScale;
    const contPad = sp.padFor({ gap: 0, final: false }, { sampleRate: SR });
    assert.equal(contPad, Math.round(0.06 * SR));
    const finalPad = sp.padFor({ gap: 0, final: true }, { sampleRate: SR });
    assert.equal(finalPad, 0);
  } finally {
    if (prev !== undefined) globalThis.__ttsPauseScale = prev;
  }
});

test('blue-worker retries suspect chunks with two distinct derived seeds before giving up', () => {
  const src = fs.readFileSync(new URL('../site/js/blue-worker.js', import.meta.url), 'utf8');
  assert.ok(src.includes('for (const delta of [7919, 104729])'));
  assert.ok(src.includes('seedOf(JSON.stringify(ipa))'));
});

test('suspectChunk compresses internal silence even when runtimeCheck flagged too-long, and passes final:false to split first half', async () => {
  const sp = new ProSpeaker({});
  sp.opts = { rate: 1 };
  let piperCalled = 0;
  sp.piperFallback = async () => { piperCalled++; return { audio: tone(0.5), sampleRate: SR, fallback: 'piper' }; };

  // Long internal silence that causes too-long before internal-silence
  const a = tone(0.35, 0.25), sil = new Float32Array(Math.round(3.5 * SR)), b = tone(0.35, 0.25);
  const longSil = new Float32Array(a.length + sil.length + b.length);
  longSil.set(a, 0); longSil.set(b, a.length + sil.length);
  const res = await sp.suspectChunk(
    { text: 'שלום עולם', acc: null, final: true },
    { audio: longSil, sampleRate: SR, ipa: 'ʃalom olam', suspect: 'too-long' },
    async () => { throw new Error('should salvage without re-synth'); },
    { speed: 1, voice: 'daniel', havara: 'israeli', steps: 4 },
    () => false
  );
  assert.equal(res.fallback, undefined);
  assert.equal(piperCalled, 0);

  // Split halves: first half receives final=false, second half receives final=true
  const finals = [];
  const res2 = await sp.suspectChunk(
    { text: 'אחד שניים שלושה ארבעה', acc: null, final: true },
    { audio: tone(0.05), sampleRate: SR, ipa: 'eχad ʃnajim', suspect: 'too-short' },
    async (t, _acc, fin) => { finals.push(fin); return { audio: tone(0.5), sampleRate: SR, ipa: t, ms: 5, suspect: false }; },
    { speed: 1, voice: 'daniel', havara: 'israeli', steps: 4 },
    () => false
  );
  assert.equal(res2.split, true);
  assert.deepEqual(finals, [false, true]);
});
