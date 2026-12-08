// Remote flags (plan §4.4): site/flags.json, fetched on every navigation with cache:'no-store' and a 1.5 s timeout,
// never blocking first paint or the existing player (the saved copy is used until the answer arrives).
//   pro: hidden|beta|default|off – hidden = the code is present and inert, opened only by ?pro-unlock=<code> (a soft gate
//   against accidental exposure, not access control: only the SHA-256 of the code is in the repo);
//   cloud / prepared: on|off; coi: on|off (remote kill switch for cross-origin isolation – the service worker reads it).
// ?safe=1 turns everything new off for this tab.
export const DEFAULT_FLAGS = { pro: 'hidden', cloud: 'on', prepared: 'off', coi: 'on' };
export const UNLOCK_HASH = '357a2a77ba1bd7f44a10e56e1db6886b6add333f6eefca2e4e32510bea2a3c0c';
const KEY = 'flags-v1', UNLOCK = 'pro-unlocked';
export function savedFlags(store = globalThis.localStorage) { try { return { ...DEFAULT_FLAGS, ...JSON.parse(store.getItem(KEY) || '{}') }; } catch { return { ...DEFAULT_FLAGS }; } }
export function sanitizeFlags(f) {
  const o = { ...DEFAULT_FLAGS };
  if (['hidden', 'beta', 'default', 'off'].includes(f?.pro)) o.pro = f.pro;
  for (const k of ['cloud', 'prepared', 'coi']) if (['on', 'off'].includes(f?.[k])) o[k] = f[k];
  return o;
}
export async function refreshFlags({ fetchFn = globalThis.fetch, store = globalThis.localStorage, timeout = 1500, url = 'flags.json' } = {}) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null, t = setTimeout(() => ctl?.abort(), timeout);
  try { const r = await fetchFn(url, { cache: 'no-store', signal: ctl?.signal }); if (!r.ok) return savedFlags(store); const f = sanitizeFlags(await r.json()); store.setItem(KEY, JSON.stringify(f)); return f; }
  catch { return savedFlags(store); } finally { clearTimeout(t); }
}
async function sha256hex(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
/** ?pro-unlock=<code> on this URL: remembered on the device when the code's hash matches. Returns true if unlocked now. */
export async function handleUnlock(href = globalThis.location?.href, store = globalThis.localStorage) {
  const u = new URL(href); const code = u.searchParams.get('pro-unlock'); if (!code) return false;
  const ok = (await sha256hex(code)) === UNLOCK_HASH; if (ok) store.setItem(UNLOCK, '1');
  return ok;
}
export const safeMode = (href = globalThis.location?.href, ss = globalThis.sessionStorage) => { try { if (new URL(href).searchParams.get('safe') === '1') ss.setItem('safe', '1'); return ss.getItem('safe') === '1'; } catch { return false; } };
/** Is the pro voice UI available on this device? */
export function proVisible(flags = savedFlags(), store = globalThis.localStorage, safe = safeMode()) {
  if (safe || flags.pro === 'off') return false;
  if (flags.pro === 'beta' || flags.pro === 'default') return true;
  try { return store.getItem(UNLOCK) === '1'; } catch { return false; }
}
export const lockPro = (store = globalThis.localStorage) => store.removeItem(UNLOCK);
