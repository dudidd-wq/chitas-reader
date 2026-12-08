// Pro read-aloud analyzer, layer A (plan §4.1): runs on the prepared speech text (tts-prep / divine-tts output, so the
// Divine-Name policy is already applied) and decides, for every word, its niqqud and where that niqqud came from,
// completes punctuation for synthesis only (K14), and cuts the text into synthesis chunks through one function,
// chooseCut() (§4.1.7). Pure module: no DOM, no network. Used by pro-voice.js (main thread) and the tests.
// Niqqud priority (§4.1.8): user edit > source niqqud > Phonikud > voc-lex > rules (the voice's own unvocalised reading).

export const CUT_KINDS = Object.freeze({ HEADING: 'HEADING', COMMA: 'COMMA', PHRASE_OPEN: 'PHRASE_OPEN', RAMP: 'RAMP', K14: 'K14', LONG_CLAUSE: 'LONG_CLAUSE', SHORT_MODE: 'SHORT_MODE' });
/** continuation mark for a non-final chunk (G0 item 7: ',' lowered F0 least at the cut) – never . ! ? ; : */
export const CONT_MARK = ',';
export const SRC = Object.freeze({ EDIT: 'edit', SOURCE: 'source', PHONIKUD: 'phonikud', VOCLEX: 'voclex', RULES: 'rules' });
const PRIORITY = { edit: 5, source: 4, phonikud: 3, voclex: 2, rules: 1 };
/** seconds of audio per IPA character at speed 1 (BlueV3, measured on the G0 sentences; recalibrated by the self-test) */
export const SEC_PER_PH = 0.07;

const RE_MARK = /[\u0591-\u05C7]/g, RE_VOW = /[\u05B0-\u05BC\u05C1\u05C2\u05C7]/;
const VOWELS = /[\u05B0-\u05BB\u05C7]/;
export const stripNiqqud = w => String(w).replace(RE_MARK, '');
export const skel = w => String(w).replace(/[^\u05D0-\u05EA]/g, '');
export const clusters = w => String(w).match(/[\u05D0-\u05EA][\u0591-\u05C7]*/g) || [];
const marksOf = c => c.slice(1).replace(/[\u0591-\u05AF\u05BD]/g, '');

/** 'none' | 'partial' | 'full' – how much of a word is pointed (a final mater letter needs no mark) */
export function niqqudLevel(w) {
  const L = clusters(w); if (!L.length) return 'none';
  const marked = c => RE_VOW.test(c.slice(1));
  const m = L.filter(marked).length;
  if (!m) return 'none';
  // letters that need a mark: not the last, and not a bare א/ה/ו/י (possible mater or silent letter)
  // ... nor a letter whose vowel is carried by the next letter (holam male וֹ, shuruk וּ): שָׁלוֹם, טוּב
  const carried = i => L[i + 1] && L[i + 1][0] === 'ו' && /[\u05B9\u05BC]/.test(L[i + 1].slice(1)) && !VOWELS.test(L[i + 1].slice(1).replace('\u05B9', ''));
  const need = L.slice(0, -1).filter((c, i) => marked(c) || (!'אהוי'.includes(c[0]) && !carried(i)));
  return need.every(marked) || m >= Math.ceil(0.8 * need.length) ? 'full' : 'partial';
}

/** Letter-by-letter merge (§4.1.2): every mark already in the source stays; the prediction only fills letters without
 *  any mark. A different vowel predicted for a pointed letter is a conflict: the text wins and the conflict is logged.
 *  Returns null when the base letters differ (never merge misaligned words). */
export function mergeNiqqud(src, pred) {
  const A = clusters(src), B = clusters(pred);
  if (A.length !== B.length || A.some((c, i) => c[0] !== B[i][0])) return null;
  const conflicts = []; let out = '';
  A.forEach((c, i) => {
    const a = marksOf(c), b = marksOf(B[i]);
    if (RE_VOW.test(a)) { if (b && VOWELS.test(b) && (a.match(VOWELS) || [''])[0] !== (b.match(VOWELS) || [''])[0]) conflicts.push({ i, src: c, pred: B[i] }); out += c; }
    else out += c[0] + b + a;
  });
  return { word: out, conflicts };
}

