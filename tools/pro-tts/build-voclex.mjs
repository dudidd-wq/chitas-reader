// Builds site/voice/pro/voclex.json: the niqqud lexicon for unvocalised words (plan §4.1.3, voc-lex).
// Source: the fully vocalised texts already in site/data (Tanakh, Tehillim, Siddur, Mishneh-Torah-mitzvot vocalised);
// every word whose letters are (nearly) all pointed. Key = consonant skeleton (defective spelling of the source).
// Fallback ladder stored: trigram (n>=5, >=95%) -> bigram (n>=8, >=97%) -> unambiguous unigram (n>=10, >=98%).
// 10% of the passages (by hash) are held out and written to tools/pro-tts/voclex-holdout.json for the precision report.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
const DATA = 'site/data', DIRS = ['torah', 'nach', 'tehillim', 'siddur', 'mitzvot-voc'];
const files = []; const walk = d => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : f.endsWith('.json') && files.push(p); } };
for (const d of DIRS) { try { walk(join(DATA, d)); } catch { /* missing dir */ } }
const strings = []; const collect = v => { if (typeof v === 'string') strings.push(v); else if (Array.isArray(v)) v.forEach(collect); else if (v && typeof v === 'object') Object.values(v).forEach(collect); };
for (const f of files) collect(JSON.parse(readFileSync(f, 'utf8')));
export const clean = s => s.replace(/<[^>]+>/g, ' ').replace(/[\u0591-\u05AF\u05BD\u05C0\u05C3\u05C4\u05C5]/g, '').replace(/\u05BE/g, ' ').normalize('NFC');
const skel = w => w.replace(/[^\u05D0-\u05EA]/g, '');
// a word is taken when it carries a vowel (the passage filter below already requires a vocalised passage)
const pointed = w => /[\u05B0-\u05BB\u05C7]|\u05D5\u05BC/.test(w);
// word-initial dagesh depends on the previous word (dagesh lene after a vowel, dagesh forte after הַ): one canonical
// form per word – ב/כ/פ keep the plosive (modern reading of an isolated word), other letters drop it (no sound change);
// ו keeps it (וּ is a vowel).
const canon = w => { const c = w[0], d = '\u05BC'; if (c === 'ו') return w; const has = w[1] === d || (w[1] && w[2] === d && /[\u05B0-\u05BB\u05C1\u05C2]/.test(w[1]));
  if ('בכפ'.includes(c)) return has ? w : c + d + w.slice(1); return has ? w.replace(d, '') : w; };
