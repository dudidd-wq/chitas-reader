// 1.0.262: regression tests for voice-switching mid-playback and mobile freeze/stall deadlocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runtimeCheck } from '../site/js/pro-checks.js';
import { ProSpeaker, blueTimeouts, schedTimeouts, terminateBlue, workerCrashes } from '../site/js/pro-voice.js';
import { PiperSpeaker } from '../site/js/piper.js';

const SR = 22050;
const tone = (sec, amp = 0.25, freq = 180) =>
  Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => amp * Math.sin(2 * Math.PI * freq * i / SR));

function makeMockAudioEnv({ rejectStreamPlay = false, clockFrozen = false } = {}) {
  const log = [];
  let acCount = 0;
  class AC {
    constructor() {
      this.id = ++acCount;
      this.state = 'running';
      this.currentTime = 0;
      this.destination = { name: 'dest' };
      log.push({ kind: 'ac.new', id: this.id });
    }
    resume() { log.push({ kind: 'ac.resume', id: this.id }); return Promise.resolve(); }
    close() { this.state = 'closed'; log.push({ kind: 'ac.close', id: this.id }); return Promise.resolve(); }
    createBuffer(ch, length, sr) {
      const d = new Float32Array(length);
      return { length, duration: length / sr, sampleRate: sr, copyToChannel: a => d.set(a), getChannelData: () => d };
    }
    createBufferSource() {
      const s = {
        connect: n => { s.out = n; },
        start: at => { log.push({ kind: 'start', at: at ?? 0, dur: s.buffer.duration, out: s.out?.name, src: s }); },
        stop: () => log.push({ kind: 'stop', src: s }),
      };
      return s;
    }
    createMediaStreamDestination() { return { name: 'stream', context: this, stream: { id: 'ms-' + this.id } }; }
  }
  class EL {
    constructor() { this.paused = true; this.srcObject = null; this.src = ''; }
    play() {
      if (this.srcObject && rejectStreamPlay) {
        log.push({ kind: 'el.play.reject', stream: true });
        return Promise.reject(new Error('NotAllowedError'));
      }
      this.paused = false;
      log.push({ kind: 'el.play', stream: !!this.srcObject, blob: !!this.src });
      return Promise.resolve();
    }
    pause() { this.paused = true; }
    setAttribute() {}
    removeAttribute(k) { if (k === 'src') this.src = ''; }
    load() {}
  }
  const before = {
    AudioContext: globalThis.AudioContext,
    Audio: globalThis.Audio,
    HTMLMediaElement: globalThis.HTMLMediaElement,
    URL: globalThis.URL,
  };
  PiperSpeaker.ac = null;
  globalThis.AudioContext = AC;
  globalThis.Audio = EL;
  globalThis.HTMLMediaElement = function () {};
  globalThis.HTMLMediaElement.prototype = { srcObject: null };
  const origCreate = URL.createObjectURL, origRevoke = URL.revokeObjectURL;
  URL.createObjectURL = () => 'blob:mock-wav';
  URL.revokeObjectURL = () => {};
  return {
    log,
    restore() {
      PiperSpeaker.ac = null;
      globalThis.AudioContext = before.AudioContext;
      globalThis.Audio = before.Audio;
      if (before.HTMLMediaElement === undefined) delete globalThis.HTMLMediaElement;
      else globalThis.HTMLMediaElement = before.HTMLMediaElement;
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    },
  };
}

test('runtimeCheck scales expected duration with playback speed (no false suspect at 1.5x–2x or 0.7x)', () => {
  const ipa = 'ʃalom olam bokeʁ tov meod todah ʁabah'; // ~32 phonemes -> ~2.4s at 1x, ~1.2s at 2x
  // At 2x speed, a 0.6s chunk is 0.5 * exp_at_2x -> valid! Without speed scaling it would be < 0.35 * 2.4 = 0.84s (false too-short).
  assert.equal(runtimeCheck(tone(0.65), SR, ipa, 2.0).ok, true);
  assert.equal(runtimeCheck(tone(0.65), SR, ipa, 1.0).reason, 'too-short');
  // At 0.7x speed, a longer utterance is valid.
  assert.equal(runtimeCheck(tone(9.5), SR, ipa, 0.7).ok, true);
  // Still catches genuinely too-short audio at 2x speed.
  assert.equal(runtimeCheck(tone(0.15), SR, ipa, 2.0).reason, 'too-short');
});

