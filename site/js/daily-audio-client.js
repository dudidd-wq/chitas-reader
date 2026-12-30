import { Speaker } from './tts.js';

const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const id = s => typeof s === 'string' && /^[a-z][a-z0-9_-]*$/i.test(s);
const label = s => typeof s === 'string' && !!s.trim() && !/[\r\n]/.test(s);
export function validManifest(m) {
  return m?.version === 1 && validDate(m.date) && Array.isArray(m.lessons) &&
    m.lessons.every(x => id(x?.lessonId) && label(x.title) && x.url === m.date + '/' + x.lessonId + '.json') &&
    new Set(m.lessons.map(x => x.lessonId)).size === m.lessons.length;
}

export function validLesson(d) {
  if (!id(d?.lessonId) || !validDate(d.date) || !label(d.title) ||
      !['wav', 'mp3'].some(ext => d.audioUrl === d.lessonId + '.' + ext) ||
      !Array.isArray(d.phrases) || !d.phrases.length) return false;
  let end = 0;
  for (const p of d.phrases) {
    if (p?.startMs !== end || !Number.isSafeInteger(p.endMs) || p.endMs <= end ||
        !label(p.line1) || typeof p.line2 !== 'string' || /[\r\n]/.test(p.line2) ||
        (p.sayIndex != null && (!Number.isSafeInteger(p.sayIndex) || p.sayIndex < 0)) ||
        (p.segmentId != null && !label(p.segmentId))) return false;
    end = p.endMs;
  }
  return end === d.durationMs;
}

export function phraseIndex(phrases, ms) {
  let lo = 0, hi = phrases.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (phrases[mid].startMs <= ms) lo = mid;
    else hi = mid;
  }
  return lo;
}

// Only static public assets. Never send a range based on the reader's position.
const root = new URL('../daily-audio/', import.meta.url);
const options = { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store' };
async function asset(path, timeout) {
  const r = await fetch(new URL(path, root), { ...options, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error('Unpublished');
  return r;
}
/** Fluency fix: the pre-built lesson is the primary, most fluent path. The old 0.7 s / 0.8 s / 6 s limits made a slow
 *  mobile connection silently drop it for on-device synthesis (and the whole MP3, ~5-10 MB, rarely arrived in 6 s). */
export const DAILY_TIMEOUTS = { manifestMs: 4000, lessonMs: 4000, audioMs: 90000 };
export async function loadDailyAudio(date, unit) {
  try {
    const m = await (await asset('manifest.json', DAILY_TIMEOUTS.manifestMs)).json();
    if (!validManifest(m) || m.date !== date) return null;
    const item = m.lessons.find(x => x.lessonId === unit);
    if (!item) return null;
    const d = await (await asset(item.url, DAILY_TIMEOUTS.lessonMs)).json();
    if (!validLesson(d) || d.date !== date || d.lessonId !== unit) return null;
    if (item.audioUrl && item.audioUrl !== date + '/' + d.audioUrl) return null;
    if (item.durationMs != null && item.durationMs !== d.durationMs) return null;
    return d;
  } catch { return null; }
}

export class DailySpeaker extends Speaker {
  usesForegroundAudio() { return true; }
  load(segments, opts, meta) {
    this.meta = meta;
    this.opts = opts;
    this.segEls = segments.map(s => s.el);
    this.segCount = segments.length;
    const { phrases } = opts.daily;
    const indexes = new Map(this.segEls.map((el, i) => [el.dataset.id, i]));
    this.queue = phrases.map((p, i) => ({
      ...p, text: [p.line1, p.line2].join(' ').trim(),
      si: indexes.get(p.segmentId) ?? Math.min(i, segments.length - 1), frac: 0,
    }));
    for (let i = 0, j; i < this.queue.length; i = j) {
      j = i + 1;
      while (this.queue[j]?.si === this.queue[i].si) j++;
      for (let k = i; k < j; k++) this.queue[k].frac = (k - i) / (j - i);
    }
    this.audio = new Audio();
    this.audio.onloadedmetadata = () => {
      if (Math.abs(this.audio.duration * 1000 - opts.daily.durationMs) > 250) this.fallback();
    };
    this.audio.onended = () => {
      if (this.state !== 'playing') return;
      const complete = !this.skipped && Math.abs(this.audio.currentTime * 1000 - opts.daily.durationMs) < 250;
      this.stop();
      this.i = 0;
      if (this.skipped) this.onEnd?.({ complete: false, skipped: true });
      else if (complete) this.onEnd?.({ complete });
      else this.onError?.('daily');
    };
    this.audio.onerror = () => this.fallback();
    this.audio.ontimeupdate = () => this.sync();
  }
  fallback() {
    if (this.state === 'stopped') return;
    this.stop();
    this.onError?.('daily');
  }
  sync() {
    if (this.state !== 'playing') return;
    const i = phraseIndex(this.queue, this.audio.currentTime * 1000);
    if (this.reported === i) return;
    if (this.stopAfterCurrent && this.reported != null) {
      this.stop(); this.onSleepStop?.(); return;
    }
    this.i = this.reported = i;
    const q = this.queue[i];
    this.onSegment(q.si, q.frac, q);
  }
  async play() {
    if (this.state === 'playing') return;
    const token = ++this.generation;
    if (this.state === 'stopped') this.skipped = this.i !== 0;
    this.state = 'playing';
    this.onState?.('playing');
    this.mediaSession(true);
    try {
      if (!this.url) {
        const blob = await (await asset(this.opts.daily.date + '/' + this.opts.daily.audioUrl, DAILY_TIMEOUTS.audioMs)).blob();
        if (token !== this.generation) return;
        this.url = URL.createObjectURL(blob);
        this.audio.src = this.url;
        this.audio.currentTime = this.queue[this.i].startMs / 1000;
      }
      this.setRate(this.opts.rate);
      await this.audio.play();
      const tick = () => {
        if (this.generation !== token) return;
        this.sync();
        requestAnimationFrame(tick);
      };
      tick();
    } catch { if (this.generation === token) this.fallback(); }
  }
  generation = 0;
  setRate(rate) { this.audio.playbackRate = this.opts.rate = rate; }
  setPitch() {} // The published voice is fixed.
  skip(delta) {
    const next = Math.min(this.queue.length - 1, Math.max(0, this.i + delta));
    if (next > this.i) this.skipped = true;
    this.i = next;
    const q = this.queue[next];
    if (this.url) this.audio.currentTime = q.startMs / 1000;
    this.reported = next;
    this.onSegment(q.si, q.frac, q);
  }
  pause() {
    this.generation++;
    this.audio.pause();
    this.state = 'paused';
    if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused';
    this.onState?.('paused');
  }
  stop(silent) {
    this.generation++;
    this.state = 'stopped';
    this.audio.pause();
    if (this.url) {
      URL.revokeObjectURL(this.url);
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    this.url = null;
    this.reported = null;
    this.stopAfterCurrent = false;
    this.mediaSession(false);
    if (!silent) this.onState?.('stopped');
  }
}
