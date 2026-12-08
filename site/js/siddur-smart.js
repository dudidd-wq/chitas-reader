// 1.0.244 "סידור חכם": applies the conditions map (siddur-conditions.js) to one siddur section for a prayer state
// (tefila-state.js). Returns which rows are folded / hidden, the "why" labels, the reader's notes, the replaced texts,
// and resolves the in-line alternatives "(בעשרת ימי תשובה אומרים במקומו – הַשָּׁלוֹם)" in the shown text AND in the
// speech string, so the read-aloud says exactly what is shown.
import { SIDDUR_CONDITIONS, holds } from './siddur-conditions.js';

const HEB_MONTH = { 1: 'ניסן', 2: 'אייר', 3: 'סיוון', 4: 'תמוז', 5: 'מנחם אב', 6: 'אלול', 7: 'תשרי', 8: 'מרחשוון', 9: 'כסלו', 10: 'טבת', 11: 'שבט', 12: 'אדר', 13: 'אדר שני' };
const DOW_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const timeHe = d => d.toLocaleString('he-IL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Notes whose text depends on the day (entries with t: ''). */
function dynamicNote(key, s) {
  if (key === 'shabbat/5' && s.mevarchim && s.nextMonth) {
    const nm = s.nextMonth, leap = nm.isLeapYear ? nm.isLeapYear() : false;
    const name = nm.getMonth() === 12 && leap ? 'אדר ראשון' : HEB_MONTH[nm.getMonth()];
    const prevDay = nm.prev(), two = prevDay.getDate() === 30;
    const on = x => x === 6 ? 'בשבת' : `ביום ${DOW_HE[x]}`;
    const days = two ? `${on(prevDay.getDay())} ו${on(nm.getDay())}` : on(nm.getDay());
    return `היום שבת מברכים: ראש חודש ${name} ${days}.`;
  }
  if (key === 'levana/1' && s.levana) {
    const { from, until } = s.levana;
    const extra = s.m === 7 ? ' בתשרי מקדשים אחרי יום הכיפורים.' : s.m === 5 ? ' באב מקדשים אחרי תשעה באב.' : '';
    return `קידוש לבנה החודש (מנהג חב״ד – שבעה ימים שלמים אחרי המולד): מ${timeHe(from)} עד ${timeHe(until)}.${extra}`;
  }
  if (key === 'omer/1') return s.omer ? `הלילה סופרים ${s.omer} לעומר.` : (s.service === 'maariv' ? '' : '');
  return '';
}

/** The plan for one section: { fold: Map(row → {gid, label, first, last}), hide: Set(row), why: Map(row → text),
 *  notes: Map(row → [text]), subs: Map(row → {t, say}), parens: [{rows:Set, m, w}] }. `state` null = show all. */
export function sectionPlan(book, n, rows, state) {
  const key = `${book}/${n}`, entries = SIDDUR_CONDITIONS[key] || [];
  const fold = new Map(), hide = new Set(), why = new Map(), notes = new Map(), subs = new Map(), parens = [];
  entries.forEach((e, idx) => {
    if (e.sub != null) { if ((state || e.always) && holds(e.w, state || {})) subs.set(e.sub, e); return; }
    if (!state && !e.always) return;                 // show-all: only the fixed Chabad choices (always: 1) apply
    const st = state || {};
    if (e.note != null) {
      if (!holds(e.w, st)) return;
      const t = e.t || dynamicNote(key, st);
      if (t) notes.set(e.note, [...(notes.get(e.note) || []), t]);
      return;
    }
    if (e.paren) { parens.push({ rows: new Set(e.paren), m: e.m, ok: holds(e.w, st) }); return; }
    const [a, z] = e.r; if (z >= rows.length) return;
    const ok = holds(e.w, st);
    const inside = k => fold.has(k) || hide.has(k);
    if (ok) {
      if (e.y && !inside(a)) { let k = a; while (k <= z && rows[k][0] !== 'p') k++; if (k <= z) why.set(k, e.y === 'חנוכה / פורים' ? (st.chanukah ? 'חנוכה' : 'פורים') : e.y); }
      return;
    }
    if (e.h) { for (let k = a; k <= z; k++) if (!fold.has(k)) hide.add(k); return; }
    const gid = `${key}#${idx}`, info = { gid, label: e.l || '', first: a, last: z, need: e.w === 'false' };
    for (let k = a; k <= z; k++) if (!inside(k)) fold.set(k, info);
  });
  return { fold, hide, why, notes, subs, parens };
}

// ---------------- in-line alternatives ----------------
const LABEL_RE = /^\s*(During the Ten Days of Penitence|On Shabbat|During Festivals|On Festivals|On Hoshana Rabbah|On Chol haMoed Sukkot)\s+(add|substitute)\b\s*[-–:]*\s*/i;
const COND = { 'during the ten days of penitence': 'ayt', 'on shabbat': 'shabbat', 'during festivals': 'shabbatFestive', 'on festivals': 'regel', 'on hoshana rabbah': 'hoshanaRabba', 'on chol hamoed sukkot': 'chmSukkot' };
const skel = s => String(s).replace(/<[^>]+>/g, '').replace(/[\u0591-\u05C7]/g, '').replace(/[^\u05D0-\u05EA ]/g, '').replace(/\s+/g, ' ').trim();
const latin = s => /[A-Za-z]{2,}/.test(s.replace(/<[^>]+>/g, ''));
/** Decide every "(…)" group of a paragraph. Returns [{ act: 'keep'|'drop'|'take', inner, mode, n }] in order. */
function decide(h, state, parenRule) {
  const groups = [...h.matchAll(/\(([^()]*)\)/g)];
  const hasShabbatLabel = groups.some(g => /On Shabbat add/i.test(g[1].replace(/<[^>]+>/g, '')));
  return groups.map(g => {
    const raw = g[1], txt = raw.replace(/<\/?i>/g, '');
    const lm = txt.match(LABEL_RE);
    if (lm) {
      const cond = COND[lm[1].toLowerCase()], inner = txt.slice(lm[0].length).replace(/^[-–:\s]+/, '').trim();
      const sk = skel(inner);
      const mode = sk === 'המלך הקדוש' ? 'after' : sk === 'השלום' || sk === 'בשמחה' ? 'before' : 'add';
      return { act: holds(cond, state) ? 'take' : 'drop', inner, mode, n: sk.split(' ').length };
    }
    if (!latin(txt) && skel(txt)) {
      if (parenRule && skel(txt) === parenRule.m) return { act: parenRule.ok ? 'take' : 'drop', inner: txt.trim(), mode: 'add', n: 1 };
      // 1.0.244 r1: a congregational response such as "(אָמֵן)" is never a Shabbat addition
      if (hasShabbatLabel && !/^(אמן|הקהל.*)$/.test(skel(txt))) return { act: holds('shabbat', state) ? 'take' : 'drop', inner: txt.trim(), mode: 'add', n: 1 };
    }
    return { act: 'keep' };
  });
}
/** Apply decisions to one string (display html or speech). `innerOf(i)` gives the inner text in this string. */
function apply(str, dec) {
  let out = '', last = 0, skip = 0, i = 0;
  const re = /\(([^()]*)\)/g; let m;
  const dropWordsAfter = (s, k) => { let t = s; while (k-- > 0) t = t.replace(/^\s*\S+/, ''); return t; };
  const segs = [];
  while ((m = re.exec(str))) { segs.push([m.index, m.index + m[0].length, m[1]]); }
  if (segs.length !== dec.length) return null;
  for (const [a, z, inner0] of segs) {
    let chunk = str.slice(last, a);
    if (skip) { chunk = dropWordsAfter(chunk, skip); skip = 0; }
    out += chunk;
    const d = dec[i++];
    const inner = inner0.replace(/<\/?i>/g, '').replace(LABEL_RE, '').replace(/^[-–:\s]+/, '').trim();
    if (d.act === 'keep') out += str.slice(a, z);
    else if (d.act === 'take') {
      if (d.mode === 'before') out = out.replace(/\S+\s*$/, '');
      if (d.mode === 'after') skip = d.n;
      const glue = /(^|\s)[\u05D0-\u05EA][\u0591-\u05C7]*$/.test(inner); // a lone prefix letter (וּ) joins the next word
      out += inner + (glue ? '\u0000' : '');
    }
    last = z;
  }
  let tail = str.slice(last); if (skip) tail = dropWordsAfter(tail, skip);
  out += tail;
  return out.replace(/\u0000\s*/g, '').replace(/[ \t]{2,}/g, ' ').replace(/\s+([:,.])/g, '$1').replace(/^\s+/, '');
}
/** Resolve in-line alternatives of one paragraph for the state. Returns { html, say } (say undefined when the speech
 *  string could not be aligned – the read-aloud then speaks the displayed text). */
export function resolveInline(h, say, state, parenRule = null) {
  if (!state || typeof h !== 'string' || !h.includes('(')) return { html: h, say };
  const dec = decide(h, state, parenRule);
  if (!dec.some(d => d.act !== 'keep')) return { html: h, say };
  const html = apply(h, dec);
  if (html == null) return { html: h, say };
  let s2;
  if (typeof say === 'string') { s2 = apply(say, dec); if (s2 == null) s2 = undefined; }
  return { html, say: s2 };
}
/** Replace the last word whose letters (without niqqud / stress marks) equal those of `from` by `to`. */
export function replaceLastWord(str, from, to) {
  const want = skel(from), words = str.split(/(\s+)/);
  for (let k = words.length - 1; k >= 0; k--) {
    const w = words[k], core = w.replace(/[,.:;]+$/, '');
    if (skel(core) === want) { words[k] = to + w.slice(core.length); return words.join(''); }
  }
  return str;
}
