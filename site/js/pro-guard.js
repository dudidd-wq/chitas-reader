// Divine-Name runtime guard (plan §4.1.7 C, defence in depth): the last check in the synthesis workers (BlueV3 and the
// cloud worker) before G2P. The reading policy (divine-tts / tts-prep) normally replaces every Name before any text
// reaches a voice; a Name that still arrives written (a new caller, a tool, a bug) is never voiced as written:
//   the Tetragrammaton in any pointing (יהוה, יְהֹוָה, יֱהֹוִה…), the abbreviations ה' / ה׳ / יי / ייי / יְיָ
//   -> הַשֵּׁם (the safe reading for every context). Returns {text, guarded: count}.
// The IPA is checked as well (ipaGuard): a voiced Tetragrammaton (jehov…, jahv…, jəhov…) fails the chunk.
// Pure module, no DOM.
const MARKS = '[\\u0591-\\u05C7]*';
const L = ch => ch + MARKS;
const BOUND = '(?:^|[\\s\\u05BE(\\[\\-–—]|(?<![\\u05D0-\\u05EA\\u0591-\\u05C7])["״“\'‘])';
const PRE2 = '(?:(?:(?:ו' + MARKS + ')?ד[\\u05B0\\u05B7\\u05BC]+["״“]?)|(?:[ובלכמהש]' + MARKS + '["״“]?){0,2})';
const TETRA = new RegExp('(' + BOUND + ')(' + PRE2 + ')(' + L('י') + L('ה') + L('ו') + L('ה') + ')(?![\\u05D0-\\u05EA\\u0591-\\u05C7])', 'g');
const ABBR_HE = new RegExp('(' + BOUND + ')(' + PRE2 + ')(' + L('ה') + "['׳])(?![\\u05D0-\\u05EA'׳])", 'g');
const ABBR_YY = new RegExp('(' + BOUND + ')((?:(?:ו' + MARKS + ')?[בלכמש]' + MARKS + '|ו' + MARKS + ')?)(י[\\u05B0\\u05BC]?י[\\u05B8\\u05B7]?(?:י' + MARKS + ")?)(['׳]?)(?![\\u05D0-\\u05EA\\u0591-\\u05C7])", 'g');
const NON_NAME_PREV = /^(?:[ובלכמהש])?(?:פרק|פרקים|סימן|סימנים|סעיף|סעיפים|הלכה|הלכות|יום|ימי|אות|אותיות|שנת|משנה|משניות|דף|עמוד|מאמר|פסוק|פרשה|פרשת|קטע|מזמור|שאלה|תשובה|כלל|מדור)$/;
const MONTH_OR_YEAR_NEXT = /^(?:ב?(?:תשרי|חשון|חשוון|מרחשון|מרחשוון|כסלו|כסליו|טבת|שבט|אדר|ניסן|אייר|איר|סיון|סיוון|תמוז|אב|אלול)|ת[קרשת][\u05D0-\u05EA]{0,2}["״][\u05D0-\u05EA])$/;
const tokSkel = s => String(s || '').replace(/[\u0591-\u05C7]/g, '').replace(/[״]/g, '"').replace(/[׳]/g, "'");
export const SAFE_NAME = 'הַשֵּׁם';
export function divineGuard(text) {
  let n = 0; const matches = []; const sub = (m, pre, prefix, body) => { n++; matches.push({ token: prefix + body, body }); return pre + prefix + SAFE_NAME; };
  const t = String(text)
    .replace(TETRA, sub)
    .replace(ABBR_YY, sub)
    .replace(ABBR_HE, (m, pre, prefix, _body, offset, str) => {
      // Bare ה' / ה׳ after citation/unit words or before a Hebrew month/year is a numeral/day/letter, not the Name.
      if (!prefix.replace(/[\u0591-\u05C7"״“]/g, '')) {
        const prevTok = str.slice(0, offset + pre.length).trimEnd().split(/\s+/).pop()?.replace(/^[^\u05D0-\u05EA]+|[^\u05D0-\u05EA]+$/g, '') || '';
        const nextTok = str.slice(offset + m.length).trimStart().split(/\s+/)[0]?.replace(/^[^\u05D0-\u05EA"״׳']+|[^\u05D0-\u05EA"״׳']+$/g, '') || '';
        if (NON_NAME_PREV.test(tokSkel(prevTok)) || MONTH_OR_YEAR_NEXT.test(tokSkel(nextTok))) return m;
      }
      n++; matches.push({ token: prefix + _body, body: _body });
      return pre + prefix + SAFE_NAME;
    });
  return { text: t, guarded: n, matches };
}
/** true when an IPA string voices the Tetragrammaton as written (Israeli, Ashkenazi, Sephardi, Chabad) */
export const ipaGuard = (ipa, trace = []) => trace.some(t => divineGuard(t.raw || t.word || "").matches.some(m => tokSkel(m.body) === "יהוה")) || /(^|[\s,.|])(?:[jy][eəa]?ˈ?hˈ?(?:ojˈ?vˈ?[aeiəo]|[oɔ]ˈ?vˈ?[aeəo]|[oɔ]vˈi|ˈ?vˈ?[aeiəo])|jˈ?ahˈ?vˈ?[aeiəo]?)(?=[\s,.|!?]|$)/.test(String(ipa));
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
      const barePrefix = !/^(?:הֵא|מִי|לִי)$/.test(trail[1]) && !hasV(last) && ((n === 2 && /^[ובלכמהש]/.test(pen)) || (n === 3 && cls[0][0] === 'ו' && /^[בלכמהש]/.test(pen)));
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
/** §4.1.7 C: unpointed לא / לו / אל only via a safe rule or lexicon (never an arbitrary Phonikud vowel).
 *  Returns {niq, src} (replaces invalid predictions on unpointed לא/לו/אל with safe defaults). */
const SAFE_NEG_FORMS = { 'לא': new Set(['לֹא', 'לָא']), 'לו': new Set(['לוֹ', 'לוּ']), 'אל': new Set(['אֶל', 'אַל']) };
const VOCLEX_NEG_FORMS = { 'לא': new Set(['לֹא', 'לָא']), 'לו': new Set(['לוֹ', 'לוּ']), 'אל': new Set(['אֶל', 'אַל', 'אֵל']) };
const NON_JUSSIVE_NEXT = new Set(['משה', 'ירמיהו', 'אנשי', 'נתן', 'תוכו', 'תוכם', 'אברם', 'אחותה', 'תוך', 'תחת', 'תורה', 'תפלה', 'תפילה', 'ארץ', 'איש', 'אשה', 'אדם', 'אב', 'אביו', 'אבי', 'אם', 'אמו', 'אח', 'אחיו', 'אחי', 'אהרן', 'אברהם', 'אליהו', 'אלעזר', 'אלהים', 'אלקים', 'אלהי', 'אלקי', 'אדני', 'אדון', 'אחד', 'אחר', 'ישראל', 'יהודה', 'יוסף', 'יעקב', 'יצחק', 'יהושע', 'ירושלים', 'יד', 'ידי', 'ידו', 'יום', 'ימי', 'ימין', 'ימינו', 'נפש', 'נפשו', 'נכח', 'נער', 'נביא']);
export function isJussiveNext(next) {
  const nx = String(next || '').replace(/[\u0591-\u05C7]/g, '').replace(/[^\u05D0-\u05EA]/g, '');
  if (!nx) return false;
  if (nx === 'נא' || nx === 'תט') return true;
  if (!/^[תיאנ][\u05D0-\u05EA]{2,}$/.test(nx)) return false;
  return !NON_JUSSIVE_NEXT.has(nx);
}
export function safeNegationNiqqud(orig, niq, src, { next, lex, rightForms, following = "", previous = "" } = {}) {
  if (/[\u05B0-\u05BC\u05C7]/.test(orig)) return { niq, src };
  const sk = String(orig).replace(/[^\u05D0-\u05EA]/g, '');
  const allowed = SAFE_NEG_FORMS[sk];
  if (!allowed || src === 'edit') return { niq, src };
  // Recognized negative commands take precedence over left-context or model predictions.
  if (sk === 'אל') {
    const nx = tokSkel(next).replace(/[^\u05D0-\u05EA]/g, '');
    const phrase = tokSkel(String(following || next || '').replace(/־/g, ' '));
    // Nonverbal prohibitions / appeals: אל אדני איש האלהים, אל בני כי, אל בנתי כי, אל כי קרא.
    if (/^(?:אחי|בני) אל [תיאנ]/.test(phrase) || /^תחת(?:$| (?:מפני|כי))/.test(phrase) || (nx === 'מות' && tokSkel(previous) === 'נתיבה')
        || /^אדני איש (?:האלהים|האלקים)/.test(phrase) || /^כי קרא(?: |$)/.test(phrase)
        || (/^(?:בני|בנתי) כי(?: |$)/.test(phrase) && (!previous || tokSkel(previous) === 'לאיש'))) return { niq: 'אַל', src: 'rules' };
    if ((rightForms?.length === 1 && rightForms[0] === 'אַל') || (isJussiveNext(next) && (nx.startsWith('ת') || rightForms?.includes('אַל') || !rightForms?.length))) return { niq: 'אַל', src: 'rules' };
    if (rightForms?.length === 1 && rightForms[0] === 'אֶל') return { niq: 'אֶל', src: 'voclex' };
    if (NON_JUSSIVE_NEXT.has(nx)) return { niq: 'אֶל', src: 'rules' };
    // Biblical negative commands without an adjacent imperfect verb.
    if (['טל', 'מטר', 'לארך'].includes(nx)) return { niq: 'אַל', src: 'rules' };
  }
  const clean = String(niq).replace(/[\u0591-\u05AF\u05BD]/g, '');
  if (src === 'voclex' && VOCLEX_NEG_FORMS[sk].has(clean)) return { niq, src };
  if (src === 'rules' && allowed.has(clean)) return { niq, src };
  const lexClean = lex ? String(lex).replace(/[\u0591-\u05AF\u05BD]/g, '') : '';
  if (lex && VOCLEX_NEG_FORMS[sk].has(lexClean)) return { niq: lex, src: 'voclex' };
  const def = sk === 'לא' ? 'לֹא' : sk === 'לו' ? 'לוֹ' : (isJussiveNext(next) ? 'אַל' : 'אֶל');
  return { niq: def, src: 'rules' };
}
