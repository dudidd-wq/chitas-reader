// 1.0.244 "סידור חכם": the explicit map of day-dependent passages, by siddur section and row index (`book/n`, rows as
// in site/data/siddur/<book>/<n>.json). Reviewed by hand (draft: tools/siddur-conditions-draft.mjs); the app never
// guesses conditions from instruction notes at run time. Rules and sources: verification/SMART-SIDDUR-244.md.
//
// Entry kinds (all optional fields):
//   { r: [first, last], w: 'expr', l: 'label', y: 'why it is said today', h: 1 }
//        rows first..last (notes included) are said only when `w` holds; otherwise folded into one expandable line
//        ("▸ label – לא אומרים היום"), or hidden (h: 1 – one-word alternatives such as the day's name in Yaaleh veYavo).
//   { note: row, w: 'expr', t: 'text' }      a reader's note shown before `row` when `w` holds (content not in the siddur)
//   { sub: row, w: 'expr', t: 'html', say: 'speech' }  the paragraph's text replaced when `w` holds
//   { paren: [rows], m: 'טוב', w: 'expr' }    a bare "(…)" whose letters are `m`: its words kept when `w`, else dropped
// Expressions: state keys (tefila-state.js), !, &&, ||, ( ), ==/!= against a bare word or number. No eval.

const AYT = 'עשרת ימי תשובה';
// Amidah: the recurring insertions (rows checked per section)
const amidah = ({ zachrenu, mashiv, micha, aneinuChazan, tal, havdala, nachem, aneinu, yv, yvDays, ah, ahCh, ahPu, ah0, vechtov, bkFast, sefer }) => [
  zachrenu && { r: zachrenu, w: 'ayt', l: 'זָכְרֵנוּ לְחַיִּים', y: AYT },
  mashiv && { r: [mashiv, mashiv + 1], w: '!geshem', l: 'מוֹרִיד הַטָּל', y: 'קיץ' },
  mashiv && { r: [mashiv + 2, mashiv + 3], w: 'geshem', l: 'מַשִּׁיב הָרוּחַ וּמוֹרִיד הַגֶּשֶׁם', y: 'חורף' },
  micha && { r: micha, w: 'ayt', l: 'מִי כָמוֹךָ אָב הָרַחֲמָן', y: AYT },
  aneinuChazan && { r: aneinuChazan, w: 'fast', l: 'עֲנֵנוּ (בחזרת הש״ץ)', y: 'תענית ציבור' },
  havdala && { r: havdala, w: 'havdalahAmidah', l: 'אַתָּה חוֹנַנְתָּנוּ', y: 'מוצאי שבת / יום טוב' },
  tal && { r: [tal, tal + 1], w: '!tal', l: 'וְתֵן בְּרָכָה', y: 'קיץ' },
  tal && { r: [tal + 2, tal + 3], w: 'tal', l: 'וְתֵן טַל וּמָטָר', y: 'חורף' },
  nachem && { r: nachem, w: 'tishaBav && service==mincha', l: 'נַחֵם', y: 'תשעה באב' },
  aneinu && { r: aneinu, w: 'fast && service==mincha', l: 'עֲנֵנוּ', y: 'תענית ציבור' },
  yv && { r: yv, w: 'rc || cholHamoed', l: 'יַעֲלֶה וְיָבֹא', y: 'ראש חודש / חול המועד' },
  ...(yvDays ? [{ r: yvDays[0], w: 'yaalehDay==rc', h: 1 }, { r: yvDays[1], w: 'yaalehDay==pesach', h: 1 }, { r: yvDays[2], w: 'yaalehDay==sukkot', h: 1 }] : []),
  // r1: Purim Meshulash – Shabbat 15 Adar in Jerusalem: the Shabbat sections print only the Chanukah paragraph
  ah && ah0 === 'chanukah' && { note: ah[0], w: 'purim && shabbat', t: 'היום פורים משולש (שבת ט״ו באדר בירושלים): אומרים כאן ״וְעַל הַנִּסִּים״ ו״בִּימֵי מָרְדְּכַי וְאֶסְתֵּר״ – ראו בעמידה של חול.' },
  ah && { r: ah, w: ah0 || 'alHanisim', l: 'עַל הַנִּסִּים', y: ah0 === 'chanukah' ? 'חנוכה' : 'חנוכה / פורים' },
  ahCh && { r: ahCh, w: 'chanukah', h: 1 },
  ahPu && { r: ahPu, w: 'purim', h: 1 },
  vechtov && { r: vechtov, w: 'ayt', l: 'וּכְתוֹב לְחַיִּים', y: AYT },
  bkFast && { r: bkFast, w: 'fast && service==mincha', l: 'בִּרְכַּת כֹּהֲנִים (תענית ציבור)', y: 'תענית ציבור – בחזרת הש״ץ' },
  sefer && { r: sefer, w: 'ayt', l: 'וּבְסֵפֶר חַיִּים', y: AYT },
].filter(Boolean);
const mishpat = (row, say = 'הַמֶּ֫לֶךְ הַמִּשְׁפָּ֫ט:') => ({ sub: row, w: 'ayt', t: 'הַמֶּלֶךְ הַמִּשְׁפָּט:', say, y: AYT });
const TACH = { w: 'tachanun', l: 'תחנון', y: '' };
const SHABBAT_YT_OMIT = { w: '!(shabbat || ytAny)' };

