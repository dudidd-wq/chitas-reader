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
/** §4.1.7 C: unpointed לא / לו / אל only via a safe rule or lexicon (never an arbitrary Phonikud vowel).
 *  Returns {niq, src} (replaces invalid predictions on unpointed לא/לו/אל with safe defaults). */
const SAFE_NEG_FORMS = { 'לא': new Set(['לֹא', 'לָא']), 'לו': new Set(['לוֹ', 'לוּ']), 'אל': new Set(['אֶל', 'אַל']) };
const VOCLEX_NEG_FORMS = { 'לא': new Set(['לֹא', 'לָא']), 'לו': new Set(['לוֹ', 'לוּ']), 'אל': new Set(['אֶל', 'אַל', 'אֵל']) };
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
    return /^[במפּ]/.test(base) ? 'וּ' + base.replace('ּ','') : 'וְ' + base;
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
// Mechanically derived from vocalised site/data (torah, nach, tehillim, siddur, mitzvot-voc):
// ת/י-initial proper names and nouns following אֶל/בֶּן/בַּת/מֶלֶךְ without verb attestations, plus core Biblical names/nouns.
const DERIVED_NAMES_TY = 'יתרו תרח יער תהום תנור תיבה תיבת תקרת תמונת תחום תחתית ישיבתו יתדותיו יואב יואח יואחז יואל יואש יובב יוגלי יהוא יהואחז יהואש יהודה יהודית יהוידע יהויכין יהויקים יהונתן יהושע יהושפט יהונתן יהורם יוחנן יוכבד יומו יונתן יוספיה יועד יוצדק יורם יושבי יותם יזרעאל יחזיאל יחזקאל יחזקיהו יחזרה יחיאל יטבתה יכניה יסוד יפה יפיע יצהר יקנעם יראיו ירבעל ירבעם ירמות יריחו ירימות ירכתי ירמיה ירמיהו ירוח ירושל ירושלים ירושלם ישבי יששכר ישעיה ישעיהו ישוע ישועתי ישמעאל יתר יתומים תבץ תגלת תחנוני תחנוניו תחנת תחנתו תימן תלמי תלמוד תמיד תפוח תפלת תקוע תרגומו תרהקה תרשיש'.split(' ');
const NON_JUSSIVE_NEXT = new Set(['משה', 'ירמיהו', 'אנשי', 'נתן', 'תוכו', 'תוכם', 'אברם', 'אחותה', 'תוך', 'תחת', 'תורה', 'תפלה', 'תפילה', 'ארץ', 'איש', 'אשה', 'אדם', 'אב', 'אביו', 'אבי', 'אם', 'אמו', 'אח', 'אחיו', 'אחי', 'אהרן', 'אברהם', 'אליהו', 'אלעזר', 'אלהים', 'אלקים', 'אלהי', 'אלקי', 'אדני', 'אדון', 'אחד', 'אחר', 'ישראל', 'יהודה', 'יוסף', 'יעקב', 'יצחק', 'יהושע', 'ירושלים', 'ירושלם', 'יחזקאל', 'תרשיש', 'יודעי', 'תנוחתך', 'ינשוף', 'יד', 'ידי', 'ידו', 'יום', 'ימי', 'ימין', 'ימינו', 'נפש', 'נפשו', 'נכח', 'נער', 'נביא', 'תמר', 'ירך', ...DERIVED_NAMES_TY]);
// Positive evidence, or an unlisted 3+ letter ת/י-initial imperfect verb after noun/epithet/morphology/context exclusions.
const COMMAND_NEXT = new Set('נא תט תירא תיראו תעשה תעשו תאמר תאמרו יאמר יאמרו יהי יהיה יהיו תלך תלכו תשחיתהו יעבור יעבר תהא יטשנו תשקוט תחזירהו תטיפו ישעו יפנו תרבה יזכר יתיחד תערבבו תגזל תרע תסתרי ידאג יאשם תקחו תשיתי תתלוצצו יעל יקנא תעזב תלשן תעזבה תקראנה תלכי ישמחו תשבעו ימות יהגו תעמוד תדכא תבחר תשכחי יפטר תפחד ייצא תשית תשלך תפרעני תמכרנה תצער יעלה יצטער תשתה תגלח תוציאו ייפגעו ישתעבדו יחשוב יברכהו תעשם יבקשו תקרא תפנה תבוז תחרוש תגע תהרהר תסיר יכשלו יחוש תדרוש יהרג ייהרג ימסרו תבעל תתחכם ינהג ידור תנדו יטמא יפנה תסוכי תעיד תמכר תחשוב יטעך תשוב תשובו תשובי תפיל תפילו תפילי'.split(' '));
const DIVINE_EPITHETS = new Set('אמת נקמות נאמן נכר שדי עליון חי רחום חנון גדול קנא אלוק אלוקים אלקים אלהים אלא אמונה'.split(' '));
const NOUN_NEXT = /^(?:ירושל|ישרא|יהוד|תורת|תפיל(?:ה$|ין$|ות|ת)|תפלת|תלמיד|תשוב(?:ה$|ות|ת)|תכלית|תוכן|תחילת|אדמור|אחדות|אור$|אותיות|אתה$|אדנות|אחיזת|יותר$|יודע$|יריאיו$|ישיבה|תחום|תחומי)/;
const PREP_PREV = new Set('הלך הולך הולכת הולכים תלכו תלך ילך לכת ללכת בא באה באים יבוא תבוא להביא מביא שב שבים ניגש נגש ניגשים נגשים מתקרב קרב התקרב פנה פונה פונים יפנה תפנה לפנות נכנס נכנסים להכנס להיכנס הגיע מגיע מגיעה מגיעים הגיעו עולה יורד שוקע שוקעת נופל נופלת נופלים נפל צונח חודר נמשך נמשכת הופנה מופנה מופנים נשלח שלח שולח משלח הובא מובא הוכנס מעביר העביר העברת דיבר מדבר ידבר קורא צעק זעק התפלל ויתפלל מתפלל רמז מתייחס מתכוון מוסב הביט מביט מסתכל הסתכל תולה קושר קושרים קשר מחבר חיבר מצרף נשען סומך מתווסף נוסף קרוב קרובה קרובים שייך שייכת שייכים דומה יחס עיניו עיניהם'.split(' '));
const stripMeta = s => String(s || '').replace(/[\u0591-\u05AF\u05BD\u05BC\u05C1\u05C2]/g, '');
/** True when a pointed voclex form clearly matches a noun/name pattern rather than a 2nd/3rd-person imperfect verb. */
function isNonVerbPointed(niq, nx, verbSet) {
  if (!niq) return false;
  const s = stripMeta(niq);
  if (/\u05B8ה$/.test(s) || /וֹ$/.test(s) || /ו\u05B9$/.test(s)) return true;
  if (/^[תי].{3,}(?:וֹת|ו\u05B9ת)$/.test(s) && !verbSet?.has(nx)) return true;
  if (/^[תי]\u05B7[^\u05B0-\u05BB\u05C7]*ו\u05BC[א-ת]$/.test(s)) return true;
  if (/^[תי]\u05B7[^\u05B0-\u05BB\u05C7]*\u05B0ת\u05B4ית$/.test(s)) return true;
  if (/^[תי]\u05B0/.test(s) && !verbSet?.has(nx) && /(?:וֹם|וּן|וֹן|וּת|ִית|עַ|הוּ|לַת|לִּין)$/.test(s)) return true;
  if (/^יוֹ/.test(s) && !verbSet?.has(nx) && !/(?:ִיא|ִיעַ|ִיף|ִיךְ|ִיחַ|ִין|וֹת|ֶה|וּ|ֵד)$/.test(s)) return true;
  return false;
}
/** Morphological and right-window evidence that nx is an inflected/construct noun rather than an imperfect verb. */
function isNounMorphology(nx, nx2, uniMap, verbSet) {
  if (/^[תי].*(?:ותיו|ותיה|ותיהם|ותיכם|ותינו|ותיך|ותם|ותן|תיו|תינו|יהם)$/.test(nx)) return true;
  if (nx.length >= 6 && /^[תי].{2,}[ילוא]תו$/.test(nx) && !verbSet?.has(nx) && !/^[תי][א-ת]{1,2}יתו$/.test(nx)) return true;
  if (uniMap && !verbSet?.has(nx) && nx.length >= 4) {
    const stemHe = nx.replace(/ת(?:ו|ם|ן|ך|ה|נו|י)?$/, 'ה');
    if (stemHe !== nx && uniMap[stemHe] && /\u05B8ה$/.test(stripMeta(uniMap[stemHe]))) return true;
  }
  return /^[תי].{2,}(?:ית|ות|ת)$/.test(nx) && nx.length >= 5 && /^ה[א-ת]{2,}$/.test(nx2 || '') && !verbSet?.has(nx);
}
export function isJussiveNext(next, rightForms, opts = {}) {
  const nx = String(next || '').replace(/[\u0591-\u05C7]/g, '').replace(/[^\u05D0-\u05EA]/g, '');
  if (!nx) return false;
  if (nx === 'נא') return true;
  if (NOUN_NEXT.test(nx) || NON_JUSSIVE_NEXT.has(nx)) return false;
  if (COMMAND_NEXT.has(nx)) return true;
  if (rightForms?.includes('אַל') && /^[תיאנ][א-ת]+$/.test(nx)) return true;
  if (!rightForms?.length && /^[תי][א-ת]{2,}$/.test(nx)) {
    if (opts.nounSet?.has(nx)) return false;
    if (isNonVerbPointed(opts.nextLex, nx, opts.verbSet)) return false;
    if (isNounMorphology(nx, opts.nx2, opts.uniMap, opts.verbSet)) return false;
    if (opts.isPrepCtx && !opts.verbSet?.has(nx)) return false;
    return true;
  }
  return false;
}
export function safeNegationNiqqud(orig, niq, src, opts = {}) {
  const { next, lex, rightForms, following = "", previous = "", beforePrevious = "", nextLex, next2, clauseStart = false, prevWindow = "", verbSet, nounSet, uniMap, isVav = false } = opts;
  if (/[א-ת]["״][א-ת]/.test(orig)) return { niq, src }; // an abbreviation is not a negation skeleton
  if (/[\u05B0-\u05BC\u05C7]/.test(orig)) return { niq, src };
  const sk = String(orig).replace(/[^\u05D0-\u05EA]/g, '');
  if (src === 'edit') return { niq, src };
  if (sk === 'לאין' && /^(?:סוף|ערוך)$/.test(tokSkel(next))) return { niq: 'לְאֵין', src: 'rules' };
  const fixed = fixedNegation(sk);
  if (fixed) return { niq: fixed, src: 'rules' };
  if (sk === 'ואל') {
    // Strip only the conjunction. Both polarities use the bare-אל policy, preserving isVav for left-context rules.
    const bare = s => String(s || '').replace(/^ו[\u0591-\u05C7]*/, '');
    const result = safeNegationNiqqud('אל', bare(niq), src, { ...opts, lex: bare(lex), isVav: true });
    return { niq: 'וְ' + result.niq, src: result.src };
  }
  if (sk === 'האל' || /^הא[-־]ל$/.test(orig)) return { niq: 'הָאֵל', src: 'rules' }; // spelling separator must not make G2P spell ל as לָמֶד
  const allowed = SAFE_NEG_FORMS[sk];
  if (!allowed) return { niq, src };
  // Recognized negative commands take precedence over left-context or model predictions.
  if (sk === 'אל') {
    const nx = tokSkel(next).replace(/[^\u05D0-\u05EA]/g, '');
    const nx2 = tokSkel(next2).replace(/[^\u05D0-\u05EA]/g, '');
    const phrase = tokSkel(String(following || next || '').replace(/־/g, ' ').replace(/[.,;:?!׃]/g, ''));
    const clean = String(niq).replace(/[\u0591-\u05AF\u05BD]/g, '');
    const prevSk = tokSkel(previous).replace(/[^\u05D0-\u05EA]/g, '');
    const bpSk = tokSkel(beforePrevious).replace(/[^\u05D0-\u05EA]/g, '');
    if ((bpSk === 'אזהרה' && prevSk === 'בלשון') || prevSk === 'בלשון' || (prevSk === 'במלת' && /^אין לוקין/.test(phrase))) return { niq: 'אַל', src: 'rules' };
    if ((prevSk === 'פן' && /^(?:לא|ולא|אינו)$/.test(nx)) || ((bpSk === 'פן' && prevSk === 'ו' && nx === 'אינו')) || (isVav && bpSk === 'השמר' && prevSk === 'פן') || (prevSk === 'או' && nx === 'אינו')) return { niq: 'אַל', src: 'rules' };
    if (prevSk === 'אדני' && !nx) return { niq: 'אֵל', src: 'rules' };
    if (/^עולם ה/.test(phrase)) return { niq: 'אֶל', src: 'rules' };
    if (prevSk === 'תשקוט') return { niq: 'אֵל', src: 'rules' };
    if (DIVINE_EPITHETS.has(nx)) return { niq: 'אֵל', src: 'rules' };
    // Strong left-context prohibition cues and idioms override a weak nonnegative negR entry (e.g. לעולם אל יפתח).
    if (/^לו ל[א-ת]+/.test(phrase)) return { niq: 'אַל', src: 'rules' };
    if (nx === 'תחת' && /^תירא/.test(prevSk)) return { niq: 'אַל', src: 'rules' };
    if (!clauseStart && /^ו?לעולם$/.test(prevSk) && /^[תי][א-ת]{2,}$/.test(nx) && !NON_JUSSIVE_NEXT.has(nx) && !NOUN_NEXT.test(nx) && !isNonVerbPointed(nextLex, nx, verbSet) && !isNounMorphology(nx, nx2, uniMap, verbSet)) return { niq: 'אַל', src: 'rules' };
    if (/^בניי? כי לו?א(?: |$)/.test(phrase)) return { niq: 'אַל', src: 'rules' };
    if (/^תמר בו(?: |$)/.test(phrase) && !/^תמר בו ביום(?: |$)/.test(phrase) && !PREP_PREV.has(prevSk)) return { niq: 'אַל', src: 'rules' };
    // Explicit nonnegative right evidence wins when no prohibition cue applies.
    if (rightForms?.length && !rightForms.includes('אַל')) {
      const left = src === 'voclex' && ['אֶל', 'אֵל'].includes(clean) ? clean : null;
      const reading = left || (rightForms.length === 1 ? rightForms[0] : 'אֶל');
      return { niq: reading, src: 'voclex' };
    }
    if (/^נא רפא(?: |$)/.test(phrase)) return { niq: 'אֵל', src: 'rules' };
    if (nx === 'נא') return { niq: 'אַל', src: 'rules' };
    // Nonverbal prohibitions / appeals: אל אדני איש האלהים, אל בני כי, אל בנתי כי, אל כי קרא.
    if (/^(?:אחי|בני) אל [תיאנ]/.test(phrase) || /^תחת(?:$| (?:מפני|כי|ישראל|קח))/.test(phrase) || (nx === 'מות' && prevSk === 'נתיבה')
        || /^אדני איש (?:האלהים|האלקים)/.test(phrase) || /^כי קרא(?: |$)/.test(phrase)
        || (/^(?:בני|בנתי) כי(?: |$)/.test(phrase) && (!previous || prevSk === 'לאיש'))) return { niq: 'אַל', src: 'rules' };
    if ((nx === 'יותר' && prevSk === 'איש') || (nx === 'יודע' && /^(?:ויאמר|תאמר)$/.test(prevSk) && /^יודע (?:כי|מוסב)(?: |$)/.test(phrase))) return { niq: 'אַל', src: 'rules' };
    if ((nx === 'ירך' && (/^ירך לבב/.test(phrase) || /לבב/.test(prevSk))) || /^תמר בו(?:$| (?:כי|לשון)(?: |$))/.test(phrase)) return { niq: 'אַל', src: 'rules' };
    if (NON_JUSSIVE_NEXT.has(nx) || NOUN_NEXT.test(nx)) return { niq: 'אֶל', src: 'rules' };
    const isFromTo = !isVav && !clauseStart && prevSk.startsWith('מ') && prevSk.length >= 4 && nx.length >= 3 && (prevSk.slice(1).startsWith(nx.slice(0, 3)) || nx.startsWith(prevSk.slice(1, 4)));
    const prevWords = tokSkel(prevWindow).split(/\s+/).filter(Boolean);
    const isPrepCtx = !isVav && !clauseStart && (isFromTo || PREP_PREV.has(prevSk) || prevWords.some(pw => /^(?:קושר|קושרים|נשא|נושא|הביט|מביט)$/.test(pw)));
    if ((rightForms?.length === 1 && rightForms[0] === 'אַל') || isJussiveNext(next, rightForms, { nextLex, nx2, uniMap, verbSet, nounSet, isPrepCtx })) return { niq: 'אַל', src: 'rules' };
    // Biblical negative commands without an adjacent imperfect verb.
    if (['טל', 'מטר', 'לארך'].includes(nx)) return { niq: 'אַל', src: 'rules' };
  }
  const allowVoclexAl = cleanForm => {
    if (sk !== 'אל' || isVav || cleanForm !== 'אַל' || !next) return true;
    const nx = tokSkel(next).replace(/[^\u05D0-\u05EA]/g, '');
    return !!(rightForms?.includes('אַל') || verbSet?.has(nx) || COMMAND_NEXT.has(nx));
  };
  const clean = String(niq).replace(/[\u0591-\u05AF\u05BD]/g, '');
  if (src === 'voclex' && VOCLEX_NEG_FORMS[sk].has(clean)) {
    return allowVoclexAl(clean) ? { niq, src } : { niq: 'אֶל', src: 'rules' };
  }
  if (src === 'rules' && allowed.has(clean)) return { niq, src };
  const lexClean = lex ? String(lex).replace(/[\u0591-\u05AF\u05BD]/g, '') : '';
  if (lex && VOCLEX_NEG_FORMS[sk].has(lexClean) && allowVoclexAl(lexClean)) return { niq: lex, src: 'voclex' };
  const def = sk === 'לא' ? 'לֹא' : sk === 'לו' ? 'לוֹ' : 'אֶל';
  return { niq: def, src: 'rules' };
}
