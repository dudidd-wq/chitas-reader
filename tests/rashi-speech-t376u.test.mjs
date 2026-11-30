// t376u: Rashi speech only – vocalize verse quotes from the lesson, and expand
// בי׳ דורות / מ״א (book name) without changing displayed text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareForTTS as P, fillUnvocalFromVerse, vowelHeadword, splitNumeral, withPrefix, numberWords } from '../site/js/tts-prep.js';

const H = { stress: true, divineName: 'hashem', unit: 'chumash' };
const N = x => x.normalize('NFC');
const letters = s => s.replace(/[\u0591-\u05C7]/g, '');
const g37 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Genesis/37.json', import.meta.url)));

test('בי׳ before a counted noun is ten, not a truncated Aramaic word', () => {
  assert.deepEqual(splitNumeral("בי'"), null); // isolated token stays non-numeral
  assert.equal(N(P("בי' דורות", H)), N(withPrefix('ב', numberWords(10, 'm', 'count')) + ' דורות'));
  assert.equal(N(P("וְכֵן אַתָּה מוֹצֵא בְּי' דוֹרוֹת שֶׁמֵּאָדָם", H)), N("וְכֵן אַתָּה מוֹצֵא " + withPrefix('ב', numberWords(10, 'm', 'count')) + " דוֹרוֹת שֶׁמֵּאָדָם"));
  assert.equal(N(P("ובי' דורות", H)), N(withPrefix('וב', numberWords(10, 'm', 'count')) + ' דורות'));
  assert.equal(N(P("לי' דורות", H)), N(withPrefix('ל', numberWords(10, 'm', 'count')) + ' דורות'));
  assert.equal(N(P("בי' שנים", H)), N(withPrefix('ב', numberWords(10, 'f', 'count')) + ' שנים'));
  // no counted noun: leave as a truncated word (geresh may drop)
  assert.equal(P("בי' לרב", H), 'בי לרב');
  assert.equal(P('אמר ליה רבי', H), 'אמר ליה רבי');
});

test("today's Vayeshev Rashi: בי' דורות is read as ten generations", () => {
  const filled = fillUnvocalFromVerse(g37.rs[0][0], g37.v[0], g37.v);
  const spoken = P(filled, { ...H, cites: true });
  const n = (spoken.match(/ב[\u05B0-\u05C7]*עֲשָׂרָה/g) || []).length;
  assert.equal(n, 2, `expected two readings of ten (baasarah) in: ${spoken}`);
  assert.doesNotMatch(spoken.replace(/[\u0591-\u05C7]/g, ''), /בי'? דורות|בְּי'/);
});

