// 1.0.263: car Bluetooth / steering-wheel MediaSession – seekforward/seekbackward, setPositionState, dynamic metadata.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const voices = [{ name: 'Fake Hebrew', lang: 'he-IL', default: true, localService: true, voiceURI: 'fake' }];
globalThis.window = globalThis;
globalThis.speechSynthesis = {
  getVoices: () => voices, cancel() {}, pause() {}, resume() {}, speaking: false, pending: false,
  addEventListener() {}, removeEventListener() {},
  speak(u) { setTimeout(() => { u.onstart?.({}); setTimeout(() => u.onend?.({}), 5); }, 1); },
};
globalThis.SpeechSynthesisUtterance = function (text) { this.text = text; this.lang = ''; this.rate = 1; this.voice = null; };
globalThis.__ttsMinMsPerChar = 0;
globalThis.__ttsPauseScale = 0;

function installMediaSession({ rejectSeek = false } = {}) {
  const ms = {
    metadata: null, playbackState: 'none', handlers: {}, positions: [],
    setActionHandler(a, fn) { if (rejectSeek && a.startsWith('seek')) throw new TypeError('unsupported'); if (fn) this.handlers[a] = fn; else delete this.handlers[a]; },
    setPositionState(st) {
      if (st) {
        assert.ok(st.duration > 0, 'duration > 0');
        assert.ok(st.position >= 0 && st.position <= st.duration, 'position within [0, duration]');
        assert.ok(st.playbackRate > 0, 'playbackRate > 0');
      }
      this.positions.push(st);
    },
  };
  Object.defineProperty(globalThis, 'navigator', { value: { mediaSession: ms }, configurable: true });
  globalThis.MediaMetadata = function (init) { Object.assign(this, init); };
  return ms;
}

// minimal fake DOM: <div id=rc> h2, seg, seg, h2, <p> seg, seg </p> </div>
function el(tagName, textContent = '', parentElement = null) {
  return { nodeType: 1, tagName, textContent, parentElement, previousElementSibling: null, querySelectorAll: () => [] };
}
function link(children) { children.forEach((c, i) => { c.previousElementSibling = i ? children[i - 1] : null; }); return children; }
function makeDoc() {
  const rc = el('DIV'); rc.id = 'rc';
  const h1 = el('H2', 'בראשית פרק א', rc), s0 = el('DIV', '', rc), s1 = el('DIV', '', rc);
  const h2 = el('H2', 'בראשית פרק ב', rc), p = el('P', '', rc);
  const s2 = el('SPAN', '', p), s3 = el('SPAN', '', p);
  link([h1, s0, s1, h2, p]); link([s2, s3]);
  return [s0, s1, s2, s3];
}

const { Speaker, sectionHeadingFor } = await import('../site/js/tts.js');
const segs = els => (els || [null, null, null, null]).map(e => ({ el: e, parts: ['פסוק ארוך מספיק כדי להיאמר בקול'] }));
const meta = { title: 'חומש – עלייה ראשונה', album: 'י״ב טבת' };
const tick = ms => new Promise(r => setTimeout(r, ms));

test('sectionHeadingFor finds the nearest heading above a segment (direct or inside a paragraph)', () => {
  const [s0, s1, s2, s3] = makeDoc();
  assert.equal(sectionHeadingFor(s0), 'בראשית פרק א');
  assert.equal(sectionHeadingFor(s1), 'בראשית פרק א');
  assert.equal(sectionHeadingFor(s2), 'בראשית פרק ב');
  assert.equal(sectionHeadingFor(s3), 'בראשית פרק ב');
  assert.equal(sectionHeadingFor(null), '');
  assert.equal(sectionHeadingFor(undefined), '');
});

