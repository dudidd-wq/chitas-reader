// Cloud voice for the page (plan §4.3): opt-in (dated), bring-your-own Azure key, never for personal text, never when
// the reader has not opted in. Offline or on any cloud error the speaker falls back to the on-device voice.
import { PiperSpeaker } from './piper.js';
export const CLOUD_OPTIN_KEY = 'pro-cloud-optin', CLOUD_OPTIN_VERSION = 'v1-2026-12-08';
let w = null, seq = 0; const pending = new Map();
function worker() {
  if (w) return w;
  w = new Worker(new URL('./cloud-worker.js', import.meta.url), { type: 'module' });
  w.onmessage = ({ data: m }) => { const p = pending.get(m.id); if (!p) return; pending.delete(m.id); m.type === 'error' ? p.rej(Object.assign(new Error(m.message), { code: m.code })) : p.res(m); };
  return w;
}
const call = msg => { const id = ++seq; return new Promise((res, rej) => { pending.set(id, { res, rej }); worker().postMessage({ ...msg, id }); }); };
export const cloudOptedIn = () => { try { return JSON.parse(localStorage.getItem(CLOUD_OPTIN_KEY) || 'null')?.v === CLOUD_OPTIN_VERSION; } catch { return false; } };
export const setCloudOptIn = on => on ? localStorage.setItem(CLOUD_OPTIN_KEY, JSON.stringify({ v: CLOUD_OPTIN_VERSION, at: new Date().toISOString() })) : localStorage.removeItem(CLOUD_OPTIN_KEY);
export const setCloudKey = (key, region) => call({ type: 'setKey', key: String(key).trim(), region: String(region).trim().toLowerCase() });
export const deleteCloudKey = () => call({ type: 'deleteKey' });
export const cloudKeyInfo = () => call({ type: 'hasKey' });
/** Speaker reading through Azure (the same queue, analysis and highlighting as the pro voice; one request per chunk). */
export class CloudSpeaker extends PiperSpeaker {
  get isPro() { return true; }
  get cloud() { return true; }
  load(segments, opts, meta) { super.load(segments, opts, meta); this.personal = !!opts.personal; }
  play() {
    if (!this.queue.length) return false;
    if (this.personal || !cloudOptedIn()) { this.fail('cloud-personal'); return false; }
    if (this.state === 'playing') return true;
    if (!this.usesForegroundAudio()) this.ctx();
    this.state = 'playing'; this.onState?.('playing'); this.mediaSession(true); this.speakCurrent(); return true;
  }
  fetchChunk(i) {
    const q = this.queue[i]; if (!q) return null; const key = i + '@' + (this.opts.rate || 1) + '@' + (this.opts.voiceGender || 'male');
    if (!this.audio.has(key)) { const p = call({ type: 'synth', text: q.text, personal: this.personal, gender: this.opts.voiceGender === 'female' ? 'female' : 'male', rate: this.opts.rate || 1 }); p.catch(() => {}); this.audio.set(key, p); }
    return this.audio.get(key);
  }
  async speakCurrent() {
    if (this.state !== 'playing') return;
    if (this.i >= this.queue.length) { this.finish(); return; }
    const i = this.i, q = this.queue[i], token = this.token = Symbol(); this.onSegment?.(q.si, q.frac, q);
    let m; try { m = await this.fetchChunk(i); } catch (e) { if (this.token === token) this.fail('cloud-' + (e.code || 'failed')); return; }
    for (const k of [1, 2]) this.fetchChunk(i + k);
    if (this.token !== token || this.state !== 'playing') return;
    this.playPcm(m, Math.round((q.gap || 0) * m.sampleRate / (this.opts.rate || 1)), token); this.chunkStarted = performance.now();
  }
}
