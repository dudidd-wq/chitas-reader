// 1.0.261: pro read-aloud flows continuously from chunk to chunk (no hiccups at chunk boundaries).
// Root causes fixed: (1) every BlueV3 chunk carried ~0.1-0.2 s leading and ~0.06-0.45 s trailing silence;
// (2) each chunk started only after the previous one's 'ended' event, and on phones every chunk was a new Blob URL in
// the <audio> element (src swap + decode), which added ~50-75 ms of silence at every boundary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trimSilence, ProSpeaker } from '../site/js/pro-voice.js';
import { PiperSpeaker } from '../site/js/piper.js';

const SR = 22050;
const tone = (sec, amp = 0.3, freq = 180) => Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => amp * Math.sin(2 * Math.PI * freq * i / SR));
const silence = sec => new Float32Array(Math.round(sec * SR));
function cat(...parts) { const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; }
const secs = n => n / SR;

test('trimSilence removes leading/trailing silence down to a short margin and keeps the speech', () => {
  const a = cat(silence(0.15), tone(1.0), silence(0.3));
  const b = trimSilence(a, SR);
  const removed = secs(a.length - b.length);
  assert.ok(removed > 0.38 && removed < 0.43, 'removed ' + removed);
  const peak = x => Math.max(...Array.from(x, Math.abs));
  assert.ok(Math.abs(peak(a) - peak(b)) < 1e-6);
  assert.ok(b.length > SR * 1.0);
});

test('trimSilence keeps internal pauses, silent audio, empty audio and already-tight edges', () => {
  const inner = cat(tone(0.4), silence(0.25), tone(0.4));
  assert.equal(trimSilence(inner, SR).length, inner.length, 'no edge silence: unchanged');
  const withInner = cat(silence(0.1), inner, silence(0.1));
  const t = trimSilence(withInner, SR);
  assert.ok(t.length < withInner.length && t.length >= inner.length, 'edges trimmed, inner pause kept');
  const quiet = new Float32Array(1000);
  assert.equal(trimSilence(quiet, SR), quiet);
  assert.equal(trimSilence(new Float32Array(0), SR).length, 0);
});

test('trimSilence: a cut edge starts and ends near zero (no click)', () => {
  const a = cat(silence(0.2), tone(0.5, 0.3, 997), silence(0.2));
  const b = trimSilence(a, SR);
  assert.ok(Math.abs(b[0]) < 1e-6 && Math.abs(b[b.length - 1]) < 1e-6);
});

function fakeEnv() {
  const log = [];
  const saved = {};
  const set = (k, v) => { saved[k] = v === undefined ? undefined : globalThis[k]; Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); saved['has_' + k] = true; };
  class AC {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = { name: 'dest' }; }
    resume() { return Promise.resolve(); }
    createBuffer(ch, length, sr) { const d = new Float32Array(length); return { length, duration: length / sr, sampleRate: sr, copyToChannel: a => d.set(a), getChannelData: () => d }; }
    createBufferSource() { const s = { connect: n => { s.out = n; }, start: at => { log.push({ kind: 'start', at: at ?? 0, dur: s.buffer.duration, out: s.out?.name, src: s }); }, stop: () => log.push({ kind: 'stop', src: s }) }; return s; }
    createMediaStreamDestination() { return { name: 'stream', stream: { id: 'ms' } }; }
  }
  class EL { constructor() { this.paused = true; this.srcObject = null; this.src = ''; } play() { this.paused = false; log.push({ kind: 'el.play', stream: !!this.srcObject }); return Promise.resolve(); } pause() { this.paused = true; } setAttribute() {} removeAttribute() {} load() {} }
  const before = { AudioContext: globalThis.AudioContext, Audio: globalThis.Audio, HTMLMediaElement: globalThis.HTMLMediaElement, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
  PiperSpeaker.ac = null; globalThis.AudioContext = AC; globalThis.Audio = EL;
  globalThis.HTMLMediaElement = function () {};
  globalThis.HTMLMediaElement.prototype = { srcObject: null };
  return { log, restore() { PiperSpeaker.ac = null; globalThis.AudioContext = before.AudioContext; globalThis.Audio = before.Audio; if (before.HTMLMediaElement === undefined) delete globalThis.HTMLMediaElement; else globalThis.HTMLMediaElement = before.HTMLMediaElement; } };
}