test('seekforward / seekbackward move to the next / previous segment like nexttrack / previoustrack', () => {
  const ms = installMediaSession();
  const sp = new Speaker({});
  sp.load(segs(), { rate: 1 }, meta);
  sp.play();
  assert.equal(typeof ms.handlers.seekforward, 'function');
  assert.equal(typeof ms.handlers.seekbackward, 'function');
  assert.equal(sp.queue[sp.i].si, 0);
  ms.handlers.seekforward({ action: 'seekforward', seekOffset: 10 });
  assert.equal(sp.queue[sp.i].si, 1);
  ms.handlers.seekforward({});
  assert.equal(sp.queue[sp.i].si, 2);
  sp.chunkStarted = 0;   // not a "restart current" case
  ms.handlers.seekbackward({ action: 'seekbackward' });
  assert.equal(sp.queue[sp.i].si, 1);
  ms.handlers.nexttrack();
  assert.equal(sp.queue[sp.i].si, 2);
  sp.stop();
});

test('an unsupported seek action does not break the other handlers', () => {
  const ms = installMediaSession({ rejectSeek: true });
  const sp = new Speaker({});
  sp.load(segs(), { rate: 1 }, meta);
  sp.play();
  assert.equal(typeof ms.handlers.nexttrack, 'function');
  assert.equal(typeof ms.handlers.play, 'function');
  sp.stop();
});

test('setPositionState is updated as segments progress, with valid values', async () => {
  const ms = installMediaSession();
  const seen = [];
  const sp = new Speaker({ onSegment: si => seen.push(si) });
  sp.load(segs(), { rate: 1.25 }, meta);
  sp.play();
  await tick(200);
  assert.ok(ms.positions.length >= 3, 'position reported per segment, got ' + ms.positions.length);
  const pos = ms.positions.map(p => p.position);
  for (let k = 1; k < pos.length; k++) assert.ok(pos[k] >= pos[k - 1], 'position does not go backwards: ' + pos);
  assert.ok(pos.some(p => p >= 2), 'reached later segments: ' + pos);
  assert.ok(ms.positions.every(p => p.duration === 4 && p.playbackRate === 1.25));
  assert.ok(seen.length >= 3, 'app onSegment still called');
  // odd inputs are clamped, never thrown
  sp.state = 'paused';
  sp.mediaProgress(99, 5); sp.mediaProgress(-3, NaN); sp.mediaProgress(undefined, undefined);
  sp.opts.rate = 0; sp.mediaProgress(1, 0.5);
  assert.equal(ms.positions.at(-1).playbackRate, 1);
});

test('MediaMetadata title follows the section / chapter as playback moves', () => {
  const ms = installMediaSession();
  const sp = new Speaker({});
  sp.load(segs(makeDoc()), { rate: 1 }, meta);
  sp.play();
  assert.equal(ms.metadata.title, 'בראשית פרק א');
  assert.equal(ms.metadata.album, meta.title);
  sp.mediaProgress(1, 0);
  assert.equal(ms.metadata.title, 'בראשית פרק א');
  const before = ms.metadata;
  sp.mediaProgress(1, 0.5);
  assert.equal(ms.metadata, before, 'same section: metadata object not replaced');
  sp.i = sp.queue.findIndex(q => q.si === 1);
  ms.handlers.seekforward({});
  assert.equal(sp.queue[sp.i].si, 2);
  assert.equal(ms.metadata.title, 'בראשית פרק ב');
  assert.equal(ms.metadata.artist, 'חת״ת ורמב״ם');
  assert.equal(ms.metadata.artwork[0].src, 'icons/icon-512.png');
  sp.chunkStarted = 0;
  ms.handlers.seekbackward({});
  assert.equal(sp.queue[sp.i].si, 1);
  assert.equal(ms.metadata.title, 'בראשית פרק א');
  sp.stop();
});

test('segments without headings keep the lesson title and album', () => {
  const ms = installMediaSession();
  const sp = new Speaker({});
  sp.load(segs(), { rate: 1 }, meta);
  sp.play();
  sp.mediaProgress(2, 0);
  assert.equal(ms.metadata.title, meta.title);
  assert.equal(ms.metadata.album, meta.album);
  sp.stop();
});

test('service worker is 1.0.263+', () => {
  assert.match(fs.readFileSync(new URL('../site/sw.js', import.meta.url), 'utf8'), /VERSION = '1\.0\.(?:26[3-9]|2[7-9]\d|[3-9]\d\d)'/);
});
