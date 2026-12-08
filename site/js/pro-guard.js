// Divine-Name runtime guard (plan §4.1.7 C, defence in depth): the last check in the synthesis workers (BlueV3 and the
// cloud worker) before G2P. The reading policy (divine-tts / tts-prep) normally replaces every Name before any text
// reaches a voice; a Name that still arrives written (a new caller, a tool, a bug) is never voiced as written:
//   the Tetragrammaton in any pointing (יהוה, יְהֹוָה, יֱהֹוִה…), the abbreviations ה' / ה׳ / יי / ייי / יְיָ
//   -> הַשֵּׁם (the safe reading for every context). Returns {text, guarded: count}.
// The IPA is checked as well (ipaGuard): a voiced Tetragrammaton (jehov…, jahv…, jəhov…) fails the chunk.
// Pure module, no DOM.
const MARKS = '[\\u0591-\\u05C7]*';
const L = ch => ch + MARKS;
const TETRA = new RegExp('(^|[^\\u05D0-\\u05EA\\u0591-\\u05C7])((?:[ובלכמהש]' + MARKS + '){0,2})(' + L('י') + L('ה') + L('ו') + L('ה') + ')(?![\\u05D0-\\u05EA])', 'g');
const ABBR = new RegExp('(^|[\\s\\u05BE(\\[\\-–—"״“])((?:[ובלכמהש]' + MARKS + '){0,2})(' + L('ה') + "['׳]|" + L('י') + L('י') + '(?:' + L('י') + ')?(?![\\u05D0-\\u05EA]))', 'g');
export const SAFE_NAME = 'הַשֵּׁם';
export function divineGuard(text) {
  let n = 0; const sub = (m, pre, prefix) => { n++; return pre + prefix + SAFE_NAME; };
  const t = String(text).replace(TETRA, sub).replace(ABBR, sub);
  return { text: t, guarded: n };
}
/** true when an IPA string voices the Tetragrammaton as written */
export const ipaGuard = ipa => /(^|[\s,.])j[eəa]?h?o?v[aeiə]|(^|[\s,.])jahv/.test(String(ipa).replace(/ˈ/g, ''));
/** §4.1.7 C: no letter with a geresh may be output as a bare consonant (e.g. וְד׳ -> ved instead of spelling דָּלֶת).
 *  Checks textToIPA trace items [{word, ipa, src}]. Foreign affricates ג׳/ז׳/צ׳/ץ׳ and ת׳ carry their own sound. */
export function gereshGuard(trace = []) {
  for (const item of trace) {
    const w = String(item?.word || ''), ipa = String(item?.ipa || '');
    if (!/['׳]/.test(w) || item?.src === 'spell') continue;
    if (!/[aeiou]/.test(ipa)) return { ok: false, word: w, ipa };
    for (const m of w.matchAll(/([\u05D0-\u05EA])([\u0591-\u05C7]*)['׳]/g)) {
      if (!'גזצץת'.includes(m[1]) && !/[\u05B0-\u05BB\u05C7]/.test(m[2])) return { ok: false, word: w, ipa };
    }
  }
  return { ok: true };
}
/** §4.1.7 C: unpointed לא / לו / אל only via a safe rule or lexicon (never an arbitrary Phonikud vowel).
 *  Returns {niq, src} (replaces invalid predictions on unpointed לא/לו/אל with safe defaults). */
const SAFE_NEG_FORMS = { 'לא': new Set(['לֹא', 'לָא']), 'לו': new Set(['לוֹ', 'לוּ']), 'אל': new Set(['אֶל', 'אַל']) };
export function safeNegationNiqqud(orig, niq, src) {
  if (/[\u05B0-\u05BC\u05C7]/.test(orig)) return { niq, src };
  const sk = String(orig).replace(/[^\u05D0-\u05EA]/g, '');
  const allowed = SAFE_NEG_FORMS[sk];
  if (!allowed || src === 'edit') return { niq, src };
  const clean = String(niq).replace(/[\u0591-\u05AF\u05BD]/g, '');
  if (allowed.has(clean) && (sk !== 'אל' || src === 'voclex' || src === 'rules')) return { niq, src };
  if (sk === 'אל' && allowed.has(clean) && src === 'phonikud') return { niq, src };
  const def = sk === 'לא' ? 'לֹא' : sk === 'לו' ? 'לוֹ' : 'אֶל';
  return { niq: def, src: 'rules' };
}