// ---------------- voc-lex (§4.1.3) ----------------
const HOLAM = '\u05B9', QUBUTS = '\u05BB', HIRIQ = '\u05B4', DAGESH = '\u05BC';
/** Skeleton variants of a plene word with optional matres removed (ו after a consonant, י – never the first letter,
 *  doubled וו/יי to one), each with the list of removed positions. Exact surface first. */
export function materVariants(word) {
  const s = skel(word), out = [{ key: s, removed: [] }], pos = [];
  for (let i = 1; i < s.length - 1; i++) if (s[i] === 'ו' || s[i] === 'י') pos.push(i);
  const P = pos.slice(0, 4);
  for (let mask = 1; mask < (1 << P.length); mask++) {
    const rm = P.filter((_, j) => mask & (1 << j));
    if (rm.some((p, j) => j && rm[j - 1] === p - 1 && s[p] !== s[p - 1])) continue; // two different adjacent matres: no
    out.push({ key: [...s].filter((_, i) => !rm.includes(i)).join(''), removed: rm });
  }
  return out;
}
/** Map a defective-spelling vocalised form onto the user's plene letters. A removed ו takes the holam / qubuts of the
 *  letter before it (וֹ / וּ); a removed י requires a hiriq before it and stays bare. Returns null if the vowel does not
 *  fit the mater (so איש never takes אֵשׁ, עיר never עֵר). */
export function projectMatres(word, form, removed) {
  const s = skel(word), C = clusters(form).map(c => c.replace(/[\u0591-\u05AF\u05BD]/g, ''));
  if (C.length !== s.length - removed.length) return null;
  const out = []; let k = 0;
  for (let i = 0; i < s.length; i++) {
    if (!removed.includes(i)) { out.push(C[k++]); continue; }
    const prev = out.length - 1; if (prev < 0) return null;
    const pm = out[prev];
    if (s[i] === 'ו') {
      if (s[i - 1] === 'ו' && !removed.includes(i - 1)) { out.push('ו'); continue; } // doubled וו: the second is bare
      if (pm.includes(HOLAM)) { out[prev] = pm.replace(HOLAM, ''); out.push('ו' + HOLAM); }
      else if (pm.includes(QUBUTS)) { out[prev] = pm.replace(QUBUTS, ''); out.push('ו' + DAGESH); }
      else return null;
    } else {
      if (s[i - 1] === 'י' && !removed.includes(i - 1)) { out.push('י'); continue; }
      if (!pm.includes(HIRIQ)) return null;
      out.push('י');
    }
  }
  return out.join('');
}
/** words: unvocalised word strings in order. Returns, per word, {niq, rung} or null. */
export function vocLexLookup(words, lex) {
  if (!lex) return words.map(() => null);
  const keys = []; const res = [];
  words.forEach((w, i) => {
    let hit = null;
    for (const v of materVariants(w)) {
      const p1 = keys[i - 1] ?? skel(words[i - 1] || ''), p2 = keys[i - 2] ?? skel(words[i - 2] || '');
      const tries = [['tri', lex.tri?.[p2 + ' ' + p1 + ' ' + v.key]], ['bi', lex.bi?.[p1 + ' ' + v.key]], ['uni', lex.uni?.[v.key]]];
      for (const [rung, form] of tries) {
        if (!form) continue;
        const niq = v.removed.length ? projectMatres(w, form, v.removed) : form;
        if (niq) { hit = { niq, rung, key: v.key }; break; }
      }
      if (hit) break;
    }
    keys[i] = hit?.key; res.push(hit && { niq: hit.niq, rung: hit.rung });
  });
  return res;
}

