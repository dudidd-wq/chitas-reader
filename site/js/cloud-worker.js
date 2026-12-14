// Cloud worker (plan §4.3): the only place that reads the Azure key (IndexedDB 'pro-cloud') and the only place that
// talks to the cloud. The page can set or delete the key, and ask whether one is stored – it never gets it back.
// Messages: {type:'setKey', key, region} · {type:'deleteKey'} · {type:'hasKey'} · {type:'synth', id, text, personal, gender, rate}
import { azureSynth, regionOK, addUsage } from './cloud-core.js';
import { sanitizeSpeech } from './pro-guard.js';
const DB = 'pro-cloud', ST = 'keys';
// one connection per worker (not one per transaction)
let dbP = null;
const db = () => (dbP ??= new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => res(r.result); r.onerror = () => { dbP = null; rej(r.error); }; }));
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(ST, mode), s = t.objectStore(ST), q = fn(s); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };
// Atomically read Azure key and update monthly usage in one readwrite IndexedDB transaction (no look-ahead race).
export async function reserveCloudUsage(len, getDb = db, now = new Date()) {
  const d = await getDb();
  return new Promise((res, rej) => {
    const t = d.transaction(ST, 'readwrite'), s = t.objectStore(ST);
    const rqKey = s.get('azure'), rqUse = s.get('usage');
    let keyObj = null, abortErr = null;
    t.oncomplete = () => res(keyObj);
    t.onerror = () => rej(abortErr || t.error);
    t.onabort = () => rej(abortErr || t.error || new Error('tx aborted'));
    rqUse.onsuccess = () => {
      keyObj = rqKey.result || null;
      if (keyObj?.key) {
        try { s.put(addUsage(rqUse.result, len, now), 'usage'); }
        catch (e) { abortErr = e; t.abort(); }
      }
    };
  });
}
export async function handleCloudMessage(m, { getDb = db, synthFn = azureSynth } = {}) {
  if (m.type === 'setKey') { if (!regionOK(m.region) || !/^[A-Za-z0-9]{20,100}$/.test(m.key || '')) throw Object.assign(new Error('bad key or region'), { code: 'format' }); await tx('readwrite', s => s.put({ key: m.key, region: m.region }, 'azure')); return { type: 'ok', id: m.id }; }
  if (m.type === 'deleteKey') { await tx('readwrite', s => s.delete('azure')); return { type: 'ok', id: m.id }; }
  if (m.type === 'hasKey') { const v = await tx('readonly', s => s.get('azure')), u = await tx('readonly', s => s.get('usage')); return { type: 'ok', id: m.id, has: !!v, region: v?.region || null, usage: u || null }; }
  if (m.type === 'synth') {
    if (m.personal) throw Object.assign(new Error('personal text is never sent to the cloud'), { code: 'personal' });
    // the monthly counter is charged atomically before the request (a failed request still counts – conservative)
    const { text } = sanitizeSpeech(m.text);
    const v = await reserveCloudUsage(Math.max(String(m.text).length, text.length), getDb);
    const r = await synthFn({ ...m, text, key: v?.key, region: v?.region });
    return { type: 'audio', id: m.id, ...r };
  }
}
if (typeof self !== 'undefined' && 'onmessage' in self) {
  self.onmessage = async ({ data: m }) => {
    try {
      const out = await handleCloudMessage(m);
      if (!out) return;
      if (out.type === 'audio') self.postMessage(out, [out.audio.buffer]);
      else self.postMessage(out);
    } catch (e) { self.postMessage({ type: 'error', id: m.id, code: e.code || 'cloud-failed', message: String(e?.message || e) }); }
  };
}