export const SIDDUR_CONDITIONS = {
  // ---------------- weekday Shacharit ----------------
  'boker/1': [
    { r: [49, 74], w: '!tishaBav', l: 'טלית ותפילין' }, // 1.0.268: Tisha B'Av – tallit and tefillin at Mincha
    { note: 49, w: 'tishaBav', t: 'תשעה באב: אין מתעטפים בטלית ואין מניחים תפילין בשחרית – לובשים טלית ותפילין במנחה.' },
    { r: [21, 22], w: '!(tishaBav || yk)', l: 'שֶׁעָשָׂה לִי כָּל צָרְכִּי' }],
  'boker/3': [{ r: [0, 1], ...SHABBAT_YT_OMIT, l: 'זָכְרֵנוּ בְּזִכָּרוֹן טוֹב (עקדה)' }, { r: [4, 5], ...SHABBAT_YT_OMIT, l: 'רִבּוֹנוֹ שֶׁל עוֹלָם' }],
  'boker/4': [{ r: [6, 7], ...SHABBAT_YT_OMIT, l: 'יְהִי רָצוֹן' }],
  'boker/5': [{ r: [21, 21], ...SHABBAT_YT_OMIT, l: 'רִבּוֹן הָעוֹלָמִים' }],
  'shacharit/1': [
    { r: [13, 14], w: 'mizmorLetoda', l: 'מִזְמוֹר לְתוֹדָה' },
    { r: [67, 68], w: 'ayt', l: 'שִׁיר הַמַּעֲלוֹת מִמַּעֲמַקִּים', y: AYT },
  ],
  'shacharit/3': [
    { r: [42, 42], w: 'tachanun', h: 1 }, // 1.0.268: no striking of the chest at סלח לנו when Tachanun is not said
    ...amidah({ zachrenu: [5, 6], mashiv: 11, micha: [16, 17], aneinuChazan: [46, 47], tal: 53, yv: [77, 85], yvDays: [[79, 80], [81, 82], [83, 84]],
      ah: [91, 96], ahCh: [93, 94], ahPu: [95, 96], vechtov: [98, 99], sefer: [109, 110] }),
    mishpat(64), { r: [61, 61], w: 'false', h: 1 }, { r: [63, 63], w: 'false', h: 1 }, // r3: substitution applied in the row
  ],
  'shacharit/4': [
    { r: [1, 45], ...TACH },
    { r: [15, 40], w: 'monThu || fast', l: 'וְהוּא רַחוּם (שני וחמישי ותענית ציבור)', y: 'יום שני / חמישי / תענית ציבור' }, // 1.0.267: Tehillat Hashem printed p. 56: "On all days except Mondays, Thursdays and public fast days" one continues with Avinu Malkeinu
    { note: 41, w: 'tachanun && fast', t: 'היום תענית ציבור: אומרים כאן סליחות (אינן בסידור זה).' },
    { r: [42, 43], w: '!ayt && !fast', l: 'אָבִינוּ מַלְכֵּנוּ (הקצר)' },
    { note: 44, w: 'tachanun && (ayt || fast)', t: 'היום אומרים כאן ״אבינו מלכנו״ הארוך (אינו בסידור זה).' },
    { r: [51, 52], w: 'tachanun && monThu', l: 'אֵל אֶרֶךְ אַפַּיִם', y: 'יום שני / חמישי' },
  ],
  'shacharit/5': [
    { r: [0, 58], w: 'torahWeekday', l: 'קריאת התורה', y: 'יום קריאת התורה' },
    { r: [99, 102], w: 'torahWeekday', l: 'הַחְזָרַת סֵפֶר הַתּוֹרָה (יְהַלְלוּ)', y: 'יום קריאת התורה' }, // 1.0.267: the Torah is returned to the Ark only on days it is read
    { r: [84, 85], w: 'tachanun', l: 'לַמְנַצֵּחַ… יַעַנְךָ' },
    { r: [103, 105], w: 'tachanun', l: 'תְּפִלָּה לְדָוִד' },
  ],
  'shacharit/6': [
    { r: [0, 66], w: '!tishaBav', l: 'שִׁיר שֶׁל יוֹם, אֵין כֵּאלֹהֵינוּ' }, // 1.0.268: Tisha B'Av – said before Mincha
    { note: 0, w: 'tishaBav', t: 'תשעה באב: אין אומרים שיר של יום ואין כאלקינו בשחרית – אומרים אותם במנחה, אחרי טלית ותפילין וקריאת שמע.' },
    { r: [1, 3], w: 'dow==0', h: 1 }, { r: [4, 6], w: 'dow==1', h: 1 }, { r: [7, 9], w: 'dow==2', h: 1 },
    { r: [10, 12], w: 'dow==3', h: 1 }, { r: [13, 15], w: 'dow==4', h: 1 }, { r: [16, 18], w: 'dow==5', h: 1 },
    { r: [20, 22], w: 'rc', l: 'בָּרְכִי נַפְשִׁי', y: 'ראש חודש' },
    { r: [23, 25], w: 'ledavid', l: 'לְדָוִד ה׳ אוֹרִי', y: 'אלול – הושענא רבה' },
  ],
  // ---------------- Mincha / Maariv ----------------
  'mincha/2': [
    { note: 0, w: 'tishaBav', t: 'תשעה באב: לפני מנחה לובשים טלית ותפילין וקוראים קריאת שמע, ואומרים שיר של יום, אין כאלקינו וכל השיעורים של שחרית, ואחר כך מתפללים מנחה.' }, // 1.0.268 (Sefer HaMinhagim p. 47)
    { r: [42, 42], w: 'tachanun', h: 1 }, // 1.0.268: no striking of the chest at סלח לנו when Tachanun is not said
    ...amidah({ zachrenu: [5, 6], mashiv: 11, micha: [16, 17], tal: 51, nachem: [69, 70], aneinu: [76, 77], yv: [81, 89], yvDays: [[83, 84], [85, 86], [87, 88]],
      ah: [94, 99], ahCh: [96, 97], ahPu: [98, 99], vechtov: [101, 102], bkFast: [105, 109], sefer: [112, 113] }),
    mishpat(62), { r: [59, 59], w: 'false', h: 1 }, { r: [61, 61], w: 'false', h: 1 },
    { r: [71, 71], w: '!(tishaBav && service==mincha)', h: 1 }, // 1.0.267: Tisha B'Av Mincha – Nachem ends "מנחם ציון ובונה ירושלים"; the regular "בונה ירושלים" is not said after it
  ],
  'mincha/3': [
    { r: [1, 18], ...TACH },
    { note: 15, w: 'tachanun && (ayt || fast)', t: 'היום אומרים כאן ״אבינו מלכנו״ הארוך (אינו בסידור זה).' },
    { r: [15, 16], w: '!ayt && !fast', l: 'אָבִינוּ מַלְכֵּנוּ (הקצר)' },
    { r: [29, 31], w: 'ledavid', l: 'לְדָוִד ה׳ אוֹרִי', y: 'אלול – הושענא רבה' },
  ],
  'maariv/3': [
    { r: [30, 30], w: 'false', h: 1 }, // 1.0.268: the chest is never struck at סלח לנו of Maariv
    ...amidah({ zachrenu: [5, 6], mashiv: 11, micha: [16, 17], havdala: [24, 25], tal: 39, yv: [63, 71], yvDays: [[65, 66], [67, 68], [69, 70]],
      ah: [76, 81], ahCh: [78, 79], ahPu: [80, 81], vechtov: [83, 84], sefer: [89, 90] }),
    mishpat(50), { r: [47, 47], w: 'false', h: 1 }, { r: [49, 49], w: 'false', h: 1 },
    { r: [102, 111], w: 'motzaeiShabbat', l: 'וִיהִי נֹעַם וְאַתָּה קָדוֹשׁ (מוצאי שבת)', y: 'מוצאי שבת' },
    { r: [107, 109], w: 'vayehiNoam', l: 'וִיהִי נֹעַם, יֹשֵׁב בְּסֵתֶר' },
    { note: 107, w: 'motzaeiShabbat && ytInWeek', t: 'השבוע חל יום טוב או חול המועד – אין אומרים ״ויהי נועם״ ו״יושב בסתר״; ממשיכים ב״ואתה קדוש״.' },
    { note: 102, w: 'motzaeiShabbat && (purim || tishaBav)', t: 'הלילה אומרים ״ואתה קדוש״ אחרי קריאת המגילה / איכה.' },
    { note: 122, w: 'omer > 0', t: 'הלילה סופרים כאן ספירת העומר – ראו ״ספירת העומר״.' },
  ],
  // ---------------- Shabbat ----------------
  'kabbalat/2': [
    { r: [0, 10], w: '!kabbalatFromMizmor', l: 'לְכוּ נְרַנְּנָה – ה׳ מָלָךְ (חמשת המזמורים)' }, // 1.0.268: also omitted on Shabbat Motzaei YT / RH
  ],
  'kabbalat/3': [
    { r: [0, 6], w: 'false', l: 'שִׁיר הַמַּעֲלוֹת הִנֵּה בָּרְכוּ, ה׳ צְבָאוֹת (ערבית של חול)' }, // 1.0.268: not said before Half Kaddish on Shabbat / Yom Tov
  ],
  'kabbalat/4': [
    { r: [19, 27], w: 'false', l: 'וְשָׁמְרוּ ופסוקי יום טוב (לא מנהג חב״ד)' }, // 1.0.268
  ],
  'kabbalat/1': [
    { r: [1, 3], w: '!fridayFestive', l: 'הוֹדוּ (תהלים קז)' }, // 1.0.268: not said when Erev Shabbat is YT / CHM
  ],
  'kabbalat/5': [
    ...amidah({ zachrenu: [5, 6], mashiv: 11, micha: [16, 17], yv: [29, 37], yvDays: [[31, 32], [33, 34], [35, 36]], ah: [42, 44], ah0: 'chanukah', vechtov: [46, 47], sefer: [52, 53] }),
    { r: [66, 66], w: 'pesachNight', l: 'הלל בליל פסח' },
    { r: [67, 76], w: '!(pesach && d==15)', l: 'מָגֵן אָבוֹת (ברכה מעין שבע)' },
    { sub: 71, w: 'ayt', from: 'הָאֵל', t: 'הַמֶּלֶךְ', say: 'הַמֶּ֫לֶךְ' },
    { r: [70, 70], w: 'false', h: 1 }, { r: [72, 72], w: 'false', h: 1 }, // r2: the substitution is applied in row 71
    { note: 99, w: 'omer > 0', t: 'הלילה סופרים כאן ספירת העומר – ראו ״ספירת העומר״.' },
  ],
  'shabbat/1': [
    { r: [166, 167], w: 'ayt', l: 'שִׁיר הַמַּעֲלוֹת מִמַּעֲמַקִּים', y: AYT },
    { r: [183, 195], w: '!ytWeekday', l: 'אֵל אָדוֹן (שבת)' },
    { r: [196, 197], w: 'ytWeekday', l: 'הַמֵּאִיר לָאָרֶץ (יום טוב בחול)', y: 'יום טוב שחל בחול' },
  ],
  'shabbat/3': [
    ...amidah({ zachrenu: [5, 6], mashiv: 11, micha: [16, 17], yv: [43, 51], yvDays: [[45, 46], [47, 48], [49, 50]], ah: [56, 59], ah0: 'chanukah', vechtov: [61, 62], sefer: [72, 73] }),
  ],
  'shabbat/4': [
    { r: [6, 8], w: 'rc', l: 'בָּרְכִי נַפְשִׁי', y: 'ראש חודש' },
    { r: [9, 11], w: 'ledavid', l: 'לְדָוִד ה׳ אוֹרִי', y: 'אלול – הושענא רבה' },
  ],
  'shabbat/5': [
    { r: [2, 3], w: 'ytWeekday', l: 'לפני פתיחת הארון ביום טוב בחול', y: 'יום טוב שחל בחול' },
    { r: [104, 106], w: '!yt', l: 'ברכות ההפטרה – שבת' },
    { r: [107, 117], w: 'yt', l: 'ברכות ההפטרה – יום טוב', y: 'יום טוב' },
    { r: [109, 110], w: 'pesach', h: 1 }, { r: [111, 112], w: 'sukkot', h: 1 }, { r: [113, 114], w: 'shavuot', h: 1 }, { r: [115, 116], w: 'sheminiAtzeret', h: 1 },
    { r: [120, 124], w: 'shabbat', l: 'יְקוּם פֻּרְקָן וּמִי שֶׁבֵּרַךְ', y: '' },
    { note: 54, w: '(pesach || shavuot || sukkot || sheminiAtzeret) && !shabbat', t: 'ביום טוב שחל בחול אומרים ״וְלִכְבוֹד הָרֶגֶל״ במקום ״וְלִכְבוֹד הַשַּׁבָּת״.' }, // r4
    { r: [126, 166], w: 'mevarchim', l: 'בִּרְכַּת הַחֹדֶשׁ (שבת מברכים)', y: 'שבת מברכים' }, // r2
    { note: 128, w: 'mevarchim', t: '' },
    { note: 106, w: 'shabbat && chmSukkot', t: 'יש לוחות (לוח כולל חב״ד) שלפיהם גם בשבת חול המועד סוכות חותמים רק ״מְקַדֵּשׁ הַשַּׁבָּת״ – נהגו כמנהג הקהילה.' },
    { r: [167, 168], w: 'avHarachamim', l: 'אַב הָרַחֲמִים' },
  ],
  'shabbat/6': [
    ...amidah({ zachrenu: [5, 6], mashiv: 11, micha: [16, 17], ah: [62, 65], ah0: 'chanukah', vechtov: [67, 68], sefer: [78, 79] }),
    { r: [42, 47], w: '!rc', l: 'תִּכַּנְתָּ שַׁבָּת (מוסף לשבת)' },
    { r: [48, 55], w: 'rc', l: 'אַתָּה יָצַרְתָּ (מוסף לשבת ראש חודש)', y: 'שבת ראש חודש' },
  ],
  'minchashabbat/3': [
    { r: [79, 81], w: 'ledavid', l: 'לְדָוִד ה׳ אוֹרִי', y: 'אלול – הושענא רבה' }, // 1.0.268
    ...amidah({ zachrenu: [5, 6], mashiv: 11, micha: [16, 17], yv: [42, 50], yvDays: [[44, 45], [46, 47], [48, 49]], ah: [55, 58], ah0: 'chanukah', vechtov: [60, 61], sefer: [66, 67] }),
    { r: [77, 78], w: 'tzidkatcha', l: 'צִדְקָתְךָ' },
  ],
  'shabbatbook/1': [
    { r: [1, 2], w: 'shabbat && !ytAny', l: 'הדלקת נרות לשבת', y: 'שבת' },
    { r: [3, 9], w: 'ytAny', l: 'הדלקת נרות ליום טוב', y: 'יום טוב' },
    { r: [4, 5], w: 'yt', h: 1 }, { r: [6, 7], w: 'rh', h: 1 }, { r: [8, 9], w: 'yk', h: 1 },
    { r: [10, 12], w: 'ytAny && !(pesach && d>=21)', l: 'שֶׁהֶחֱיָנוּ', y: 'ליל יום טוב' },
  ],
  // ---------------- Hallel, Rosh Chodesh, festivals ----------------
  'rc/1': [
    { r: [11, 13], w: 'hallel!=half', l: 'לֹא לָנוּ (בחצי הלל אין אומרים)' },
    { r: [16, 18], w: 'hallel!=half', l: 'אָהַבְתִּי (בחצי הלל אין אומרים)' },
    { r: [50, 50], w: 'hallel==half', h: 1 },
    { note: 53, w: 'hoshanot && service!=maariv', t: 'היום אומרים כאן הושענות – ראו ״סדר הושענות״.' },
    { r: [54, 55], w: 'rc', l: 'וְאַבְרָהָם זָקֵן', y: 'ראש חודש' },
  ],
  'rc/3': [
    { r: [9, 10], w: '!geshem', l: 'מוֹרִיד הַטָּל', y: 'קיץ' },
    { r: [11, 12], w: 'geshem', l: 'מַשִּׁיב הָרוּחַ וּמוֹרִיד הַגֶּשֶׁם', y: 'חורף' },
    { r: [45, 48], w: 'chanukah', l: 'עַל הַנִּסִּים', y: 'חנוכה' },
  ],
  'regalim/4': [ // r2: festival Kiddush
    { r: [1, 2], w: '!shabbat', l: 'אַתְקִינוּ (יום טוב בליל חול)' },
    { r: [11, 12], w: 'pesach', h: 1 }, { r: [13, 14], w: 'shavuot', h: 1 }, { r: [15, 16], w: 'sukkot', h: 1 }, { r: [17, 18], w: 'sheminiAtzeret', h: 1 },
    { r: [20, 23], w: 'motzaeiShabbat', l: 'הבדלה בקידוש (יום טוב במוצאי שבת)', y: 'יום טוב במוצאי שבת' },
    { r: [24, 25], w: 'sukkot', l: 'לֵישֵׁב בַּסֻּכָּה', y: 'סוכות' },
    { r: [26, 27], w: '!(pesach && d>=21)', l: 'שֶׁהֶחֱיָנוּ' },
  ],
  'sukkot/2': [ // r2: Hoshana Rabba additions only; the weekday order of the daily Hoshanot is left to the reader (it changes by year)
    { note: 7, w: 'hoshanot && !hoshanaRabba', t: 'סדר ההושענות של כל יום תלוי ביום שבו חל החג – ראו בלוח. התוספות של הושענא רבה מקופלות.' },
    { r: [9, 10], w: 'hoshanaRabba', l: 'תוספת הושענא רבה', h: 1 }, { r: [13, 14], w: 'hoshanaRabba', h: 1 }, { r: [17, 18], w: 'hoshanaRabba', h: 1 },
    { r: [21, 22], w: 'hoshanaRabba', h: 1 }, { r: [25, 27], w: 'hoshanaRabba', h: 1 }, { r: [30, 31], w: 'hoshanaRabba', h: 1 },
    { r: [33, 38], w: 'hoshanaRabba', l: 'הקפות הושענא רבה' },
    { r: [48, 67], w: 'hoshanaRabba', l: 'הושענות של הושענא רבה (תִּתְּנֵנוּ…)', y: 'הושענא רבה' },
  ],
  'regalim/5': [
    { r: [10, 11], w: '!geshem', l: 'מוֹרִיד הַטָּל', y: 'קיץ' },
    { r: [12, 13], w: 'geshem', l: 'מַשִּׁיב הָרוּחַ וּמוֹרִיד הַגֶּשֶׁם', y: 'חורף' },
    { r: [17, 27], w: 'service==shacharit', l: 'קדושה לשחרית', y: '' },
    { note: 98, w: 'omer > 0', t: 'הלילה סופרים ספירת העומר אחרי קדיש שלם – ראו ״ספירת העומר״.' },
    { note: 100, w: 'pesachNight', t: 'הלילה אומרים כאן הלל שלם בברכה – ראו ״סדר הלל״.' },
    { note: 103, w: 'hallel==full && service==shacharit', t: 'היום אומרים הלל שלם – ראו ״סדר הלל״.' },
    { note: 103, w: 'hallel==half && service==shacharit', t: 'היום אומרים חצי הלל (בלי ״לֹא לָנוּ״ ו״אָהַבְתִּי״) – ראו ״סדר הלל״.' },
    { r: [28, 40], w: 'service==mincha', l: 'קדושה למנחה', y: '' },
    { r: [46, 47], w: 'motzaeiShabbat', l: 'וַתּוֹדִיעֵנוּ', y: 'יום טוב במוצאי שבת' },
    { r: [50, 51], w: 'pesach', h: 1 }, { r: [52, 53], w: 'shavuot', h: 1 }, { r: [54, 55], w: 'sukkot', h: 1 }, { r: [56, 57], w: 'sheminiAtzeret', h: 1 },
    { r: [61, 62], w: 'pesach', h: 1 }, { r: [63, 64], w: 'shavuot', h: 1 }, { r: [65, 66], w: 'sukkot', h: 1 }, { r: [67, 68], w: 'sheminiAtzeret', h: 1 },
  ],
  'regalim/7': [
    { r: [10, 11], w: '!geshem', l: 'מוֹרִיד הַטָּל', y: 'קיץ' },
    { r: [12, 13], w: 'geshem', l: 'מַשִּׁיב הָרוּחַ וּמוֹרִיד הַגֶּשֶׁם', y: 'חורף' },
    { r: [16, 32], w: 'shabbat || yt', l: 'קדושה לשבת ויום טוב' },
    { r: [33, 49], w: '!(shabbat || yt)', l: 'קדושה לחול המועד', y: 'חול המועד' },
    { r: [58, 59], w: 'pesach', h: 1 }, { r: [60, 61], w: 'shavuot', h: 1 }, { r: [62, 63], w: 'sukkot', h: 1 }, { r: [64, 65], w: 'sheminiAtzeret', h: 1 },
    { r: [68, 69], w: 'pesach', h: 1 }, { r: [70, 71], w: 'shavuot', h: 1 }, { r: [72, 73], w: 'sukkot', h: 1 }, { r: [74, 75], w: 'sheminiAtzeret', h: 1 },
    { paren: [59, 63, 77], m: 'טוב', w: '!cholHamoed' },
    { r: [78, 79], w: 'shabbat', l: 'וּבְיוֹם הַשַּׁבָּת', y: 'שבת' },
    { r: [80, 82], w: 'pesach && (d==15 || (!il && d==16))', l: 'וּבַחֹדֶשׁ הָרִאשׁוֹן (שני הימים הראשונים של פסח)' },
    { r: [83, 85], w: 'pesach && !(d==15 || (!il && d==16))', l: 'וְהִקְרַבְתֶּם (ששת הימים האחרונים של פסח)' },
    { r: [86, 88], w: 'shavuot', l: 'וּבְיוֹם הַבִּכּוּרִים (שבועות)' },
    { r: [89, 91], w: 'sukkot && (d==15 || (!il && d==16))', l: 'וּבַחֲמִשָּׁה עָשָׂר יוֹם (סוכות)' },
    // r2: Chol haMoed Sukkot – Israel: the day's offering only; Diaspora: the two doubtful days (SA 663:1)
    { note: 92, w: 'chmSukkot && il', t: 'בארץ ישראל אומרים רק את קרבן היום (מוצג למטה).' },
    { note: 92, w: 'chmSukkot && !il', t: 'בחוץ לארץ אומרים את קרבנות שני הימים מספק (מוצגים למטה).' },
    { r: [92, 94], w: 'chmSukkot && ((il && d==16) || (!il && d==17))', l: 'וּבַיּוֹם הַשֵּׁנִי (קרבן)' },
    { r: [95, 97], w: 'chmSukkot && ((il && d==17) || (!il && (d==17 || d==18)))', l: 'וּבַיּוֹם הַשְּׁלִישִׁי (קרבן)' },
    { r: [98, 100], w: 'chmSukkot && ((il && d==18) || (!il && (d==18 || d==19)))', l: 'וּבַיּוֹם הָרְבִיעִי (קרבן)' },
    { r: [101, 103], w: 'chmSukkot && ((il && d==19) || (!il && (d==19 || d==20)))', l: 'וּבַיּוֹם הַחֲמִישִׁי (קרבן)' },
    { r: [104, 106], w: 'chmSukkot && ((il && d==20) || (!il && (d==20 || d==21)))', l: 'וּבַיּוֹם הַשִּׁשִּׁי (קרבן)' },
    { note: 104, w: 'hoshanaRabba && il', t: 'היום הושענא רבה: בארץ ישראל אומרים כאן ״וּבַיּוֹם הַשְּׁבִיעִי פָּרִים שִׁבְעָה…״ (במדבר כט, לב–לד) – אינו בסידור זה.' },
    { note: 106, w: 'hoshanaRabba && !il', t: 'היום הושענא רבה: מוסיפים כאן גם ״וּבַיּוֹם הַשְּׁבִיעִי פָּרִים שִׁבְעָה…״ (במדבר כט, לב–לד) – אינו בסידור זה.' },
    { r: [107, 109], w: 'sheminiAtzeret', l: 'בַּיּוֹם הַשְּׁמִינִי (שמיני עצרת)' },
    { r: [110, 111], w: 'shabbat', l: 'יִשְׂמְחוּ בְמַלְכוּתְךָ', y: 'שבת' },
  ],
  'chanukah/1': [{ r: [7, 8], w: 'chanukahFirst', l: 'שֶׁהֶחֱיָנוּ (רק בלילה הראשון)', y: 'הלילה הראשון' }],
  // ---------------- Bedtime Shema, Tikkun Chatzot ----------------
  'shema/1': [
    { r: [0, 1], ...SHABBAT_YT_OMIT, l: 'רִבּוֹנוֹ שֶׁל עוֹלָם הֲרֵינִי מוֹחֵל' },
    { r: [3, 4], ...SHABBAT_YT_OMIT, l: 'וְהָגֵן בַּעֲדֵנוּ' },
    { r: [25, 36], ...TACH, l: 'וידוי' },
    { r: [44, 45], ...SHABBAT_YT_OMIT, l: 'לַמְנַצֵּחַ… בְּבוֹא אֵלָיו נָתָן' },
  ],
  'chatzot/1': [
    { r: [15, 31], ...TACH, l: 'תיקון רחל' },
    { r: [41, 42], ...TACH, l: 'לַמְנַצֵּחַ… יַעַנְךָ' },
    { r: [50, 51], ...TACH, l: 'לַמְנַצֵּחַ… בְּבוֹא אֵלָיו נָתָן' },
  ],
  // ---------------- Birkat haMazon (row 46–48; "מגדול" always, by Dudi's ruling 2026-12-08) ----------------
  'brachot/4': [
    { r: [2, 6], w: 'tachanun && !(shabbat || ytAny)', l: 'עַל נַהֲרוֹת בָּבֶל (ימות החול)' },
    { r: [7, 11], w: '!(tachanun && !(shabbat || ytAny))', l: 'שִׁיר הַמַּעֲלוֹת (שבת, יום טוב וימים שאין אומרים בהם תחנון)' },
    { r: [56, 61], w: 'alHanisim', l: 'עַל הַנִּסִּים', y: 'חנוכה / פורים' }, { r: [58, 59], w: 'chanukah', h: 1 }, { r: [60, 61], w: 'purim', h: 1 },
    { r: [72, 73], w: 'shabbat', l: 'רְצֵה וְהַחֲלִיצֵנוּ', y: 'שבת' },
    { note: 74, w: 'yk', t: 'חולה שאוכל ביום הכיפורים אומר ״יַעֲלֶה וְיָבֹא״ ובו ״יוֹם הַכִּפֻּרִים הַזֶּה״ (שו״ע או״ח תריח, י) – אינו בסידור זה.' }, // r3
    { r: [74, 92], w: 'rc || ytAny || cholHamoed', l: 'יַעֲלֶה וְיָבֹא', y: 'ראש חודש / יום טוב / חול המועד' },
    { r: [76, 77], w: 'yaalehDay==rc', h: 1 }, { r: [78, 79], w: 'yaalehDay==pesach', h: 1 }, { r: [80, 81], w: 'yaalehDay==sukkot', h: 1 },
    { r: [82, 83], w: 'yaalehDay==rh', h: 1 }, { r: [84, 85], w: 'yaalehDay==shavuot', h: 1 }, { r: [86, 87], w: 'yaalehDay==shmini', h: 1 },
    { r: [89, 90], w: 'yt', h: 1 },
    { r: [95, 143], w: 'false', l: 'למי ששכח לומר את התוספת של היום' },
    { r: [162, 163], w: 'shabbat', h: 1 }, { r: [164, 165], w: 'rc', h: 1 }, { r: [166, 167], w: 'ytAny', h: 1 }, { r: [168, 169], w: 'rh', h: 1 },
    { r: [170, 171], w: 'sukkot', h: 1 },
    { r: [172, 174], w: 'false', l: 'מי ששכח ״על הניסים״' },
    { r: [176, 178], w: 'false', h: 1, always: 1 },             // Chabad: always מגדול (Dudi, 8.12.2026)
    { note: 176, w: 'true', t: 'בנוסח חב״ד אומרים תמיד ״מִגְדּוֹל״, גם בימות החול.', always: 1 },
    { sub: 179, w: 'true', t: 'מִגְדּוֹל', say: 'מִגְדּ֫וֹל', always: 1 },
  ],
  'levana/1': [{ note: 0, w: 'true', t: '' }],
  'omer/1': [{ note: 5, w: 'true', t: '' }],
};

