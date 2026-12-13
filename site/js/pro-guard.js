// Divine-Name runtime guard (plan §4.1.7 C): a final check for BlueV3, Piper fallback and cloud synthesis.
// The reading policy (divine-tts / tts-prep) normally replaces every Name before any text
// reaches a voice; a Name that still arrives written (a new caller, a tool, a bug) is never voiced as written:
//   the Tetragrammaton in any pointing (יהוה, יְהֹוָה, יֱהֹוִה…), the abbreviations ה' / ה׳ / יי / ייי / יְיָ
//   -> הַשֵּׁם (the safe reading for every context). Returns {text, guarded: count}.
// The IPA is checked as well (ipaGuard): a voiced Tetragrammaton (jehov…, jahv…, jəhov…) fails the chunk.
// Pure module, no DOM.
import { isCitation, LETTER_NAME } from './tts-prep.js';

// Hebrew consonant clusters define the boundaries. Maqaf, paseq, sof pasuq and quotes are punctuation.
const MARK = '[\\u0591-\\u05BD\\u05BF\\u05C1\\u05C2\\u05C4\\u05C5\\u05C7]';
const MARKS = MARK + '*';
const LEFT = '(?<![א-ת]' + MARKS + ')';
const RIGHT = '(?![א-ת]|' + MARK + ')';
const PREFIX = '(?:(?:ו' + MARKS + ')?ד[\\u05B0\\u05B7\\u05BC]+["״“]?|(?:[ובלכמהש]' + MARKS + '["״“]?){0,3})';
const JOIN = '[\\p{Cf}]*';
const TETRA_BODY = [...'יהוה'].map(letter => letter + MARKS).join(JOIN);
const TETRA = new RegExp(LEFT + '(' + PREFIX + ')(' + TETRA_BODY + ')' + RIGHT, 'gu');
const ABBR_HE = new RegExp(LEFT + '(' + PREFIX + ')(ה' + MARKS + JOIN + "['׳]" + MARKS + ')' + RIGHT, 'gu');
const ACCENTS = '\\u0591-\\u05AF\\u05BD\\u05C4\\u05C5';
const YY_PREFIX = '(?:(?:ו' + MARKS + ')?[בלכמהש]' + MARKS + '|ו' + MARKS + ')?';
const ABBR_YY = new RegExp(LEFT + '(' + YY_PREFIX + ')(י[' + ACCENTS + '\\u05B0\\u05BC]*י[' + ACCENTS + '\\u05B7\\u05B8]*(?:י' + MARKS + ')?)' + RIGHT, 'gu');
const NON_NAME_PREV = /^(?:[ובלכמהש])?(?:פרק|פרקים|סימן|סימנים|סעיף|סעיפים|הלכה|הלכות|יום|ימי|אות|אותיות|שנת|משנה|משניות|דף|עמוד|מאמר|פסוק|פרשה|פרשת|קטע|מזמור|שאלה|תשובה|כלל|מדור)$/;
const MONTH_OR_YEAR_NEXT = /^(?:ב?(?:תשרי|חשון|חשוון|מרחשון|מרחשוון|כסלו|כסליו|טבת|שבט|אדר|ניסן|אייר|איר|סיון|סיוון|תמוז|אב|אלול)|ת[קרשת][\u05D0-\u05EA]{0,2}["״][\u05D0-\u05EA])$/;
const WORD = '(?:[א-ת]' + MARKS + ')+';
const CONTEXT_SPACE = '[\\s\\p{Cf}([{"״“\'׳]*';
const PREV_WORD = new RegExp('(' + WORD + ')' + CONTEXT_SPACE + '$', 'u');
const NEXT_WORD = new RegExp('^' + CONTEXT_SPACE + '(' + WORD + '(?:["״]' + WORD + ')?)', 'u');
const tokSkel = s => String(s || '').replace(/[\u0591-\u05C7]/g, '').replace(/[״]/g, '"').replace(/[׳]/g, "'");
const SPOKEN_LETTERS = new Set(Object.values(LETTER_NAME).map(tokSkel));
function isVerseNumber(before, after) {
  if (!/^\s*[)\]]/.test(after)) return false;
  const ref = /[(\[]([^()[\]]{1,84}):\s*$/.exec(before.slice(-90))?.[1];
  if (!ref || !isCitation(ref)) return false;
  const words = tokSkel(ref).trim().split(/\s+/);
  const chapterEnd = words.at(-1);
  return words.length > 1 && (SPOKEN_LETTERS.has(chapterEnd) || /^(?:\d{1,3}|[א-ת]'?|[א-ת]{1,3}"[א-ת])$/.test(chapterEnd));
}
export const SAFE_NAME = 'הַשֵּׁם';
export function divineGuard(text) {
  const original = String(text), matches = [];
  const sub = (_m, prefix, body) => {
    matches.push({ token: prefix + body, body });
    return prefix + SAFE_NAME;
  };
  const t = original.replace(/[\uFB1D-\uFB4F]/g, ch => ch.normalize('NFKD'))
    .replace(TETRA, sub)
    .replace(ABBR_YY, (m, prefix, body, offset, str) => {
      // The unpointed quote of Genesis 24:60 uses the imperative הֲיִי.
      if (m === 'היי' && /^\s+לאלפי\s+רבבה(?![א-ת])/.test(str.slice(offset + m.length))) return m;
      return sub(m, prefix, body);
    })
    .replace(ABBR_HE, (m, prefix, body, offset, str) => {
      // Bare ה' / ה׳ after citation/unit words or before a Hebrew month/year is a numeral/day/letter, not the Name.
      if (!prefix) {
        const before = str.slice(0, offset), after = str.slice(offset + m.length);
        if (isVerseNumber(before, after) || /(?:^|[^א-ת])הוי"$/.test(tokSkel(before.slice(-16)))) return m;
        const prevTok = before.slice(-120).match(PREV_WORD)?.[1];
        const nextTok = after.slice(0, 120).match(NEXT_WORD)?.[1];
        if (NON_NAME_PREV.test(tokSkel(prevTok)) || MONTH_OR_YEAR_NEXT.test(tokSkel(nextTok))) return m;
      }
      return sub(m, prefix, body);
    });
  return { text: matches.length ? t : original, guarded: matches.length, matches };
}
/** Occurrence-specific stress tags belong to the text before substitution. */
export function guardSpeech(text, accents) {
  const g = divineGuard(text);
  return { ...g, accents: g.guarded && accents?.primary ? null : accents };
}
/** true when an IPA string voices the Tetragrammaton as written (Israeli, Ashkenazi, Sephardi, Chabad) */
export const ipaGuard = (ipa, trace = []) => trace.some(t => divineGuard(t.raw || t.word || "").matches.some(m => tokSkel(m.body).replace(/\p{Cf}/gu, '') === "יהוה")) || /(^|[\s,.|])(?:[jy][eəa]?ˈ?hˈ?(?:ojˈ?vˈ?[aeiəo]|[oɔ]ˈ?vˈ?[aeəo]|[oɔ]vˈi|ˈ?vˈ?[aeiəo])|jˈ?ahˈ?vˈ?[aeiəo]?)(?=[\s,.|!?]|$)/.test(String(ipa));
/** §4.1.7 C: no letter with a geresh may be output as a bare consonant (e.g. וְד׳ -> ved instead of spelling דָּלֶת).
 *  Checks textToIPA trace items [{word, raw?, ipa, src}]. Foreign affricates ג׳/ז׳/צ׳/ץ׳ and ת׳ carry their own sound. */
export function gereshGuard(trace = []) {
  for (const item of trace) {
    const raw = String(item?.raw || item?.word || ''), ipa = String(item?.ipa || '');
    if (item?.src === 'spell') continue;
    // Ignore opening single quotes ('לחיות) and enclosed single-quoted words ('שָׁלוֹם' or הַ'נשיא')
    if (/^["״“]*['׳].*['׳][\u0591-\u05C7]*$/.test(raw)) continue;
    if (/(?<![גזצץת])[\u05D0-\u05EA][\u0591-\u05C7]*['׳][\u0591-\u05C7]*[\u05D0-\u05EA].*['׳][\u0591-\u05C7]*$/.test(raw)) continue;
    const check = raw.replace(/^['׳"״“]+/, '');
    if (!/['׳]/.test(check)) continue;
    if (!/[aeiou]/.test(ipa)) return { ok: false, word: raw, ipa };
    // A pointed Hebrew word ending with a closing single quote (לַעְשֵׂר', צַדִּיק', מִי', הֵא', תְּרִיבֵהוּ', אֵל', בְּלִבִּי'") is not a bare-geresh abbreviation.
    const normEnd = check.replace(/([\u05D0-\u05EA][\u0591-\u05C7]*)(['׳])([\u0591-\u05C7]*)(["״]*)$/, '$1$3$2$4');
    const trail = /^([\u05D0-\u05EA\u0591-\u05C7"״]+)['׳]["״]*$/.exec(normEnd);
    if (trail) {
      const cls = trail[1].replace(/["״]/g, '').match(/[\u05D0-\u05EA][\u0591-\u05C7]*/g) || [];
      const n = cls.length, last = cls[n - 1] || '', pen = cls[n - 2] || '', ante = cls[n - 3] || '';
      const FV = /[\u05B1-\u05BB\u05C7]/;
      const hasV = c => FV.test(c) || (c[0] === 'ו' && /\u05BC/.test(c));
      const barePrefix = !/^(?:הֵא|מִי|לִי|שָׁם|כָּל|בֵּן|מִן|בָּא|לָהּ)$/.test(trail[1]) && !hasV(last) && ((n === 2 && /^[ובלכמהש]/.test(pen)) || (n === 3 && cls[0][0] === 'ו' && /^[בלכמהש]/.test(pen)));
      const pointedEnd = !barePrefix && n >= 2 && !/["״]/.test(trail[1]) && (
        hasV(last)
        || (hasV(pen) && (n >= 2))
        || (n >= 3 && pen[0] === 'י' && !/[\u05B0-\u05BB\u05C7]/.test(pen) && /[\u05B4\u05B5\u05B6]/.test(ante))
        || (n >= 3 && pen[0] === 'ו' && /[\u05B9\u05BC]/.test(pen))
      );
      if (pointedEnd) continue;
    }
    for (const m of check.matchAll(/([\u05D0-\u05EA])([\u0591-\u05C7]*)(?<!['׳])['׳](?!['׳])([\u0591-\u05C7]*)(?![\u05D0-\u05EA\u0591-\u05C7])/g)) {
      if (!'גזצץת'.includes(m[1]) && !/[\u05B0-\u05BB\u05C7]/.test(m[2] + m[3])) return { ok: false, word: raw, ipa };
    }
  }
  return { ok: true };
}
export function assertSafeIPA(ipa, trace) {
  if (ipaGuard(ipa, trace)) throw Object.assign(new Error('divine name in IPA'), { code: 'divine-ipa' });
  if (!gereshGuard(trace).ok) throw Object.assign(new Error('bare geresh consonant'), { code: 'geresh-bare' });
}
/** §4.1.7 C: unpointed לא / לו / אל only via a safe vowel guard or lexicon (never an arbitrary Phonikud vowel).
 *  Unpointed אל disambiguation (אֶל / אֵל / אַל) is out of scope (verification/PRO-TTS-NEGATION.md): no hand rules.
 *  Pointed negation/preposition/epithet forms (source or edit) are always preserved and never flipped. */
const SAFE_NEG_FORMS = { 'לא': new Set(['לֹא', 'לָא']), 'לו': new Set(['לוֹ', 'לוּ']), 'אל': new Set(['אֶל', 'אַל']) };
const VOCLEX_NEG_FORMS = { 'לא': new Set(['לֹא', 'לָא']), 'לו': new Set(['לוֹ', 'לוּ']), 'אל': new Set(['אֶל', 'אַל', 'אֵל']) };
const EIN = /^(?:ו?(?:כש|[שדבכלמה])?)אין$/;
// Distinctive local markers, including forms in aram-speech.js. Shared Hebrew words such as הוא are ambiguous.
const ARAM_NEXT = new Set(['הכי', 'היכי', 'נמי', 'מיבעי', 'מבעי', 'איכא', 'ליכא']);
// Finite, unambiguous negation vocabulary. Do not strip arbitrary prefixes:
// כלא (prison), שאל (asked), מלא (full), לאה (Leah/tired), etc. are homographs.
export const NEGATION_NIQQUD = Object.freeze({
  'ללא':'לְלֹא', 'בלוא':'בְּלוֹא', 'דהלא':'דְּהֲלֹא', 'שלאו':'שֶׁלָּאו', 'הלאו':'הַלָּאו', 'ללאו':'לְלָאו', 'כלאו':'כְּלָאו', 'בלאו':'בְּלָאו',
  'באין':'בְּאֵין', 'מאין':'מֵאַיִן', 'לאין':'לְאַיִן', 'כאינו':'כְּאֵינוֹ', 'באינו':'בְּאֵינוֹ',
  'שבלי':'שֶׁבְּלִי', 'הבלתי':'הַבִּלְתִּי', 'מבלתי':'מִבִּלְתִּי', 'בבלתי':'בְּבִלְתִּי', 'לבלי':'לִבְלִי',
  'שלא':'שֶׁלֹּא', 'כשלא':'כְּשֶׁלֹּא', 'ולא':'וְלֹא', 'בלא':'בְּלֹא', 'דלא':'דְּלָא',
  'הלא':'הֲלֹא', 'הלוא':'הֲלוֹא', 'לוא':'לוֹא', 'לאו':'לָאו', 'דלאו':'דְּלָאו',
  'בלי':'בְּלִי', 'ובלי':'וּבְלִי', 'מבלי':'מִבְּלִי', 'בלתי':'בִּלְתִּי', 'לבלתי':'לְבִלְתִּי',
  'בל':'בַּל', 'לבל':'לְבַל', 'פן':'פֶּן', 'ופן':'וּפֶן',
  'אין':'אֵין', 'שאין':'שֶׁאֵין', 'כשאין':'כְּשֶׁאֵין', 'דאין':'דְּאֵין', 'כאין':'כְּאֵין', 'האין':'הַאֵין',
  'אינו':'אֵינוֹ', 'אינה':'אֵינָהּ', 'אינם':'אֵינָם', 'אינן':'אֵינָן', 'איני':'אֵינִי', 'אינך':'אֵינְךָ',
  'אינני':'אֵינֶנִּי', 'איננו':'אֵינֶנּוּ', 'איננה':'אֵינֶנָּה', 'אינכם':'אֵינְכֶם', 'אינכן':'אֵינְכֶן',
  'לית':'לֵית', 'ליתא':'לֵיתָא', 'ליתיה':'לֵיתֵיהּ'
});
function fixedNegation(sk) {
  if (Object.hasOwn(NEGATION_NIQQUD, sk)) return NEGATION_NIQQUD[sk];
  // A conjunction on an already identified word is safe; do not recurse into arbitrary letters.
  if (sk.startsWith('ו') && Object.hasOwn(NEGATION_NIQQUD, sk.slice(1))) {
    const base = NEGATION_NIQQUD[sk.slice(1)];
    return /^[במפּ]/.test(base) ? 'וּ' + base.replace(/^([א-ת][\u0591-\u05BB]*)\u05BC/, '$1') : 'וְ' + base;
  }
  // Relative/temporal clauses on inflected אין retain the negation.
  const m = /^(כש|ש|ד)(אינ[א-ת]+|אין|לית|ליתא|ליתיה)$/.exec(sk);
  if (m && NEGATION_NIQQUD[m[2]]) return ({כש:'כְּשֶׁ', ש:'שֶׁ', ד:'דְּ'})[m[1]] + NEGATION_NIQQUD[m[2]];
  if (sk.startsWith('ו') && /^(?:כש|ש|ד)(?:אינ|לית)/.test(sk.slice(1))) {
    const base = fixedNegation(sk.slice(1));
    if (base) return 'וְ' + base;
  }
  return null;
}
export function safeNegationNiqqud(orig, niq, src, opts = {}) {
  const { next, afterNext, lex, lexRung, aramaicContext = true } = opts;
  if (/[א-ת]["״][א-ת]/.test(orig)) return { niq, src }; // an abbreviation is not a negation skeleton
  const sk = String(orig).replace(/[^\u05D0-\u05EA]/g, '');
  if (src === 'edit' || src === 'source') return { niq, src };
  if (/[\u05B0-\u05BC\u05C7]/.test(orig)) {
    // Already-pointed אל/ואל (e.g. source or edit אַל / אֶל / אֵל) is never flipped.
    if (EIN.test(sk) || ((sk === 'אל' || sk === 'ואל') && /^(?:ו[\u0591-\u05C7]*)?א[\u0591-\u05C7]*[\u05B0-\u05BC\u05C7]/.test(orig))) {
      return { niq: orig, src: 'source' };
    }
    return { niq, src };
  }
  if (EIN.test(sk)) {
    if (/א[\u0591-\u05C7]*\u05B4/.test(niq)) return { niq, src };
    const following = aramaicContext ? tokSkel(next) : '';
    // The pointed Bavli (e.g. Yevamot 79b) attests this entire affirmative expression.
    if (sk === 'אין' && following === 'הכי' && tokSkel(afterNext) === 'נמי') return { niq: 'אִין', src: 'rules' };
    if (ARAM_NEXT.has(following)) {
      // A context-free Hebrew lexicon reading supplies no evidence for this Aramaic use.
      return src === 'voclex' && lexRung === 'uni' ? { niq: orig, src: 'rules' } : { niq, src };
    }
  }
  if (sk === 'לאין' && /^(?:סוף|ערוך)$/.test(tokSkel(next))) return { niq: 'לְאֵין', src: 'rules' };
  const fixed = fixedNegation(sk);
  if (fixed) return { niq: fixed, src: 'rules' };
  if (sk === 'האל' || /^הא[-־]ל$/.test(orig)) return { niq: 'הָאֵל', src: 'rules' }; // spelling separator must not make G2P spell ל as לָמֶד
  if (sk === 'ואל') {
    const bare = s => String(s || '').replace(/^ו[\u0591-\u05C7]*/, '');
    const result = safeNegationNiqqud('אל', bare(niq), src, { lex: bare(lex) });
    return { niq: 'וְ' + result.niq, src: result.src };
  }
  const allowed = SAFE_NEG_FORMS[sk];
  if (!allowed) return { niq, src };
  const clean = String(niq).replace(/[\u0591-\u05AF\u05BD]/g, '');
  if (src === 'voclex' && VOCLEX_NEG_FORMS[sk].has(clean)) return { niq, src };
  if (src === 'rules' && allowed.has(clean)) return { niq, src };
  if (src === 'phonikud' && sk === 'אל' && allowed.has(clean)) return { niq, src };
  const lexClean = lex ? String(lex).replace(/[\u0591-\u05AF\u05BD]/g, '') : '';
  if (lex && VOCLEX_NEG_FORMS[sk].has(lexClean)) return { niq: lex, src: 'voclex' };
  const def = sk === 'לא' ? 'לֹא' : sk === 'לו' ? 'לוֹ' : 'אֶל';
  return { niq: def, src: 'rules' };
}