// ---------------- negation / boundary rule (§4.1.7) ----------------
const NEG = new Set(['לא', 'אל', 'אין', 'בל', 'בלי', 'לבלתי', 'פן', 'אינו', 'אינה', 'אינם', 'אינן', 'איני', 'אינך', 'אינני', 'לית', 'לאו']);
const NEG_PREFIX = /^(ו|ש|ד|כש|ב|וש|וכש|דל)?/;
export function isNegation(w) {
  const s = skel(w); if (NEG.has(s)) return true;
  for (const p of ['וכש', 'כש', 'וש', 'ו', 'ש', 'ד', 'ב']) if (s.startsWith(p) && NEG.has(s.slice(p.length)) && s.length > p.length) return true;
  return false;
}
void NEG_PREFIX;
const isAbbr = w => /["״׳']/.test(w) && /[\u05D0-\u05EA]/.test(w);
const DIVINE_RE = /^(ה'|ה׳|יהוה|אדני|אלהים|אלקים|אלוקים|הוי"ה|הוי״ה|הויה|השם|ה)$/;
const isDivine = w => { const raw = String(w).replace(/[\u0591-\u05C7]/g, '').replace(/[,;:.]$/, ''); return (/^ה['׳]$/.test(raw) || DIVINE_RE.test(skel(w)) && skel(w) !== 'ה') || /יהו?ה/.test(skel(w)); };
// common construct (nasmach) forms – never cut after them (closed list; the analyzer has no tagger in v1)
const NASMACH = new Set(['בית', 'בני', 'דבר', 'דברי', 'כל', 'בן', 'בת', 'יום', 'ימי', 'שם', 'ספר', 'עם', 'ארץ', 'אנשי', 'מלך', 'מצות', 'מצוות', 'תורת', 'עבודת', 'אהבת', 'יראת', 'קדושת', 'שמחת', 'גדולת', 'בעל', 'בעלי', 'אור', 'נפש', 'רוח', 'פני', 'לפני', 'אחרי', 'על', 'אל', 'עד', 'בין', 'מן', 'את', 'של']);
/** May a chunk boundary fall right after word i (and before i+1)? */
export function boundaryOK(words, i) {
  const w = words[i], n = words[i + 1]; if (w == null || n == null) return true;
  if (isNegation(w)) return false;                       // the negation stays with the next word
  if (isDivine(w) && isDivine(n)) return false;          // inside a Divine Name
  if (/־$/.test(w) || NASMACH.has(skel(w))) return false; // maqaf / construct
  if (isAbbr(w) && /^\d|^[\u05D0-\u05EA]["״׳]/.test(n)) return false;
  return true;
}
const DISCOURSE = ['שנאמר', 'שנא\'', 'כמו שכתוב', 'כמ"ש', 'דהיינו', 'היינו', 'כלומר', 'כי', 'אבל', 'אלא', 'ולכן', 'לפיכך', 'וזהו', 'כמבואר', 'מפני ש', 'הנה'];
const PREP_FREE = new Set(['על', 'עם', 'אצל', 'בין', 'לפני', 'אחרי', 'מפני']);
const isDiscourse = w => DISCOURSE.some(d => !d.includes(' ') && skel(d) === skel(w));
/** prefix approved by its pointing: וְ/וּ/וַ, שֶׁ + dagesh, דְּ, כְּשֶׁ (§4.1.7) */
export function approvedPrefix(w) {
  const c = clusters(w); if (c.length < 2) return false;
  const a = c[0];
  if (a[0] === 'ו' && /[\u05B0\u05B7\u05B8\u05B4\u05B6]/.test(a.slice(1))) return true;
  if (a[0] === 'ו' && a.includes(DAGESH) && !VOWELS.test(a.slice(1))) return true;
  if (a[0] === 'ש' && a.includes('\u05B6') && (c[1].includes(DAGESH) || /[אהחער]/.test(c[1][0]))) return true;
  if (a[0] === 'ד' && a.includes('\u05B0') && a.includes(DAGESH)) return true;
  if (a[0] === 'כ' && a.includes('\u05B0') && c[1][0] === 'ש' && c[1].includes('\u05B6')) return true;
  return false;
}

/** The single source of every cut inside a clause (§4.1.7). words: tokens; [lo, hi]: allowed range of the cut position
 *  (the cut is after word index c); kind: one of CUT_KINDS. Candidates in order: punctuation -> discourse word ->
 *  before an approved prefix -> before a free preposition. Returns {at, tier} or null (then the clause stays whole). */
export function chooseCut(words, lo, hi, kind) {
  if (!Object.values(CUT_KINDS).includes(kind)) throw new Error('chooseCut: unknown kind ' + kind);
  lo = Math.max(0, lo); hi = Math.min(words.length - 2, hi);
  const ok = c => c >= lo && c <= hi && boundaryOK(words, c) && !quoteShort(words, c);
  const tiers = [
    c => /[,;:.]$/.test(words[c]),
    c => isDiscourse(words[c + 1]) || DISCOURSE.some(d => d.includes(' ') && skel(words[c + 1] + ' ' + (words[c + 2] || '')).startsWith(skel(d))),
    c => approvedPrefix(words[c + 1]),
    c => PREP_FREE.has(skel(words[c + 1])) || (skel(words[c + 1]) === 'אל' && clusters(words[c + 1])[0]?.includes('\u05B6')),
  ];
  for (let t = 0; t < tiers.length; t++) { for (let c = hi; c >= lo; c--) if (ok(c) && tiers[t](c)) return { at: c, tier: t, kind }; }
  return null;
}
// a quotation of <= 3 words is never split
function quoteShort(words, c) {
  const open = words.slice(Math.max(0, c - 3), c + 1).some(w => /^["“]/.test(w)) && !words.slice(Math.max(0, c - 3), c + 1).some(w => /["”]$/.test(w));
  return open;
}

// ---------------- K14 punctuation (for synthesis only) ----------------
const Q_OPEN = new Set(['האם', 'מדוע', 'כיצד', 'למה', 'מה', 'מי', 'היכן', 'איך', 'מתי']);
const MA_NOT_Q = /^(ש|זה|זו|שכתוב|כל|טוב)/;
/** Adds '?' to a sentence that opens with a real interrogative, and a comma before a discourse marker that has no
 *  punctuation before it. Never after a negation, inside a Divine Name or a construct. Display text is not touched. */
export function completePunct(text) {
  const sentences = String(text).split(/(?<=[.!?:׃])\s+/);
  return sentences.map(s => {
    const ws = s.split(/\s+/).filter(Boolean); if (!ws.length) return s;
    const first = skel(ws[0]);
    if (Q_OPEN.has(first) && !(first === 'מה' && ws[1] && MA_NOT_Q.test(skel(ws[1]))) && ws.length >= 3 && !/[?!]$/.test(ws[ws.length - 1])) ws[ws.length - 1] = ws[ws.length - 1].replace(/[.׃]?$/, '?');
    for (let i = 1; i < ws.length; i++) if (isDiscourse(ws[i]) && !/[,;:.?!]$/.test(ws[i - 1]) && boundaryOK(ws, i - 1) && i > 2) ws[i - 1] += ',';
    return ws.join(' ');
  }).join(' ');
}

// ---------------- mixed script (T-ANY, K17) ----------------
const RE_URL = /\bhttps?:\/\/\S+|\bwww\.\S+/gi, RE_EMOJI = /\p{Extended_Pictographic}(\uFE0F|\u200D\p{Extended_Pictographic})*/gu;
/** Replace what the Hebrew voice cannot read with something it says: URL -> "קישור", Latin run -> "טקסט באנגלית",
 *  emoji -> removed but reported (visible in the analysis view), any other unknown char -> "תו לא מוכר". Never silent. */
export function scriptPass(text) {
  const notes = [];
  let t = String(text).replace(RE_URL, m => { notes.push({ kind: 'url', text: m }); return ' קישור '; });
  t = t.replace(RE_EMOJI, m => { notes.push({ kind: 'emoji', text: m }); return ' '; });
  t = t.replace(/[A-Za-z][A-Za-z'’\- ]*[A-Za-z]|[A-Za-z]/g, m => { notes.push({ kind: 'latin', text: m }); return ' טקסט באנגלית '; });
  t = t.replace(/[^\u0590-\u05FF\s0-9.,;:!?'"״׳()\-–—\u200f\u200e]/g, m => { notes.push({ kind: 'unknown', text: m }); return ' תו לא מוכר '; });
  return { text: t.replace(/ {2,}/g, ' ').trim(), notes };
}

// ---------------- the analysis of one text ----------------
/** text: prepared speech text. opts: {lex (voc-lex), phonikud: Map word-index -> pointed word (or array), edits: Map
 *  index -> word}. Returns {words:[{orig, niq, src, rung?, estimated}], text (for synthesis), conflicts, notes}. */
export function analyze(text, opts = {}) {
  const sp = scriptPass(text);
  const toks = sp.text.split(/(\s+)/);
  const wordIdx = []; toks.forEach((t, i) => { if (/[\u05D0-\u05EA]/.test(t)) wordIdx.push(i); });
  const bare = wordIdx.map(i => toks[i].replace(/^[^\u05D0-\u05EA]+|[^\u05D0-\u05EA\u0591-\u05C7"״׳']+$/g, ''));
  const lexHits = vocLexLookup(bare.map(stripNiqqud), opts.lex);
  const words = []; const conflicts = [];
  bare.forEach((w, k) => {
    const lvl = niqqudLevel(w); let niq = w, src = lvl === 'none' ? SRC.RULES : SRC.SOURCE, rung;
    const edit = opts.edits?.get?.(k); const ph = opts.phonikud?.get?.(k) ?? opts.phonikud?.[k];
    if (edit) { niq = edit; src = SRC.EDIT; }
    else if (lvl !== 'full' && ph) { const m = mergeNiqqud(w, ph); if (m) { niq = m.word; src = lvl === 'none' ? SRC.PHONIKUD : SRC.SOURCE; conflicts.push(...m.conflicts.map(c => ({ ...c, k }))); } }
    else if (lvl === 'none' && lexHits[k] && !isAbbr(w)) { niq = lexHits[k].niq; src = SRC.VOCLEX; rung = lexHits[k].rung; }
    else if (lvl === 'partial' && lexHits[k]) { const m = mergeNiqqud(w, lexHits[k].niq); if (m) { niq = m.word; rung = lexHits[k].rung; conflicts.push(...m.conflicts.map(c => ({ ...c, k }))); } }
    words.push({ orig: w, niq, src, rung, estimated: src === SRC.RULES || src === SRC.VOCLEX || src === SRC.PHONIKUD });
  });
  const out = toks.slice(); wordIdx.forEach((ti, k) => { out[ti] = toks[ti].replace(bare[k], words[k].niq); });
  return { words, text: completePunct(out.join('')), conflicts, notes: sp.notes };
}
/** keep the higher-priority niqqud when two sources disagree on one word (user edit > source > Phonikud > voc-lex > rules) */
export const wins = (a, b) => (PRIORITY[a] || 0) >= (PRIORITY[b] || 0);

// ---------------- chunk planning (§4.2 opening planner + ramp, LONG_CLAUSE) ----------------
export const estSec = (text, rate = 1, secPerPh = SEC_PER_PH) => stripNiqqud(text).replace(/[^\u05D0-\u05EA]/g, '').length * 1.45 * secPerPh / rate;
/** Split one prepared chunk {text, final?} into synthesis pieces. opening: seconds of audio already planned since
 *  play/skip/setRate (phrase cuts only inside the first 30 s); target: ramp target seconds for this piece. */
export function splitChunk(text, { opening = Infinity, target = 12, rate = 1, heading = false } = {}) {
  const words = text.split(/\s+/).filter(Boolean);
  if (heading) return [{ text, final: true, kind: CUT_KINDS.HEADING }];
  const pieces = []; let start = 0;
  const inOpening = () => opening + pieces.reduce((a, p) => a + estSec(p.text, rate), 0) < 30;
  while (start < words.length) {
    const rest = words.slice(start), dur = estSec(rest.join(' '), rate);
    const tgt = inOpening() ? Math.min(target, 3 + 2 * pieces.length) : 12;
    if (dur <= Math.max(tgt, inOpening() ? 0 : 12)) { pieces.push({ text: rest.join(' '), final: true, kind: pieces.length ? (inOpening() ? CUT_KINDS.RAMP : CUT_KINDS.LONG_CLAUSE) : CUT_KINDS.COMMA }); break; }
    // cut window: [1.2 s, min(3 s, target)] in the opening, else a 6-12 s clause
    let acc = 0, lo = -1, hi = -1; const minS = inOpening() ? 1.2 : 6, maxS = inOpening() ? Math.max(1.2, Math.min(3, tgt)) : 12;
    for (let j = 0; j < rest.length - 1; j++) { acc += estSec(rest[j], rate); if (acc >= minS && lo < 0) lo = j; if (acc <= maxS) hi = j; }
    const kind = inOpening() ? (pieces.length ? CUT_KINDS.RAMP : CUT_KINDS.PHRASE_OPEN) : CUT_KINDS.LONG_CLAUSE;
    const cut = lo >= 0 && hi >= lo ? chooseCut(rest, lo, hi, kind) : null;
    if (!cut) { pieces.push({ text: rest.join(' '), final: true, kind: CUT_KINDS.COMMA, whole: true }); break; }
    pieces.push({ text: rest.slice(0, cut.at + 1).join(' ').replace(/[,;:]$/, ''), final: false, kind });
    start += cut.at + 1;
  }
  return pieces;
}