// ---------------- tiny expression evaluator (no eval) ----------------
const TOK = /\s*(\|\||&&|==|!=|>=|<=|[!()<>]|[A-Za-z_][A-Za-z0-9_]*|\d+)/y;
function tokenize(src) { const out = []; TOK.lastIndex = 0; let m; while (TOK.lastIndex < src.length && (m = TOK.exec(src))) out.push(m[1]); if (TOK.lastIndex < src.trimEnd().length) throw new Error(`bad expression: ${src}`); return out; }
const cache = new Map();
export function compile(src) {
  if (cache.has(src)) return cache.get(src);
  const t = tokenize(src); let i = 0;
  const peek = () => t[i], next = () => t[i++];
  const atom = () => {
    const x = next();
    if (x === '!') { const f = atom(); return s => !f(s); }
    if (x === '(') { const f = or(); if (next() !== ')') throw new Error(`missing ) in ${src}`); return f; }
    if (x === 'true') return () => true;
    if (x === 'false') return () => false;
    if (/^\d+$/.test(x)) return () => +x;
    if (!/^[A-Za-z_]/.test(x || '')) throw new Error(`bad token ${x} in ${src}`);
    return s => s[x];
  };
  const cmp = () => {
    const a = atom(), op = peek();
    if (['==', '!=', '>=', '<=', '>', '<'].includes(op)) {
      next(); const w = next();
      const b = /^\d+$/.test(w) ? +w : w === 'true' ? true : w === 'false' ? false : w; // bare word = literal
      return { '==': s => a(s) === b || (b === null && a(s) == null), '!=': s => a(s) !== b, '>=': s => a(s) >= b, '<=': s => a(s) <= b, '>': s => a(s) > b, '<': s => a(s) < b }[op];
    }
    return a;
  };
  const and = () => { let f = cmp(); while (peek() === '&&') { next(); const g = cmp(), h = f; f = s => !!h(s) && !!g(s); } return f; };
  const or = () => { let f = and(); while (peek() === '||') { next(); const g = and(), h = f; f = s => !!h(s) || !!g(s); } return f; };
  const fn = or();
  if (i !== t.length) throw new Error(`trailing tokens in ${src}`);
  cache.set(src, fn);
  return fn;
}
export const holds = (expr, state) => !!compile(expr)(state);