test('suspectChunk splits in the same pro voice BEFORE attempting Piper fallback (no mid-playback voice switch)', async () => {
  const sp = new ProSpeaker({});
  sp.opts = { rate: 1 };
  let piperCalled = 0;
  sp.piperFallback = async () => { piperCalled++; return { audio: tone(0.5), sampleRate: SR, fallback: 'piper' }; };
  const calls = [];
  const res = await sp.suspectChunk(
    { text: 'אחד שניים שלושה ארבעה', acc: null },
    { suspect: 'too-short' },
    async t => { calls.push(t); return { audio: tone(0.5), sampleRate: SR, ipa: t, ms: 5, suspect: false }; },
    { speed: 1, voice: 'daniel', havara: 'israeli', steps: 4 },
    () => false
  );
  assert.equal(res.split, true);
  assert.equal(res.fallback, undefined);
  assert.equal(piperCalled, 0, 'must not switch to Piper when splitting in the same pro voice succeeds');
  assert.equal(calls.length, 2);
});

test('mobile MediaStream play() rejection falls back to Blob WAV <audio> in the SAME pro voice (no engine switch)', async () => {
  const env = makeMockAudioEnv({ rejectStreamPlay: true });
  let sp;
  const errors = [];
  try {
    sp = new ProSpeaker({ onError: c => errors.push(c) });
    sp.queue = [{ si: 0, text: 'שלום עולם', gap: 0, frac: 0 }];
    sp.segCount = 1; sp.opts = { rate: 1 }; sp.audio = new Map(); sp.state = 'playing'; sp.played = -1;
    sp.gov = { steps: 4, observe() {}, decide() {} };
    sp.usesForegroundAudio = () => true;
    const v = { audio: tone(0.5), sampleRate: SR, ms: 10, rtf: 0.2 };
    const p = Promise.resolve(v); p.done = true; p.value = v; p.sec = 0.5;
    sp.audio.set(sp.keyFor(0), p);
    sp.fetchChunk = () => p;
    sp.i = 0; sp.token = Symbol(); sp.played = 0;
    sp.playPcm(v, 0, sp.token);
    await new Promise(r => setTimeout(r, 30));
    assert.equal(sp.streamFailed, true, 'marked stream as failed');
    assert.deepEqual(errors, [], 'must not emit pro-play-failed and switch away from pro voice');
    assert.ok(env.log.some(e => e.kind === 'el.play' && e.blob), 'fell back to Blob WAV <audio> in the same pro voice');
  } finally { try { sp?.stop?.(true); } catch {} env.restore(); }
});

test('frozen AudioContext on mobile triggers stall watchdog and recovers to Blob WAV <audio>', async () => {
  const env = makeMockAudioEnv({ clockFrozen: true });
  const prevStall = schedTimeouts.clockStallMs;
  schedTimeouts.clockStallMs = 60;
  let sp;
  const errors = [];
  try {
    sp = new ProSpeaker({ onError: c => errors.push(c) });
    sp.queue = [{ si: 0, text: 'שלום עולם', gap: 0, frac: 0 }];
    sp.segCount = 1; sp.opts = { rate: 1 }; sp.audio = new Map(); sp.state = 'playing'; sp.played = -1;
    sp.gov = { steps: 4, observe() {}, decide() {} };
    sp.usesForegroundAudio = () => true;
    const v = { audio: tone(1.0), sampleRate: SR, ms: 10, rtf: 0.2 };
    const p = Promise.resolve(v); p.done = true; p.value = v; p.sec = 1.0;
    sp.audio.set(sp.keyFor(0), p);
    sp.fetchChunk = () => p;
    sp.i = 0; sp.token = Symbol(); sp.played = 0;
    sp.playPcm(v, 0, sp.token);
    await new Promise(r => setTimeout(r, 150));
    assert.equal(sp.streamFailed, true, 'detected frozen AudioContext clock');
    assert.deepEqual(errors, []);
    assert.ok(env.log.some(e => e.kind === 'el.play' && e.blob), 'recovered seamlessly to Blob WAV <audio>');
  } finally {
    schedTimeouts.clockStallMs = prevStall;
    try { sp?.stop?.(true); } catch {}
    env.restore();
  }
});