const isHold = s => createHash('sha1').update(s).digest()[0] < 26; // ~10%
const negR = new Map(), negRV = new Map();
const afterStrongNeg = new Set(), afterLoVerb = new Set(), vavConv = new Set(), nounCtx = new Set();
const uni = new Map(), bi = new Map(), tri = new Map(); const hold = [];
const inc = (m, k, form) => { let e = m.get(k); if (!e) m.set(k, e = new Map()); e.set(form, (e.get(form) || 0) + 1); };
let words = 0;
for (const raw of strings) {
  const t = clean(raw); const ws = t.match(/[\u05D0-\u05EA][\u05D0-\u05EA\u05B0-\u05C7]*/g) || [];
  if (ws.length < 3) continue;
  if (ws.filter(pointed).length < 0.8 * ws.length) continue; // passage must be vocalised (not a commentary)
  if (isHold(raw)) { if (hold.length < 3000) hold.push(ws.join(' ')); continue; }
  for (let i = 0; i < ws.length; i++) { if (!pointed(ws[i])) continue; const w = ws[i] = canon(ws[i]), k = skel(w); words++;
    if (k === 'אל' && ws[i + 1]) inc(negR, skel(ws[i + 1]), w);
    if (k === 'ואל' && ws[i + 1]) inc(negRV, skel(ws[i + 1]), w.replace(/^ו[\u05B0-\u05C7]*/, ''));
    if (/^ו\u05B7[תי][א-ת]{2,}/.test(w)) vavConv.add(k.slice(1));
    if (i > 0 && /^[תי][א-ת]{2,}$/.test(k)) {
      const prev = ws[i - 1];
      if (/^(?:וְ)?אַל$|^פֶּן$|^וּפֶן$|^בַּל$|^לְבַל$/.test(prev)) afterStrongNeg.add(k);
      if (/^לֹא$|^וְלֹא$/.test(prev) && !/(?:\u05B8ה|\u05BC?וֹ|\u05B4ים|וֹת)$/.test(w)) afterLoVerb.add(k);
      if (/^כָּל$|^שֶׁל$|^בֶּן$|^בַּת$|^מֶלֶךְ$|^אֶל$|^וְאֶל$/.test(prev)) nounCtx.add(k);
    }
    inc(uni, k, w); if (i > 0) inc(bi, skel(ws[i - 1]) + ' ' + k, w); if (i > 1) inc(tri, skel(ws[i - 2]) + ' ' + skel(ws[i - 1]) + ' ' + k, w); }
}
// keep only entries that pass their rung and add information over the rung below
const best = e => { let f = null, c = 0, n = 0; for (const [k, v] of e) { n += v; if (v > c) { c = v; f = k; } } return { f, c, n }; };
const U = {}, B = {}, T = {};
for (const [k, e] of uni) { const { f, c, n } = best(e); if (n >= 10 && c / n >= 0.98) U[k] = f; }
for (const [k, e] of bi) { const { f, c, n } = best(e); const w = k.split(' ')[1]; if (n >= 8 && c / n >= 0.97 && U[w] !== f) B[k] = f; }
for (const [k, e] of tri) { const { f, c, n } = best(e); const p = k.split(' '); if (n >= 5 && c / n >= 0.95 && (B[p[1] + ' ' + p[2]] ?? U[p[2]]) !== f) T[k] = f; }
// Preserve all observed readings: ambiguous right contexts must not erase a possible negation.
const R = Object.fromEntries([...negR].map(([k, e]) => [k, [...e.keys()]]));
const RV = Object.fromEntries([...negRV].map(([k, e]) => [k, [...e.keys()]]));
const verbSet = new Set([...afterStrongNeg, ...afterLoVerb, ...vavConv]);
for (const k of [...verbSet]) {
  if (!afterStrongNeg.has(k) && !afterLoVerb.has(k)) {
    const u = U[k];
    if (u && /(?:\u05B8ה|וֹ|וֹת)$/.test(u.replace(/[\u0591-\u05AF\u05BD\u05BC\u05C1\u05C2]/g, ''))) verbSet.delete(k);
    if (R[k] && !R[k].includes('אַל')) verbSet.delete(k);
  }
}
for (const k of ['תחת', 'תמר', 'יודע', 'בני']) verbSet.delete(k);
const nounSet = new Set([...nounCtx].filter(k => !verbSet.has(k)));
for (const [k, u] of Object.entries(U)) {
  if (/^[תי][א-ת]{2,}$/.test(k) && !verbSet.has(k) && /(?:\u05B8ה|וֹ|וֹת)$/.test(u.replace(/[\u0591-\u05AF\u05BD\u05BC\u05C1\u05C2]/g, ''))) nounSet.add(k);
}
const out = { negR: R, negRV: RV, verbTY: [...verbSet].sort().join(' '), nounTY: [...nounSet].sort().join(' '), version: 3, source: 'site/data vocalised texts (' + DIRS.join(', ') + ')', built: 'tools/pro-tts/build-voclex.mjs', uni: U, bi: B, tri: T };
const js = JSON.stringify(out); writeFileSync('site/voice/pro/voclex.json', js);
writeFileSync('tools/pro-tts/voclex-holdout.json', JSON.stringify(hold));
const sha256 = createHash('sha256').update(js).digest('hex');
const manifest = { url: 'voice/pro/voclex.json?v=' + sha256.slice(0, 12), size: Buffer.byteLength(js), sha256 };
const manifestPath = 'site/js/pro-files.js';
writeFileSync(manifestPath, readFileSync(manifestPath, 'utf8').replace(/export const VOCLEX = .*?;/, 'export const VOCLEX = ' + JSON.stringify(manifest) + ';'));
console.log(JSON.stringify({ files: files.length, words, uni: Object.keys(U).length, bi: Object.keys(B).length, tri: Object.keys(T).length, bytes: js.length, holdout: hold.length }));
