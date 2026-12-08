// Cloud worker (plan §4.3): the only place that reads the Azure key (IndexedDB 'pro-cloud') and the only place that
// talks to the cloud. The page can set or delete the key, and ask whether one is stored – it never gets it back.
// Messages: {type:'setKey', key, region} · {type:'deleteKey'} · {type:'hasKey'} · {type:'synth', id, text, personal, gender, rate}
import { azureSynth, regionOK } from './cloud-core.js';
const DB = 'pro-cloud', ST = 'keys';
const db = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(ST, mode), s = t.objectStore(ST), q = fn(s); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };
self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'setKey') { if (!regionOK(m.region) || !/^[A-Za-z0-9]{20,100}$/.test(m.key || '')) throw Object.assign(new Error('bad key or region'), { code: 'format' }); await tx('readwrite', s => s.put({ key: m.key, region: m.region }, 'azure')); self.postMessage({ type: 'ok', id: m.id }); return; }
    if (m.type === 'deleteKey') { await tx('readwrite', s => s.delete('azure')); self.postMessage({ type: 'ok', id: m.id }); return; }
    if (m.type === 'hasKey') { const v = await tx('readonly', s => s.get('azure')); self.postMessage({ type: 'ok', id: m.id, has: !!v, region: v?.region || null }); return; }
    if (m.type === 'synth') { const v = await tx('readonly', s => s.get('azure')); const r = await azureSynth({ ...m, key: v?.key, region: v?.region }); self.postMessage({ type: 'audio', id: m.id, ...r }, [r.audio.buffer]); return; }
  } catch (e) { self.postMessage({ type: 'error', id: m.id, code: e.code || 'cloud-failed', message: String(e?.message || e) }); }
};
