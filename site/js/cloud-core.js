// Cloud voice core (plan §4.3): Azure Speech, bring-your-own-key only (the reader's own free F0 resource). Pure functions
// used by cloud-worker.js and the tests. No key is ever read by the page: it is stored and used inside the worker.
export const AZURE_VOICES = { male: 'he-IL-AvriNeural', female: 'he-IL-HilaNeural' };
/** only Azure's regional TTS hosts (allowlist in code, §4.3 privacy) */
export const regionOK = r => /^[a-z]{2,20}[0-9]?$/.test(String(r || ''));
export const azureHost = r => { if (!regionOK(r)) throw Object.assign(new Error('bad region'), { code: 'region' }); return `https://${r}.tts.speech.microsoft.com/cognitiveservices/v1`; };
export const ALLOWED_HOSTS = [/^https:\/\/[a-z0-9]+\.tts\.speech\.microsoft\.com\//];
export const allowed = url => ALLOWED_HOSTS.some(re => re.test(url));
import { sanitizeSpeech } from './pro-guard.js';
/** §4.3 caps: one request <= 3,000 characters; a local monthly counter stops at 450,000 (under the F0 free 500K) */
export const MAX_REQUEST_CHARS = 3000, MONTHLY_CAP = 450000;
export const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);
/** usage {month, chars} after adding n characters; throws 'cap' (and adds nothing) when the month would pass the cap */
export function addUsage(usage, n, now = new Date()) {
  const m = monthKey(now), cur = usage?.month === m ? usage.chars : 0;
  if (cur + n > MONTHLY_CAP) throw Object.assign(new Error('monthly cloud cap reached'), { code: 'cap' });
  return { month: m, chars: cur + n };
}
const esc = s => String(s).replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
/** SSML for one chunk; rate as a percentage. The speaker sends the analysed text (analyzer.js: source niqqud, voc-lex,
 *  K14 punctuation), Divine-Name guarded here once more. Per-word <phoneme> tags (§4.3 (א)) are deferred until the F0
 *  calibration – see PRO-TTS-IMPLEMENTATION.md "Deferred". */
export function ssml(text, { gender = 'male', rate = 1 } = {}) {
  const v = AZURE_VOICES[gender === 'female' ? 'female' : 'male'], pct = Math.round((rate - 1) * 100);
  const guarded = sanitizeSpeech(text).text;
  if (guarded.length > MAX_REQUEST_CHARS) throw Object.assign(new Error('request too long'), { code: 'too-long' });
  return `<speak version="1.0" xml:lang="he-IL"><voice name="${v}"><prosody rate="${pct >= 0 ? '+' : ''}${pct}%">${esc(guarded)}</prosody></voice></speak>`;
}
/** 16-bit PCM RIFF -> {audio: Float32Array, sampleRate} */
export function parseWav(buf) {
  const dv = new DataView(buf); if (dv.getUint32(0) !== 0x52494646) throw Object.assign(new Error('not a wav'), { code: 'format' });
  let o = 12, sr = 24000, bits = 16, data = null;
  while (o + 8 <= dv.byteLength) { const id = dv.getUint32(o), sz = dv.getUint32(o + 4, true);
    if (id === 0x666d7420) { sr = dv.getUint32(o + 12, true); bits = dv.getUint16(o + 22, true); }
    else if (id === 0x64617461) { data = [o + 8, Math.min(sz, dv.byteLength - o - 8)]; break; }
    o += 8 + sz + (sz & 1); }
  if (!data || bits !== 16) throw Object.assign(new Error('unsupported wav'), { code: 'format' });
  const n = data[1] >> 1, a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = dv.getInt16(data[0] + 2 * i, true) / 32768;
  return { audio: a, sampleRate: sr };
}
/** One request. Personal text (paste / share / file / Sapach / personal Tehillim) is refused here as a second guard. */
export async function azureSynth({ text, personal, gender, rate, key, region }, fetchFn = fetch) {
  if (personal) throw Object.assign(new Error('personal text is never sent to the cloud'), { code: 'personal' });
  if (!key) throw Object.assign(new Error('no key'), { code: 'no-key' });
  if (String(text).length > MAX_REQUEST_CHARS) throw Object.assign(new Error('request too long'), { code: 'too-long' });
  const url = azureHost(region); if (!allowed(url)) throw Object.assign(new Error('host not allowed'), { code: 'host' });
  const r = await fetchFn(url, { method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'riff-24khz-16bit-mono-pcm' }, body: ssml(text, { gender, rate }), credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('key rejected'), { code: 'auth' });
  if (r.status === 429) throw Object.assign(new Error('quota / rate limit'), { code: 'quota' });
  if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { code: 'http' });
  return parseWav(await r.arrayBuffer());
}
