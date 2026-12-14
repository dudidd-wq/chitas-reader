// Cloud voice for the page (plan §4.3): opt-in (dated), bring-your-own Azure key, never for personal text, never when
// the reader has not opted in. Offline or on any cloud error the speaker falls back to the on-device voice.
import { PiperSpeaker } from './piper.js';
import { analyze, carryPrimary } from './analyzer.js';
import { MAX_REQUEST_CHARS, prepareAzureRequest } from './cloud-core.js';
import { hasUnresolvedEin } from './pro-guard.js';
/** pieces of at most max characters, cut at a sentence end, else a comma, else a space */
export function capPieces(text, max = MAX_REQUEST_CHARS) {
  const out = []; let rest = String(text);
  while (rest.length > max) {
    let cut = -1; for (const re of [/[.!?׃:]\s/g, /[,;]\s/g, /\s/g]) { let m; re.lastIndex = 0; while ((m = re.exec(rest)) && m.index < max) cut = m.index + 1; if (cut > max / 3) break; }
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut);
  }
  if (rest.trim()) out.push(rest.trim());
  return out;
}
function capAzurePiece(text, opts) {
  if (hasUnresolvedEin(text)) return [text];
  try { prepareAzureRequest(text, opts); }
  catch (e) {
    if (e.code === 'too-long') {
      const middle = Math.floor(text.length / 2);
      const left = text.lastIndexOf(' ', middle);
      const cut = left > 0 ? left : text.indexOf(' ', middle);
      if (cut > 0) return capAzurePiece(text.slice(0, cut), opts).concat(capAzurePiece(text.slice(cut + 1), opts));
    }
    // Keep a refused piece whole so the worker can report the error and trigger local fallback.
  }
  return [text];
}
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
export const setCloudOptIn = on => { try { on ? localStorage.setItem(CLOUD_OPTIN_KEY, JSON.stringify({ v: CLOUD_OPTIN_VERSION, at: new Date().toISOString() })) : localStorage.removeItem(CLOUD_OPTIN_KEY); return true; } catch { return false; } };
export const setCloudKey = (key, region) => call({ type: 'setKey', key: String(key).trim(), region: String(region).trim().toLowerCase() });
export const deleteCloudKey = () => call({ type: 'deleteKey' });
export const cloudKeyInfo = () => call({ type: 'hasKey' });
/** Speaker reading through Azure: the same queue and highlighting as the local voices, the text analysed by the pro
 *  analyzer (source niqqud, voc-lex for unpointed words, K14 punctuation); one request per chunk, <= 3,000 characters. */
export class CloudSpeaker extends PiperSpeaker {
  get isPro() { return true; }
  get cloud() { return true; }
  load(segments, opts, meta) {
    super.load(segments, opts, meta); this.personal = !!opts.personal;
    this.queue = this.queue.flatMap(q => {
      const { text } = analyze(q.text, { lex: opts.lex });
      const tagged = q.acc?.primary ? carryPrimary(q.acc.primary, text) : text;
      const parts = capPieces(tagged).flatMap(piece => capAzurePiece(piece, { rate: opts.rate }));
      return parts.map((t, j) => ({ ...q, text: t.replace(/\u05AB/g, ''), acc: q.acc?.primary ? { primary: t } : q.acc,
        frac: q.frac + 1e-6 * j, gap: j === parts.length - 1 ? q.gap : 0 }));
    });
  }
  play() {
    if (!this.queue.length) return false;
    if (this.personal || !cloudOptedIn()) { this.fail('cloud-personal'); return false; }
    if (this.state === 'playing') return true;
    if (!this.usesForegroundAudio()) this.ctx();
    this.state = 'playing'; this.onState?.('playing'); this.mediaSession(true); this.speakCurrent(); return true;
  }
  fetchChunk(i) {
    const q = this.queue[i]; if (!q) return null; const key = i + '@' + (this.opts.rate || 1) + '@' + (this.opts.voiceGender || 'male');
    if (!this.audio.has(key)) {
      const p = hasUnresolvedEin(q.text)
        ? Promise.reject(Object.assign(new Error('undecided pronunciation of אין'), { code: 'ein-unresolved' }))
        : call({ type: 'synth', text: q.text, accents: q.acc, personal: this.personal, gender: this.opts.voiceGender === 'female' ? 'female' : 'male', rate: this.opts.rate || 1 });
      p.catch(() => {}); this.audio.set(key, p);
    }
    return this.audio.get(key);
  }
  async speakCurrent() {
    if (this.state !== 'playing') return;
    if (this.i >= this.queue.length) { this.finish(); return; }
    const i = this.i, q = this.queue[i], token = this.token = Symbol(); this.onSegment?.(q.si, q.frac, q);
    let m; try { m = await this.fetchChunk(i); } catch (e) { if (this.token === token) this.fail('cloud-' + (e.code || 'failed')); return; }
    for (const k of [1, 2]) this.fetchChunk(i + k);
    if (this.token !== token || this.state !== 'playing') return;
    if (!m.audio?.length) {
      if (String(q.text || '').trim()) { this.fail('cloud-empty'); return; }
      this.i++; this.speakCurrent(); return;
    }
    this.playPcm(m, Math.round((q.gap || 0) * m.sampleRate / (this.opts.rate || 1)), token); this.chunkStarted = performance.now();
  }
  fail(code) { super.fail(code === 'piper-play-failed' ? 'cloud-play-failed' : code); }
}