function speaker(chunks, ready) {
  const sp = new ProSpeaker({});
  sp.queue = chunks.map((c, k) => ({ si: k, text: c.text, gap: c.gap || 0, frac: 0 }));
  sp.segCount = chunks.length; sp.opts = { rate: 1 }; sp.audio = new Map(); sp.state = 'playing'; sp.played = -1;
  sp.gov = { steps: 4 };
  chunks.forEach((c, k) => {
    if (ready(k)) { const v = { audio: tone(c.sec), sampleRate: SR }; const p = Promise.resolve(v); p.done = true; p.value = v; p.sec = c.sec; sp.audio.set(sp.keyFor(k), p); }
    else { const q = new Promise(() => {}); q.done = false; sp.audio.set(sp.keyFor(k), q); }
  });
  sp.fetchChunk = function (k) { return this.audio.get(this.keyFor(k)) || null; };
  return sp;
}

for (const mobile of [false, true]) test(`gapless hand-off on ${mobile ? 'a phone (MediaStream into one <audio>)' : 'desktop (Web Audio)'}: ready chunks are scheduled back to back on the audio clock`, async () => {
  const env = fakeEnv(); let sp;
  try {
    sp = speaker([{ text: 'a', sec: 1.0 }, { text: 'b', sec: 0.8, gap: 0.38 }, { text: 'c', sec: 1.2 }], () => true);
    sp.usesForegroundAudio = () => mobile;
    sp.i = 0; sp.token = Symbol(); sp.played = 0;
    sp.playPcm(await sp.fetchChunk(0), 0, sp.token);
    const starts = env.log.filter(e => e.kind === 'start');
    assert.equal(starts.length, 3, 'all ready chunks scheduled at once');
    assert.ok(Math.abs(starts[1].at - (starts[0].at + starts[0].dur)) < 1e-9, 'b starts exactly when a (plus its gap) ends');
    assert.ok(Math.abs(starts[2].at - (starts[1].at + starts[1].dur)) < 1e-9, 'c starts exactly when b ends');
    assert.ok(Math.abs(starts[1].dur - (0.8 + 0.38)) < 1e-6, 'sentence gap kept');
    if (mobile) {
      assert.ok(starts.every(s => s.out === 'stream'), 'phone output goes through the MediaStream');
      assert.ok(env.log.some(e => e.kind === 'el.play' && e.stream), 'the <audio> element plays the MediaStream');
    } else assert.ok(starts.every(s => s.out === 'dest'));
    sp.cut();
    assert.equal(env.log.filter(e => e.kind === 'stop').length, 3, 'cut/pause/stop stops every scheduled chunk');
    assert.equal(sp.sched, null);
  } finally { try { sp?.cut?.(); } catch {} env.restore(); }
});

test('a chunk that is not rendered yet is not scheduled ahead; when the last scheduled chunk ends playback continues normally', async () => {
  const env = fakeEnv(); let sp;
  try {
    sp = speaker([{ text: 'a', sec: 1.0 }, { text: 'b', sec: 0.8 }], k => k === 0);
    sp.usesForegroundAudio = () => false;
    sp.i = 0; const token = sp.token = Symbol(); sp.played = 0;
    sp.playPcm(await sp.fetchChunk(0), 0, token);
    assert.equal(env.log.filter(e => e.kind === 'start').length, 1);
    let advanced = 0; sp.advanceFromChunk = () => { advanced++; };
    env.log.find(e => e.kind === 'start').src.onended();
    assert.equal(advanced, 1, 'underrun: the usual path fetches and plays the next chunk');
  } finally { try { sp?.cut?.(); } catch {} env.restore(); }
});

test('the end of a chunk followed by an already scheduled chunk does not advance playback (no double start)', async () => {
  const env = fakeEnv(); let sp;
  try {
    sp = speaker([{ text: 'a', sec: 1.0 }, { text: 'b', sec: 0.8 }], () => true);
    sp.usesForegroundAudio = () => false;
    sp.i = 0; const token = sp.token = Symbol(); sp.played = 0;
    sp.playPcm(await sp.fetchChunk(0), 0, token);
    let advanced = 0; sp.advanceFromChunk = () => { advanced++; };
    const starts = env.log.filter(e => e.kind === 'start');
    assert.equal(starts.length, 2);
    starts[0].src.onended();
    assert.equal(advanced, 0);
    starts[1].src.onended();
    assert.equal(advanced, 1);
    assert.equal(sp.i, 1);
  } finally { try { sp?.cut?.(); } catch {} env.restore(); }
});