test("today's mid-comment and neighbouring-verse quotes take the verse's vowels", () => {
  // 37:1 mid-comment ד״א וישב יעקב – same verse
  const mid = fillUnvocalFromVerse(g37.rs[0][0], g37.v[0]);
  assert.match(letters(mid), /דבר אחר[:.]?\s*וישב יעקב|ד"א וישב יעקב/);
  assert.match(mid, /וַי[\u0591-\u05C7]+[שׁש][\u0591-\u05C7]*ב יַעֲקֹ[\u0591-\u05C7]*ב/);
  // 37:2 already carries Wikisource vowels on the quoted וישב; helpers must not strip them.
  const vayeshev = /וַי[\u0591-\u05C7]+[שׁש][\u0591-\u05C7]*ב/;
  const onlyCurrent = fillUnvocalFromVerse(g37.rs[1][0], g37.v[1]);
  assert.match(onlyCurrent, vayeshev);
  const lesson = g37.v.slice(0, 11);
  const withLesson = fillUnvocalFromVerse(g37.rs[1][0], g37.v[1], lesson);
  assert.match(withLesson, vayeshev);
  const unvoc = s => [...s.matchAll(/[\u05D0-\u05EA][\u05D0-\u05EA\u0591-\u05C7'"׳״]*/g)].map(m => m[0]).filter(tok => !/[\u05B0-\u05BC\u05C7]/.test(tok));
  assert.ok(!unvoc(withLesson).some(tok => tok.replace(/[^\u05D0-\u05EA]/g, '') === 'וישב'), unvoc(withLesson).join(', '));
  const wholeChapter = fillUnvocalFromVerse(g37.rs[1][0], g37.v[1], g37.v);
  assert.match(wholeChapter, vayeshev);
  // An unpointed quote is still fail-closed when the chapter has two readings
  // (וַיֵּשֶׁב in 37:1 vs וַיָּשׇׁב in 37:29–30).
  const unpointed = fillUnvocalFromVerse('ועוד נדרש בו: וישב. בקש יעקב', g37.v[1], g37.v);
  assert.match(unpointed, /וישב/);
  assert.doesNotMatch(unpointed, vayeshev);
  // noMatres from extra verses must not turn איוב into אב
  const job = fillUnvocalFromVerse('כמו באיוב', g37.v[10], lesson);
  assert.match(job, /איוב/);
});

test('מ״א is מלכים א׳ as a book name, and chapter 41 after a book; במ״א stays במקום אחר', () => {
  assert.match(N(P('(מ"א ח\')', H)), /מְלָכִים אָלֶף/);
  assert.match(N(P('(מ"א י"ז)', H)), /מְלָכִים אָלֶף/);
  assert.doesNotMatch(P('(בראשית מ"א)', H), /מְלָכִים/);
  assert.doesNotMatch(P('(ישעיהו מ"א)', H), /מְלָכִים/);
  assert.doesNotMatch(P('(דף מ"א)', H), /מְלָכִים/);
  assert.equal(N(P('במ"א', H)), N('בְּמָקוֹם אַחֵר'));
});

test('in Rashi on the Chumash, מ"א / מִ"אַ is midrash aggadah (today: וּמִ"אַ דּוֹרֵשׁ)', () => {
  assert.match(N(P('ומ"א דורש', H)), /וּמִדְרַשׁ אַגָּדָה דורש/);
  assert.match(N(P('וּמִ"אַ דּוֹרֵשׁ', H)), /וּמִדְרַשׁ אַגָּדָה דּוֹרֵשׁ/);
  assert.match(letters(P('מִ"אַ הוּא שֵׁם', H)), /מדרש אגדה הוא שם/);
  assert.match(N(P('וְיֵשׁ מִ"אַ בּוֹ', H)), /וְיֵשׁ מִדְרַשׁ אַגָּדָה בּוֹ/);
  const filled = fillUnvocalFromVerse(g37.rs[1][0], g37.v[1], g37.v.slice(0, 11));
  const spoken = P(filled, { ...H, cites: true });
  assert.match(N(spoken), /וּמִדְרַשׁ אַגָּדָה/);
  assert.doesNotMatch(spoken, /וּמִ"אַ/);
  assert.doesNotMatch(letters(spoken), /מדרש אחר/);
});

test('display Rashi is the vocalized Wikisource edition; speech helpers do not mutate the file', () => {
  const display = g37.r[0][0];
  assert.match(display, /<b>וַי[\u05B0-\u05C7]*[שׁש]/);
  assert.match(display, /בַּעֲשָׂרָה/);
  assert.doesNotMatch(display, /בְּי'/);
  assert.match(display, /דָּבָר אַחֵר/);
  const spoken = fillUnvocalFromVerse(vowelHeadword(display, g37.v[0]), g37.v[0], g37.v);
  // already-vocalized display may equal the speech copy aside from ole in rs
  assert.match(spoken, /בַּעֲשָׂרָה/);
  const disk = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Genesis/37.json', import.meta.url)));
  assert.equal(disk.r[0][0], display);
  assert.equal(disk.r[0][0], g37.r[0][0]);
});

test('Chumash verse read-aloud is unchanged (no regression on the verse itself)', () => {
  for (const v of g37.v.slice(0, 11)) {
    const a = P(v, H), b = P(v, H);
    assert.equal(a, b);
    assert.match(a, /[א-ת]/);
  }
  // opening of 37:1 still starts with the verse's own vowels
  const verseSpoken = P(g37.v[0], H);
  assert.match(letters(verseSpoken), /^וישב יעקב/);
  assert.match(verseSpoken, /^וַי/);
});
test("today's Vayeshev 37:3: ומ\"א ע\"ש צרותיו is midrash aggadah + al shem", () => {
  const spoken = N(P('וּמִ"אַ עַ"שֵׁ צָרוֹתָיו', H));
  assert.match(spoken, /וּמִדְרַשׁ אַגָּדָה עַל שֵׁם צָרוֹתָיו/);
  const filled = fillUnvocalFromVerse((g37.rs[2] || g37.r[2]).find(x => /ע["״]ש|מִ["״]א|מִדְרַשׁ אַגָּדָה|עַל שֵׁם צָרוֹתָיו/.test(x)) || g37.rs[2]?.[1] || g37.r[2][1], g37.v[2], g37.v.slice(0, 11));
  const all = P(filled, { ...H, cites: true });
  assert.match(N(all), /מִדְרַשׁ אַגָּדָה/);
  assert.match(N(all), /עַל שֵׁם צָרוֹתָיו/);
  assert.doesNotMatch(N(all), /עַיֵּין שָׁם/);
});

test('chumash context: ע"כ, בלע"ז, וא"ת, ת"כ, ס"א, מע"ש; leave uncertain and non-chumash unchanged', () => {
  assert.match(N(P('ע"כ המקרא הזה אומר דרשני', H)), /עַל כָּרְחֲךָ הַמִּקְרָא|עַל כָּרְחֲךָ המקרא/);
  assert.match(N(P('ע"כ ברש"י ישן', H)), /עַד כָּאן בְּרַשִׁ"י ישן/);
  assert.match(N(P('אשטורדי"שון בלע"ז', H)), /בְּלַעַז/);
  assert.match(N(P('וא"ת להורות', H)), /וְאִם תֹּאמַר להורות/);
  assert.match(N(P('ע"י א"ת ב"ש', H)), /א"ת ב"ש|א״ת ב״ש/); // atbash: do not expand
  assert.doesNotMatch(N(P('ע"י א"ת ב"ש', H)), /אִם תֹּאמַר ב"ש/);
  assert.match(N(P('ומדרש ת"כ אומר', H)), /תּוֹרַת כֹּהֲנִים אומר/);
  assert.match(N(P('חקק לו אות משמו במצחו. ס"א דבר אחר', H)), /סְפָרִים אֲחֵרִים דָּבָר אַחֵר|סְפָרִים אֲחֵרִים דבר אחר/);
  assert.match(N(P('(בבא מציעא ס"א)', H)), /סָמֶךְ אָלֶף/);
  assert.match(N(P('(נ"א רומי)', H)), /נוּסָח אַחֵר רומי/);
  assert.match(N(P('(ישעיהו נ"א)', H)), /נוּן אָלֶף/);
  assert.doesNotMatch(N(P('(ישעיהו נ"א)', H)), /נוּסָח אַחֵר/);
  assert.match(N(P('פרש לע"ז', H)), /לַעֲבוֹדָה זָרָה/);
  assert.match(N(P('בלשון לע"ז אוברי"נא', H)), /לַעַז/);
  assert.match(N(P('מע"ש ה"י', H)), /מַעֲשֵׂר שֵׁנִי/);
  // global (non-chumash) readings stay as they were
  const T = { stress: true, divineName: 'hashem' };
  assert.match(N(P('ע"ש בספר', T)), /עַיֵּין שָׁם/);
  assert.match(N(P('לְעוּמַּת ס"א וּקְלִיפּוֹת', { stress: false })), /סטרא אחרא/);
  assert.equal(N(P('במ"א', H)), N('בְּמָקוֹם אַחֵר'));
});

test('HOLD-r1 fixes: מ"א + counted noun stays 41; tractate folio is not Melachim; extra-verse does not vocalize אמר', () => {
  assert.match(N(P('מ"א שנים', H)), /אַרְבָּעִים וְאַחַת שנים/);
  assert.doesNotMatch(N(P('מ"א שנים', H)), /מִדְרַשׁ אַגָּדָה שנים/);
  assert.match(N(P('מ"א ימים', H)), /אַרְבָּעִים וְאֶחָד ימים|אַרְבָּעִים וְאֶחָד יָמִים/);
  assert.doesNotMatch(N(P('(מנחות מ"א א\')', H)), /מְלָכִים/);
  assert.match(N(P('(מנחות מ"א א\')', H)), /מֵם אָלֶף/);
  // still midrash / Melachim / chapter as before
  assert.match(N(P('ומ"א דורש', H)), /וּמִדְרַשׁ אַגָּדָה דורש/);
  assert.match(N(P('(מ"א ח\')', H)), /מְלָכִים אָלֶף/);
  assert.doesNotMatch(P('(בראשית מ"א)', H), /מְלָכִים/);
  assert.equal(fillUnvocalFromVerse('אמר לו', 'יַעֲקֹב', ['אֱמֹר אֶל']), 'אמר לו');
  // 4-letter neighbouring-verse quote still fills (וישב)
  assert.match(fillUnvocalFromVerse('נדרש בו וישב', 'יַעֲקֹב', ['וַיֵּשֶׁב יַעֲקֹב']), /וַי[\u05B0-\u05C7]+[שׁש]/);
});

test('HOLD-r2 fixes: any tractate folio is not Melachim; prefixed אמר is not filled from an extra verse', () => {
  for (const tr of ['שבועות', 'סוכה', 'נדרים', 'ביצה', 'חגיגה']) {
    const spoken = N(P(`(${tr} מ"א א')`, H));
    assert.doesNotMatch(spoken, /מְלָכִים/, tr);
    assert.match(spoken, /מֵם אָלֶף/, tr);
  }
  // book name at the start of a citation, or after an intro verb, is still Melachim
  assert.match(N(P('(מ"א ח\')', H)), /מְלָכִים אָלֶף/);
  assert.match(N(P('עיין מ"א ח\'', H)), /מְלָכִים אָלֶף/);
  const prose = 'משה חזר ואמר לו שכבר הלך';
  assert.equal(fillUnvocalFromVerse(prose, 'יַעֲקֹב', ['וֶאֱמֹר אֶל']), prose);
  // unique 4-letter lesson quote is still filled
  assert.match(fillUnvocalFromVerse('נדרש בו וישב', 'יַעֲקֹב', ['וַיֵּשֶׁב יַעֲקֹב']), /וַי[\u05B0-\u05C7]+[שׁש]/);
});

test('HOLD-r3 fix: inflected אמר (אמרו, אומר, ויאמרו) is not filled from an extra verse', () => {
  const a = 'הם אמרו לו שכבר הלך';
  assert.equal(fillUnvocalFromVerse(a, 'יַעֲקֹב', ['אִמְרוּ אֶל']), a);
  const b = 'הוא אומר לו';
  assert.equal(fillUnvocalFromVerse(b, 'יַעֲקֹב', ['אוֹמֵר אֶל']), b);
  const c = 'ויאמרו לו';
  assert.equal(fillUnvocalFromVerse(c, 'יַעֲקֹב', ['וַיֹּאמְרוּ אֶל']), c);
  // unique 4-letter lesson quote is still filled
  assert.match(fillUnvocalFromVerse('נדרש בו וישב', 'יַעֲקֹב', ['וַיֵּשֶׁב יַעֲקֹב']), /וַי[\u05B0-\u05C7]+[שׁש]/);
});

test('HOLD-r4 fix: extra-verse fill requires a quote cue; זכרו / אמרו without one stay unpointed', () => {
  const z = 'הם זכרו את היום';
  assert.equal(fillUnvocalFromVerse(z, 'יַעֲקֹב', ['זִכְרוּ אֶת הַיּוֹם']), z);
  const a = 'הם אמרו לו שכבר הלך';
  assert.equal(fillUnvocalFromVerse(a, 'יַעֲקֹב', ['אִמְרוּ אֶל']), a);
  // a genuine mid-comment quote, as in today's 37:2 Rashi (נדרש בו וישב)
  assert.match(fillUnvocalFromVerse('ועוד נדרש בו וישב', 'יַעֲקֹב', ['וַיֵּשֶׁב יַעֲקֹב']), /וַי[\u05B0-\u05C7]+[שׁש]/);
  // bare וישב without a cue is not assumed to be a quote
  assert.equal(fillUnvocalFromVerse('וישב', 'יַעֲקֹב', ['וַיֵּשֶׁב יַעֲקֹב']), 'וישב');
});

test('HOLD-r5 fix: ועוד alone or a cue in the previous sentence does not authorize extra-verse vowels', () => {
  const a = 'ועוד הם זכרו את היום';
  assert.equal(fillUnvocalFromVerse(a, 'יַעֲקֹב', ['זִכְרוּ אֶת הַיּוֹם']), a);
  const b = 'כך נדרש. הם זכרו את היום';
  assert.equal(fillUnvocalFromVerse(b, 'יַעֲקֹב', ['זִכְרוּ אֶת הַיּוֹם']), b);
  // today's genuine mid-comment quote still fills (cue is נדרש, same sentence)
  assert.match(fillUnvocalFromVerse('ועוד נדרש בו וישב', 'יַעֲקֹב', ['וַיֵּשֶׁב יַעֲקֹב']), /וַי[\u05B0-\u05C7]+[שׁש]/);
});

test('HOLD-r6 fix: נאמר שהם … is reported prose, not a verse quote', () => {
  const a = 'במדרש נאמר שהם זכרו את היום';
  assert.equal(fillUnvocalFromVerse(a, 'יַעֲקֹב', ['זִכְרוּ אֶת הַיּוֹם']), a);
  const b = 'נאמר שהם זכרו את היום';
  assert.equal(fillUnvocalFromVerse(b, 'יַעֲקֹב', ['זִכְרוּ אֶת הַיּוֹם']), b);
  // a short particle may intervene; today's genuine quote still fills
  assert.match(fillUnvocalFromVerse('ועוד נדרש בו וישב', 'יַעֲקֹב', ['וַיֵּשֶׁב יַעֲקֹב']), /וַי[\u05B0-\u05C7]+[שׁש]/);
  assert.match(fillUnvocalFromVerse('ד"א וישב', 'יַעֲקֹב', ['וַיֵּשֶׁב יַעֲקֹב']), /וַי[\u05B0-\u05C7]+[שׁש]/);
});

test('HOLD-r7 fix: two-letter words such as כי / הם do not bridge a cue to reported prose', () => {
  const a = 'במדרש נאמר כי הם זכרו את היום';
  assert.equal(fillUnvocalFromVerse(a, 'יַעֲקֹב', ['זִכְרוּ אֶת הַיּוֹם']), a);
  const b = 'נאמר כי זכרו את היום';
  assert.equal(fillUnvocalFromVerse(b, 'יַעֲקֹב', ['זִכְרוּ אֶת הַיּוֹם']), b);
  assert.match(fillUnvocalFromVerse('ועוד נדרש בו וישב', 'יַעֲקֹב', ['וַיֵּשֶׁב יַעֲקֹב']), /וַי[\u05B0-\u05C7]+[שׁש]/);
});