test('empty (zero-length) chunk scheduled ahead does not hang scheduledEnded', async () => {
  const env = makeMockAudioEnv();
  let sp;
  try {
    sp = new ProSpeaker({});
    sp.queue = [
      { si: 0, text: 'שלום', gap: 0, frac: 0 },
      { si: 1, text: '...', gap: 0, frac: 0 },
      { si: 2, text: 'עולם', gap: 0, frac: 0 },
    ];
    sp.segCount = 3; sp.opts = { rate: 1 }; sp.audio = new Map(); sp.state = 'playing'; sp.played = -1;
    sp.gov = { steps: 4 };
    sp.usesForegroundAudio = () => false;
    const v0 = { audio: tone(0.5), sampleRate: SR };
    const v1 = { audio: new Float32Array(0), sampleRate: SR };
    const p0 = Promise.resolve(v0); p0.done = true; p0.value = v0; p0.sec = 0.5;
    const p1 = Promise.resolve(v1); p1.done = true; p1.value = v1; p1.sec = 0;
    const p2 = new Promise(() => {}); p2.done = false;
    sp.audio.set(sp.keyFor(0), p0);
    sp.audio.set(sp.keyFor(1), p1);
    sp.audio.set(sp.keyFor(2), p2);
    sp.i = 0; const token = sp.token = Symbol(); sp.played = 0;
    sp.playPcm(v0, 0, token);
    let advanced = 0;
    sp.advanceFromChunk = () => { advanced++; };
    env.log.find(e => e.kind === 'start').src.onended();
    assert.equal(advanced, 1, 'must advance past the empty chunk instead of hanging');
    assert.equal(sp.i, 1, 'advanced index covers the empty chunk so next is chunk 2');
  } finally { try { sp?.cut?.(); } catch {} env.restore(); }
});

test('hung BlueV3 worker is terminated by watchdog, respawned cleanly, and retried once; stop() clears wedged worker', async () => {
  const prevInit = blueTimeouts.initMs, prevStall = blueTimeouts.stallMs;
  blueTimeouts.initMs = 200; blueTimeouts.stallMs = 60;
  const origWorker = globalThis.Worker;
  let spawned = 0, terminated = 0;
  class HangingThenHealthyWorker {
    constructor() { this.id = ++spawned; }
    postMessage(m) {
      if (m.type === 'init') {
        setTimeout(() => this.onmessage?.({ data: { type: 'ready', ms: 5, threads: 1, coi: false } }), 5);
      } else if (m.type === 'synth') {
        // Worker #1 hangs forever on synth; Worker #2 succeeds immediately
        if (this.id === 1) return;
        setTimeout(() => this.onmessage?.({
          data: { type: 'audio', id: m.id, audio: tone(0.4), sampleRate: SR, ipa: 'ʃalom', ms: 10, suspect: false, unknown: [] },
        }), 5);
      }
    }
    terminate() { terminated++; }
  }
  globalThis.Worker = HangingThenHealthyWorker;
  workerCrashes.n = 0;
  terminateBlue('released');
  try {
    const sp = new ProSpeaker({});
    sp.load([{ parts: ['שלום עולם'] }], { rate: 1, proVoice: 'daniel', phonikud: false });
    const res = await sp.fetchChunk(0);
    assert.ok(res.audio.length > 0, 'recovered after hung worker timeout');
    assert.equal(spawned, 2, 'respawned a fresh worker after timeout');
    assert.ok(terminated >= 1, 'terminated the hung worker');
    sp.stop(true);
  } finally {
    terminateBlue('released');
    blueTimeouts.initMs = prevInit; blueTimeouts.stallMs = prevStall;
    globalThis.Worker = origWorker;
  }
});
