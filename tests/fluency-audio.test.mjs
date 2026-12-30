// Fluency fix: prosodic units, loudness, edge trimming, pause table, joins, daily card timing, engine-side pads.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prosodicUnits, baseLength, normalizeLoudness, activeRms, trimSilenceEdges, pauseAfter, PAUSE_SEC, endKind,
  displayCards, alignCards, joinParts, softLimit, dbToLin, linToDb,
} from '../site/js/audio-post.js';
import { renderLesson, speechUnits, levelUnit, phrasesFrom, UNIT_MAX, CARD_MAX } from '../tools/build-daily-audio.mjs';
import { validLesson, DAILY_TIMEOUTS } from '../site/js/daily-audio-client.js';
import { finish, SR as BLUE_SR } from '../site/js/blue-core.js';
import { followMarks, markFraction } from '../site/js/tts-live-hl.js';
import { PiperSpeaker } from '../site/js/piper.js';

const SR = 22050;
const db = x => linToDb(x);
const tone = (sec, amp, sr = SR, f = 180) => Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => amp * Math.sin(2 * Math.PI * f * i / sr));
const cat = (...a) => { const o = new Float32Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const sil = sec => new Float32Array(Math.round(sec * SR));
const W = n => Array.from({ length: n }, (_, i) => 'מִלָּה' + 'אבגדהוזחטיכלמנסעפצקרשת'[i % 22]).join(' ');

// ---------------- prosodic units ----------------
test('prosodicUnits: whole sentences up to the limit, never a 44-letter mid-clause cut', () => {
  const s = W(20) + ', ' + W(4) + '.'; // ~150 base letters, one comma: ONE unit (the old builder cut it 4 times)
  assert.ok(baseLength(s) > 120 && baseLength(s) <= UNIT_MAX);
  assert.deepEqual(prosodicUnits(s).map(u => u.text), [s]);
  const two = W(6) + '. ' + W(5) + '?';
  assert.deepEqual(prosodicUnits(two).map(u => u.text), [W(6) + '.', W(5) + '?']);
});
test('prosodicUnits: a too-long sentence splits at its best-balanced comma, only a comma-free clause is forced', () => {
  const a = W(18), b = W(17), c = W(5);
  const long = `${a}, ${b}, ${c}.`;
  const u = prosodicUnits(long, { max: 200 });
  assert.ok(u.length >= 2);
  assert.equal(u.map(x => x.text).join(' '), long, 'lossless');
  assert.ok(u.slice(0, -1).every(x => /,$/.test(x.text) && !x.forced), 'cut only after a comma');
  assert.ok(u.every(x => baseLength(x.text) <= 200));
  const noComma = W(60) + '.';
  const f = prosodicUnits(noComma, { max: 200 });
  assert.ok(f.length >= 2 && f.slice(0, -1).every(x => x.forced) && !f.at(-1).forced);
  assert.equal(f.map(x => x.text).join(' '), noComma);
  // a one-word piece is glued to its neighbour inside the sentence
  assert.ok(prosodicUnits('מִלָּה, ' + W(3) + '.').length === 1);
});

// ---------------- loudness ----------------
test('normalizeLoudness: active RMS -18 dBFS from -22 and -14 dBFS inputs, ±6 dB clamp, -1 dBFS ceiling, silence untouched', () => {
  for (const inDb of [-22, -14]) {
    const x = cat(sil(0.2), tone(1, dbToLin(inDb) * Math.SQRT2), sil(0.3));
    const { audio } = normalizeLoudness(x, SR);
    assert.ok(Math.abs(db(activeRms(audio, SR).rms) + 18) < 0.3, `from ${inDb}: ${db(activeRms(audio, SR).rms)}`);
  }
  const quiet = tone(1, dbToLin(-34) * Math.SQRT2);
  assert.ok(Math.abs(normalizeLoudness(quiet, SR).gainDb - 6) < 1e-9, 'gain clamped to +6 dB');
  const hot = tone(1, 1.4);
  assert.ok(Math.max(...normalizeLoudness(hot, SR).audio.map(Math.abs)) <= dbToLin(-1) + 1e-9, 'ceiling');
  const near = new Float32Array(4000).fill(0.001);
  assert.equal(normalizeLoudness(near, SR).gainDb, 0, 'near-silence is never boosted');
  assert.ok(Math.abs(softLimit(0.3) - 0.3) < 1e-12, 'linear below the knee');
});
test('levelUnit: consecutive units move at most 3 dB from the previous gain (no jumps), then converge', () => {
  const a = levelUnit(tone(1, dbToLin(-18) * Math.SQRT2), null), b = levelUnit(tone(1, dbToLin(-26) * Math.SQRT2), a.gainDb);
  assert.ok(Math.abs(a.gainDb) < 0.2 && Math.abs(b.gainDb - a.gainDb) <= 3 + 1e-9);
  const c = levelUnit(tone(1, dbToLin(-26) * Math.SQRT2), b.gainDb);
  assert.ok(Math.abs(c.gainDb - 6) < 0.3, 'reaches the target gain on the next unit');
});
test('BlueV3 finish(): chunks rendered 8 dB apart leave the worker within 0.5 dB', () => {
  const mk = amp => Float32Array.from({ length: BLUE_SR }, (_, i) => amp * Math.sin(i / 9) * (i < BLUE_SR * 0.9 ? 1 : 0));
  const a = finish(mk(0.11), 1), b = finish(mk(0.28), 1);
  assert.ok(Math.abs(db(activeRms(a, BLUE_SR).rms) - db(activeRms(b, BLUE_SR).rms)) < 0.5);
  assert.ok(Math.abs(db(activeRms(b, BLUE_SR).rms) + 18) < 0.5);
  assert.equal(finish(mk(0.25), 1, 1, { normalize: false }).length, a.length, 'same trimming either way');
});

// ---------------- edge trim ----------------
test('trimSilenceEdges: model silence removed, weak fricative tail kept, edges exactly 0, kept quiet reported', () => {
  const noise = Float32Array.from({ length: Math.round(0.08 * SR) }, (_, i) => 0.008 * Math.sin(i * 2.7) * Math.cos(i * 1.3)); // ~-35 dB re speech
  const x = cat(sil(0.3), tone(0.6, 0.4), noise, sil(0.4));
  const t = trimSilenceEdges(x, SR);
  assert.equal(t.audio[0], 0); assert.equal(t.audio.at(-1), 0);
  assert.ok(t.leadQuietSec >= 0.01 && t.leadQuietSec <= 0.02, 'lead ' + t.leadQuietSec);
  assert.ok(t.tailQuietSec >= 0.06 && t.tailQuietSec <= 0.08, 'tail ' + t.tailQuietSec);
  const speechEnd = Math.round((0.3 + 0.6 + 0.08) * SR) - Math.round(0.3 * SR - t.leadQuietSec * SR);
  assert.ok(t.activeEnd >= speechEnd - Math.round(0.011 * SR), 'the fricative tail is part of the speech');
  assert.ok(t.audio.length < x.length - 0.5 * SR, 'about 0.6 s of silence removed');
  const silent = new Float32Array(1000);
  assert.equal(trimSilenceEdges(silent, SR).audio, silent);
});

// ---------------- pause table ----------------
test('pause table: comma < semicolon < period < paragraph, total silence (kept margins subtracted), never negative', () => {
  assert.deepEqual(['a,', 'a;', 'a:', 'a.', 'a׃', 'a?', 'a!', 'a'].map(endKind), ['comma', 'semicolon', 'colon', 'period', 'period', 'question', 'exclamation', 'none']);
  assert.ok(PAUSE_SEC.comma >= 0.14 && PAUSE_SEC.comma <= 0.18);
  assert.ok(PAUSE_SEC.semicolon >= 0.24 && PAUSE_SEC.semicolon <= 0.28);
  assert.ok(PAUSE_SEC.period >= 0.34 && PAUSE_SEC.period <= 0.40);
  assert.equal(PAUSE_SEC.paragraph, 0.38);
  assert.ok(Math.abs(pauseAfter('שָׁלוֹם.', { tailQuietSec: 0.07, leadQuietSec: 0.015 }) - (0.37 - 0.085)) < 1e-9);
  assert.equal(pauseAfter('שָׁלוֹם.', { paragraph: true, leadQuietSec: 0 }), 0.38);
  assert.equal(pauseAfter('שָׁלוֹם', { forced: true, tailQuietSec: 0.07 }), 0, 'a forced cut adds no silence beyond the kept tail');
  assert.equal(pauseAfter('a.', { scale: 0 }), 0);
  assert.ok(pauseAfter('a.', { rate: 1.5, leadQuietSec: 0 }) < pauseAfter('a.', { leadQuietSec: 0 }));
});
test('joinParts: pads appended exactly, a zero pad between speech edges is a short equal-power crossfade', () => {
  const a = tone(0.2, 0.3), b = tone(0.2, 0.3);
  const { pcm, starts } = joinParts([{ audio: a, padSamples: 100 }, { audio: b, padSamples: 0 }], SR, { crossfadeSec: 0 });
  assert.equal(pcm.length, a.length + 100 + b.length); assert.equal(starts[1], a.length + 100);
  const x = joinParts([{ audio: a, padSamples: 0 }, { audio: b, padSamples: 0 }], SR);
  const X = Math.round(0.008 * SR);
  assert.equal(x.pcm.length, a.length + b.length - X);
  for (let i = 1; i < x.pcm.length; i++) assert.ok(Math.abs(x.pcm[i] - x.pcm[i - 1]) < 0.1, 'click at ' + i);
});

// ---------------- daily builder ----------------
// a fake voice: every word is a burst whose length follows its letters, 40 ms between words, model silence at the
// edges, and a different level per call (the raw model output varies)
function stubVoice() {
  const calls = []; let k = 0;
  return { sampleRate: SR, calls, async synth(text, opt) {
    calls.push({ text, opt }); const amp = 0.2 * dbToLin([0, 1.5, -1.5, 2, -2][k++ % 5]);
    const parts = [sil(0.25)];
    for (const w of text.split(/\s+/)) { parts.push(tone(0.05 + 0.055 * (w.match(/[א-ת]/g) || []).length, amp)); parts.push(sil(0.04)); }
    parts.push(sil(0.3));
    return { audio: cat(...parts), ipa: '', ids: [] };
  } };
}
const doc = { title: 'תניא', blocks: [
  { id: 'a1', type: 'p', text: W(20) + ', ' + W(5) + '. ' + W(7) + '; ' + W(6) + '.' },
  { id: 'a2', type: 'p', text: W(9) + '.' },
] };
test('daily builder: one synthesis per whole sentence/clause (no 44-letter slices), schema-valid continuous timing', async () => {
  const v = stubVoice();
  const { lesson, pcm } = await renderLesson(doc, 'tanya', '2026-12-31', v);
  assert.ok(validLesson(lesson));
  assert.ok(v.calls.every(c => c.opt.raw === true), 'raw model audio: the builder trims and levels whole units');
  assert.ok(v.calls.some(c => baseLength(c.text) > 120), 'a 150-letter sentence is synthesized in one piece');
  assert.equal(v.calls.length, [...speechUnits(doc, 'tanya')].length);
  assert.ok(lesson.phrases.length > v.calls.length, 'several display cards per unit');
  assert.ok(lesson.phrases.every(p => baseLength([p.line1, p.line2].join(' ')) <= CARD_MAX + 8));
  assert.equal(pcm.length, Math.round(lesson.durationMs * SR / 1000), 'PCM length equals durationMs');
  assert.deepEqual([...new Set(lesson.phrases.map(p => p.segmentId))], ['a1', 'a2']);
});
test('daily builder: uniform loudness across units and table pauses at every join', async () => {
  const v = stubVoice();
  const { lesson, pcm } = await renderLesson(doc, 'tanya', '2026-12-31', v);
  // loudness of each unit's speech (from its first card start to its last card end, by sayIndex/segment groups)
  const units = [...speechUnits(doc, 'tanya')];
  let p = 0; const levels = [];
  for (const u of units) {
    const ph = lesson.phrases.slice(p, p + u.cards.length); p += u.cards.length;
    const a = Math.round(ph[0].startMs * SR / 1000), b = Math.round(ph.at(-1).endMs * SR / 1000);
    levels.push(db(activeRms(pcm.subarray(a, b), SR).rms));
  }
  assert.ok(Math.max(...levels) - Math.min(...levels) < 1.0, 'levels ' + levels.map(x => x.toFixed(2)));
  // silences between speech (>= 100 ms runs): sentence ends ~0.37 s, the paragraph end 0.38 s; nothing above 0.42 s
  const fr = []; const hop = Math.round(SR * 0.005);
  for (let i = 0; i + hop <= pcm.length; i += hop) { let e = 0; for (let j = i; j < i + hop; j++) e += pcm[j] * pcm[j]; fr.push(Math.sqrt(e / hop)); }
  const runs = []; let run = 0;
  for (const r of fr) { if (r < 0.002) run++; else { if (run * 5 >= 100) runs.push(run * 5); run = 0; } }
  assert.ok(runs.length >= units.length - 1, 'runs ' + runs);
  assert.ok(runs.every(ms => ms <= 420), 'no pause longer than the paragraph pause: ' + runs);
  assert.ok(runs.some(ms => ms >= 340 && ms <= 400), 'a sentence pause ~0.37 s: ' + runs);
  assert.ok(runs.some(ms => ms >= 350 && ms <= 420), 'the paragraph pause ~0.38 s: ' + runs);
});
test('daily builder: card boundaries fall in the gaps between words (energy valleys), cards abut exactly', async () => {
  const v = stubVoice();
  const { lesson, pcm } = await renderLesson(doc, 'tanya', '2026-12-31', v);
  for (let i = 1; i < lesson.phrases.length; i++) {
    assert.equal(lesson.phrases[i].startMs, lesson.phrases[i - 1].endMs);
    const s = Math.round(lesson.phrases[i].startMs * SR / 1000);
    const win = pcm.subarray(Math.max(0, s - 110), s + 110); let e = 0; for (const x of win) e += x * x;
    assert.ok(Math.sqrt(e / win.length) < 0.05, `boundary ${i} at ${lesson.phrases[i].startMs} ms is inside a word`);
  }
  assert.equal(lesson.phrases[0].startMs, 0);
  assert.equal(lesson.phrases.at(-1).endMs, lesson.durationMs);
});
test('daily builder: dry run (no voice) still yields valid, strictly increasing integer timings', async () => {
  const { lesson, pcm } = await renderLesson(doc, 'tanya', '2026-12-31', null);
  assert.equal(pcm, null); assert.ok(validLesson(lesson));
  const p = phrasesFrom([{ bounds: [0, 0, 0, 10], cards: [{ line1: 'א', line2: '' }, { line1: 'ב', line2: '' }, { line1: 'ג', line2: '' }], lines: {} }]);
  assert.ok(p.every((x, i) => x.endMs > x.startMs && (!i || x.startMs === p[i - 1].endMs)));
});
test('alignCards: letter-weighted then snapped to the quietest frame nearby', () => {
  const a = cat(tone(0.5, 0.3), sil(0.06), tone(0.5, 0.3));
  const [b] = alignCards(a, SR, [10, 10]);
  assert.ok(b > 0.5 * SR && b < 0.56 * SR, 'snapped into the gap: ' + b / SR);
  assert.deepEqual(displayCards('אבג דהו', 44), ['אבג דהו']);
});
test('daily client: the pre-built lesson is not dropped by sub-second timeouts', () => {
  assert.ok(DAILY_TIMEOUTS.manifestMs >= 3000 && DAILY_TIMEOUTS.lessonMs >= 3000 && DAILY_TIMEOUTS.audioMs >= 60000);
});

// ---------------- on-device players ----------------
test('Piper padFor: punctuation table minus the kept margins; continuation slices get no pause', () => {
  const sp = new PiperSpeaker({}); sp.opts = { rate: 1 };
  const prev = globalThis.__ttsPauseScale; delete globalThis.__ttsPauseScale;
  try {
    sp.queue = [{ si: 0, text: 'אבג דהו,', gap: 0.22 }, { si: 0, text: 'זחט יכל.', gap: 0.38 }, { si: 0, text: 'מנס עפצ', gap: 0 }, { si: 1, text: 'קרש תאב.', gap: 0.38 }];
    const m = { sampleRate: SR, tailQuietSec: 0.07 };
    assert.equal(sp.padFor(sp.queue[0], m), Math.round((0.16 - 0.085) * SR), 'comma');
    assert.equal(sp.padFor(sp.queue[1], m), Math.round((0.37 - 0.085) * SR), 'period');
    assert.equal(sp.padFor(sp.queue[2], m), 0, 'continuation');
    assert.equal(sp.padFor(sp.queue[3], m), Math.round((0.38 - 0.085) * SR), 'paragraph end');
  } finally { if (prev !== undefined) globalThis.__ttsPauseScale = prev; }
});
test('followMarks: pause chunks stay whole (lossless), display slices become marks at letter-weighted times', () => {
  const pause = [{ c: 'אבג דהו זחט, יכל מנס.', gap: 0.38 }, { c: ' עפצ קרש', gap: 0.22 }];
  const follow = [{ id: 'x0', letters: 9 }, { id: 'x1', letters: 6 }, { id: 'x2', letters: 6 }];
  const out = followMarks(pause, follow);
  assert.deepEqual(out.map(x => [x.c, x.gap]), pause.map(x => [x.c, x.gap]));
  assert.equal(out[0].hl.id, 'x0');
  assert.deepEqual(out[0].marks.map(m => m.hl.id), ['x1']);
  const f = markFraction(out[0].c, out[0].marks[0].at);
  assert.ok(f > 0.5 && f < 0.7, 'fraction ' + f);
  assert.deepEqual(followMarks(pause, null).map(x => x.marks), [[], []]);
});
test('Piper playback: 4-chunk look-ahead and gapless pre-scheduling on the audio clock', () => {
  const src = String(PiperSpeaker.prototype.speakCurrent), pre = String(PiperSpeaker.prototype.preschedule);
  assert.ok(src.includes('[1, 2, 3, 4]') && pre.includes('[1, 2, 3, 4]'), 'synthesises 4 chunks ahead');
  assert.ok(src.includes('armPreschedule') && pre.includes('src.start(at)'), 'the next chunk starts exactly at the end time');
  // preschedule joins a ready chunk at endAt (no onended gap) and moves the index
  const started = [];
  const ac = { currentTime: 1, createBuffer: (c, n, r) => ({ duration: n / r, copyToChannel() {} }), createBufferSource: () => ({ connect() {}, start(t) { started.push(t); }, stop() {} }), destination: {} };
  const sp = new PiperSpeaker({}); PiperSpeaker.ac = ac;
  try {
    sp.opts = { rate: 1 }; sp.state = 'playing'; sp.audio = new Map(); sp.i = 0; sp.endAt = 1.5;
    sp.queue = [{ si: 0, text: 'אבג.', gap: 0.38 }, { si: 0, text: 'דהו.', gap: 0.38 }];
    const ready = Promise.resolve(); ready.value = { audio: new Float32Array(2205).fill(0.1), sampleRate: SR, tailQuietSec: 0.07 };
    sp.fetchChunk = i => (i === 1 ? ready : null);
    const token = sp.token = Symbol();
    sp.preschedule(token);
    assert.deepEqual(started, [1.5]); assert.equal(sp.i, 1);
    assert.ok(Math.abs(sp.endAt - (1.5 + (2205 + sp.padFor(sp.queue[1], ready.value)) / SR)) < 1e-9);
    sp.cut();
  } finally { PiperSpeaker.ac = null; }
});
