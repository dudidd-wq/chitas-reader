// 1.0.270: Siddur fixes verified against Sefer HaMinhagim – Minhagei Chabad (Kehot 5726, HebrewBooks 30479),
// with the printed Siddur Tehillat Hashem (Kehot 5744, HebrewBooks 16091) and Raskin (Kehot 5764, HebrewBooks 30450),
// and Dudi's rulings: Tefillat HaDerech "וְתִתְּנֵנִי", El Erech Apayim only when Tachanun is said, Half Hallel blessings.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HDate, months } from '../site/js/vendor/hebcal.js';
import { dayState } from '../site/js/tefila-state.js';
import { buildSiddurDoc } from '../site/js/texts.js';
import { resolveInline } from '../site/js/siddur-smart.js';
import { SIDDUR_CONDITIONS } from '../site/js/siddur-conditions.js';

const SITE = new URL('../site/', import.meta.url);
globalThis.fetch = async u => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(new URL(String(u).replace(/^\//, ''), SITE))) });
const rows = key => JSON.parse(fs.readFileSync(new URL(`data/siddur/${key}.json`, SITE)));
const plain = s => String(s ?? '').replace(/<[^>]+>/g, '').replace(/[\u0591-\u05AF\u05BD]/g, '');
const txt = b => plain(b.text ?? b.html ?? '');
const st = (y, m, d, il = true, service = 'shacharit') => dayState({ hd: new HDate(d, m, y), service, il });
async function shown(book, n, state, lang = 'he') {
  const doc = await buildSiddurDoc(book, n, { smart: state, lang });
  return doc.blocks.filter(b => !b.fold && !b.hidden);
}
const joined = bs => bs.map(txt).join('\n');
const all = files => files;

test('H1: Shabbat Shacharit Yotzer has הכל יודוך … אין כערכך (Tehillat Hashem printed 203–204, Raskin רפז–רפח)', () => {
  const d = rows('shabbat/1');
  assert.match(plain(d.b[181][1]), /יוֹצֵר אוֹר/);
  const t = plain(d.b[182][1]);
  assert.equal(d.b[182][0], 'p');
  assert.ok(t.startsWith('הַכֹּל יוֹדוּךָ, וְהַכֹּל יְשַׁבְּחוּךָ, וְהַכֹּל יֹאמְרוּ: אֵין קָדוֹשׁ כַּיָי.'));
  for (const s of ['הַכֹּל יְרוֹמְמוּךָ סֶּלָה, יוֹצֵר הַכֹּל.', 'הָאֵל הַפּוֹתֵחַ בְּכָל יוֹם דַּלְתוֹת שַׁעֲרֵי מִזְרָח, וּבוֹקֵעַ חַלּוֹנֵי רָקִיעַ,',
    'וּמֵאִיר לְעוֹלָם כֻּלּוֹ וּלְיוֹשְׁבָיו, שֶׁבָּרָא בְּמִדַּת הָרַחֲמִים.', 'הַמֵּאִיר לָאָרֶץ וְלַדָּרִים עָלֶיהָ בְּרַחֲמִים,', 'מָה רַבּוּ מַעֲשֶׂיךָ יְהֹוָה,',
    'אֵין עֲרוֹךְ לְךָ וְאֵין זוּלָתֶךָ, אֶפֶס בִּלְתֶּךָ, וּמִי דוֹמֶה לָּךְ.', 'וְאֵין זוּלָתְךָ מַלְכֵּנוּ לְחַיֵּי הָעוֹלָם הַבָּא.', 'אֶפֶס בִּלְתְּךָ גּוֹאֲלֵנוּ לִימוֹת הַמָּשִׁיחַ,',
    'וְאֵין דּוֹמֶה לְךָ מוֹשִׁיעֵנוּ לִתְחִיַּת הַמֵּתִים:']) assert.ok(t.includes(s), s);
  assert.match(plain(d.b[184][1]), /^אֵל אָדוֹן/);
  assert.ok(d.say['182'] && plain(d.say['182']).includes('הַכֹּל יוֹדוּךָ'), 'speech layer present');
});

test('H2: Shabbat Motzaei Yom Tov / Rosh haShanah – Kabbalat Shabbat starts at מזמור לדוד', async () => {
  const cases = [[5787, months.SIVAN, 7, true], [5789, months.TISHREI, 3, true], [5789, months.NISAN, 22, true], [5789, months.TISHREI, 3, false], [5789, months.TISHREI, 24, false]];
  for (const [y, m, d, il] of cases) {
    const s = st(y, m, d, il, 'maariv');
    assert.equal(s.dow, 6);
    assert.equal(s.kabbalatFromMizmor, true, `${d}/${m}/${y} il=${il}`);
    const t = joined(await shown('kabbalat', 2, s));
    assert.doesNotMatch(t, /לְכוּ נְרַנְּנָה/, `${d}/${m}/${y} il=${il}`);
    assert.match(t, /מִזְמוֹר לְדָוִד/);
  }
  // an ordinary Shabbat keeps Lechu Neranena
  const ord = joined(await shown('kabbalat', 2, st(5787, months.KISLEV, 6, true, 'maariv')));
  assert.match(ord, /לְכוּ נְרַנְּנָה/);
  const note = rows('kabbalat/2').b[0];
  assert.match(note[1], /Motzaei Yom Tov/);
  assert.match(note[2], /מוצאי יום טוב או מוצאי ראש השנה/);
});

test('H3: Lecha Dodi on Rosh haShanah / Yom Kippur Shabbat keeps ברנה ובצהלה; בשמחה only on the Regalim', () => {
  const d = rows('kabbalat/2');
  const i = d.b.findIndex(b => b[0] === 'p' && /During Festivals/.test(b[1]));
  assert.ok(i > 0);
  for (const [y, m, dd] of [[5787, months.TISHREI, 1], [5788, months.TISHREI, 1], [5789, months.TISHREI, 10]]) {
    const s = st(y, m, dd, true, 'maariv'); assert.equal(s.dow, 6);
    const r = plain(resolveInline(d.b[i][1], d.say[String(i)], s).html);
    assert.match(r, /גַּם בְּרִנָּה וּבְצָהֳלָה/, `${dd}/${m}/${y}`);
    assert.doesNotMatch(r, /בְּשִׂמְחָה/);
  }
  // Shabbat Chol haMoed Sukkot: בשמחה
  const chm = st(5789, months.TISHREI, 17, true, 'maariv'); assert.equal(chm.dow, 6);
  assert.match(plain(resolveInline(d.b[i][1], d.say[String(i)], chm).html), /בְּשִׂמְחָה וּבְצָהֳלָה/);
});

test('H4: Maariv of Shabbat / Yom Tov – no שיר המעלות הנה ברכו / ה׳ צבאות before Half Kaddish', async () => {
  for (const s of [st(5787, months.KISLEV, 6, true, 'maariv'), st(5787, months.NISAN, 15, true, 'maariv')]) {
    const t = joined(await shown('kabbalat', 3, s));
    assert.doesNotMatch(t, /שִׁיר הַמַּעֲלוֹת הִנֵּה בָּרְכוּ/);
    assert.doesNotMatch(t, /יְהֹוָה צְבָאוֹת עִמָּנוּ/);
    assert.match(t, /יִתְגַּדַּל/);
  }
  // weeknight Maariv still has them
  assert.match(joined(await shown('maariv', 1, st(5787, months.KISLEV, 8, true, 'maariv'))) + joined(await shown('maariv', 3, st(5787, months.KISLEV, 8, true, 'maariv'))), /יְהֹוָה צְבָאוֹת עִמָּנוּ/);
});

test('H5: וְהַמְרַחֵם with vav in Yom Tov Amidah, Yom Tov / Chol haMoed Musaf and Rosh Chodesh Musaf', () => {
  for (const [k, i] of [['regalim/5', 76], ['regalim/7', 119], ['rc/3', 44]]) {
    const d = rows(k);
    assert.match(plain(d.b[i][1]), /רַחֲמֶיךָ, וְהַמְרַחֵם, כִּי/, k);
    assert.match(plain(d.say[String(i)]), /וְהַמְרַחֵם/, k + ' say');
  }
  for (const [k, i] of [['kabbalat/5', 41], ['shabbat/3', 55], ['shabbat/6', 61], ['minchashabbat/3', 54], ['maariv/3', 75]]) assert.match(plain(rows(k).b[i][1]), /וְהַמְרַחֵם/, k);
  assert.match(plain(rows('mincha/2').b[93][1]), /רַחֲמֶיךָ, הַמְרַחֵם, כִּי/); // weekday Mincha: without vav
});

test('H6: Shabbat Mincha – לְדָוִד ה׳ אוֹרִי from Rosh Chodesh Elul to Hoshana Rabbah, before Aleinu', async () => {
  const d = rows('minchashabbat/3');
  assert.match(plain(d.b[81][1]), /^לְדָוִד, יְהֹוָה אוֹרִי/);
  assert.equal(plain(d.b[81][1]), plain(rows('mincha/3').b[31][1]));
  assert.equal(d.say['81'], rows('mincha/3').say['31']);
  assert.ok(d.b.findIndex(b => b[0] === 'p' && /^עָלֵינוּ/.test(b[1])) > 81);
  const inSeason = joined(await shown('minchashabbat', 3, st(5787, months.ELUL, 6, true, 'mincha')));
  assert.match(inSeason, /לְדָוִד, יְהֹוָה אוֹרִי/);
  const hr = joined(await shown('minchashabbat', 3, st(5787, months.TISHREI, 21, true, 'mincha')));
  assert.match(hr, /לְדָוִד, יְהֹוָה אוֹרִי/);
  const out = joined(await shown('minchashabbat', 3, st(5787, months.KISLEV, 6, true, 'mincha')));
  assert.doesNotMatch(out, /לְדָוִד, יְהֹוָה אוֹרִי/);
});

test('H7: Rosh haShanah candle lighting – שֶׁל יוֹם הַזִּכָּרוֹן', () => {
  const d = rows('shabbatbook/1');
  assert.match(plain(d.b[7][1]), /לְהַדְלִיק נֵר שֶׁל \(On Shabbat add – שַׁבָּת וְשֶׁל\) יוֹם הַזִּכָּרוֹן:/);
  assert.match(plain(d.say['7']), /יוֹם הַזִּכָּרוֹן/);
});

test('M1: weekday Mincha – אַךְ צַדִּיקִים after אַל תִּירָא', () => {
  const d = rows('mincha/3');
  assert.match(plain(d.b[43][1]), /^אַל תִּירָא/);
  assert.equal(plain(d.b[44][1]), plain(rows('maariv/3').b[135][1]));
  assert.equal(d.say['44'], rows('maariv/3').say['135']);
});

test('M2: Tefillat HaDerech – וְתִתְּנֵנִי (Dudi: "ותתנני - ביוד")', () => {
  const d = rows('derech/1');
  assert.match(plain(d.b[4][1]), /וְתִתְּנֵנִי לְחֵן וּלְחֶסֶד/);
  assert.doesNotMatch(plain(d.b[4][1]), /וְתִתְּנֵנוּ/);
  assert.match(plain(d.say['4']), /וְתִתְּנֵנִי/);
});

test('M3: striking the chest at סלח לנו – never at Maariv, only when Tachanun is said', async () => {
  const strike = /מכים קלות|strike the chest/;
  for (const lang of ['he', 'en']) {
    assert.doesNotMatch(joined(await shown('maariv', 3, st(5787, months.KISLEV, 8, true, 'maariv'), lang)), strike);
    assert.match(joined(await shown('shacharit', 3, st(5787, months.KISLEV, 8, true, 'shacharit'), lang)), strike);   // Tuesday, Tachanun
    assert.doesNotMatch(joined(await shown('shacharit', 3, st(5787, months.KISLEV, 26, true, 'shacharit'), lang)), strike); // Chanukah
    assert.match(joined(await shown('mincha', 2, st(5787, months.KISLEV, 8, true, 'mincha'), lang)), strike);
    assert.doesNotMatch(joined(await shown('mincha', 2, st(5787, months.KISLEV, 26, true, 'mincha'), lang)), strike);
  }
});

test("M4: Tisha B'Av – tallit / tefillin and Shir Shel Yom not in Shacharit; Mincha note", async () => {
  const tb = st(5787, months.AV, 9, true, 'shacharit'); assert.equal(tb.tishaBav, true);
  const bk = joined(await shown('boker', 1, tb));
  assert.doesNotMatch(bk, /לְהִתְעַטֵּף בְּצִיצִית/);
  assert.match(bk, /תשעה באב: אין מתעטפים בטלית/);
  const ss = joined(await shown('shacharit', 6, tb));
  assert.doesNotMatch(ss, /הַיּוֹם, יוֹם/);
  assert.match(ss, /תשעה באב: אין אומרים שיר של יום/);
  const mn = joined(await shown('mincha', 2, st(5787, months.AV, 9, true, 'mincha')));
  assert.match(mn, /תשעה באב: לפני מנחה לובשים טלית ותפילין/);
  const reg = joined(await shown('boker', 1, st(5787, months.AV, 12, true, 'shacharit')));
  assert.match(reg, /לְהִתְעַטֵּף בְּצִיצִית/);
});

test('M5: Ashrei – זֶכֶר רַב טוּבְךָ with segol everywhere', () => {
  const dir = new URL('data/siddur/', SITE);
  for (const f of fs.readdirSync(dir, { recursive: true }).map(String).filter(f => /\d+\.json$/.test(f))) {
    const s = fs.readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(s, /(<b>)?זֵ(<\/b>)?כֶר רַב/, f);
  }
  assert.match(rows('shacharit/1').b[24][1], /<b>זֶ<\/b>כֶר רַב טוּבְךָ/);
  assert.match(rows('shacharit/5').b[67][1], /<b>זֶ<\/b>כֶר רַב טוּבְךָ/);
});

test('M6: Havdalah in Yom Tov Kiddush on Motzaei Shabbat – no looking at fingernails', () => {
  const b = rows('regalim/4').b[20];
    assert.doesNotMatch(b[1], /look at your fingernails|gaze at the fingernails/i);
  assert.match(b[1], /does not look at the fingernails/);
  assert.match(b[2], /ואין מביטים בציפורניים/);
});

test('M7: Aliyah – head turned to the right before the first blessing', () => {
  for (const [k, i] of [['shacharit/5', 17], ['shabbat/5', 41], ['minchashabbat/2', 16]]) {
    const b = rows(k).b[i];
    assert.match(b[1], /turned slightly to the right/, k);
    assert.doesNotMatch(b[1], /turned slightly to the left/, k);
    assert.doesNotMatch(b[2], /שמאלה|לשמאל/, k);
    assert.match(b[2], /ימינה|לימין/, k);
  }
});

test('M8: Vihi Noam – instruction to say אֹרֶךְ יָמִים twice', () => {
  const b = rows('maariv/3').b[108];
  assert.match(b[1], /said twice/);
  assert.match(b[2], /כופלים את הפסוק/);
});

test('L1: Al HaMichyah – wine and fruit: וְעַל פְּרִי הַגֶּפֶן וְהַפֵּרוֹת', () => {
  const d = rows('brachot/5');
  for (const i of [32, 40]) { assert.match(d.b[i][1], /וְעַל פְּרִי הַגֶּפֶן וְהַפֵּרוֹת/); assert.match(d.b[i][2], /וְעַל פְּרִי הַגֶּפֶן וְהַפֵּרוֹת/); }
});

test('L2: tzitzit in Krias Shema held in the left hand, six kisses', () => {
  const a = rows('shacharit/1').b[90][1];
  assert.match(a, /hold them in the left hand/);
  assert.doesNotMatch(a, /right hand/);
  const b = rows('shacharit/2').b[11];
  assert.match(b[1], /held in the left hand/);
  assert.match(b[1], /six times/);
  assert.match(b[2], /ביד שמאל/);
  assert.match(b[2], /שש פעמים/);
  const idx = JSON.parse(fs.readFileSync(new URL('data/siddur/index.json', SITE)));
  assert.equal(idx.heRuns['At this point it is customary to gather the tzitzit and hold them in the left hand, near the heart'], 'נוהגים כאן לאסוף את הציציות ולהחזיקן ביד שמאל, כנגד הלב');
});

test('L3: וְשָׁמְרוּ and the Festival verses after Hashkiveinu are folded (not Chabad custom)', async () => {
  const t = joined(await shown('kabbalat', 4, st(5787, months.KISLEV, 6, true, 'maariv')));
  assert.doesNotMatch(t, /וְשָׁמְרוּ בְנֵי יִשְׂרָאֵל/);
});

test('L4: standing for Kiddush on Shabbat and Yom Tov nights', () => {
  for (const [k, i] of [['shabbatbook/3', 4], ['regalim/4', 4]]) { assert.match(rows(k).b[i][1], /stand for Kiddush/, k); assert.match(rows(k).b[i][2], /לקדש מעומד/, k); }
});

test('L5: Ana BeKoach in Kabbalat Shabbat said quietly', () => {
  const b = rows('kabbalat/2').b[14];
  assert.match(b[1], /said quietly/);
  assert.match(b[2], /אומרים בלחש/);
});

test('L6: Hodu before Erev Shabbat Mincha omitted when Friday is Yom Tov or Chol haMoed', async () => {
  const fri = st(5789, months.TISHREI, 16, true, 'mincha'); assert.equal(fri.dow, 5);
  assert.doesNotMatch(joined(await shown('kabbalat', 1, fri)), /הוֹדוּ לַיהֹוָה כִּי טוֹב/);
  const ord = st(5789, months.KISLEV, 6, true, 'mincha'); assert.equal(ord.dow, 5);
  assert.match(joined(await shown('kabbalat', 1, ord)), /הוֹדוּ לַיהֹוָה כִּי טוֹב/);
});

test('L7: Chanukah menorah – בעובי המזוזה בחלל פתח החדר in both notes', () => {
  const d = rows('chanukah/1');
  assert.match(d.b[0][2], /בעובי המזוזה בחלל הפתח/);
  assert.match(d.b[1][2], /בעובי המזוזה בחלל פתח החדר/);
  assert.doesNotMatch(d.b[1][2], /כנגד המזוזה/);
  assert.doesNotMatch(d.b[1][1], /opposite the mezuzah/);
});

test('L8: local-only "ברית / חתן" toggle hides Tachanun for that Hebrew day', () => {
  const app = fs.readFileSync(new URL('js/app.js', SITE), 'utf8');
  assert.match(app, /data-ss-brit/);
  assert.match(app, /ברית \/ חתן \(אין תחנון היום\)/);
  assert.match(app, /localStorage\.setItem\(BRIT_KEY/);
  assert.doesNotMatch(app, /fetch\([^)]*brit/i);
  assert.match(app, /britChatanDay\(\) === st\.iso/);
});

test('F1: אֵל אֶרֶךְ אַפַּיִם only on Monday/Thursday when Tachanun is said (kept, Dudi)', () => {
  const e = SIDDUR_CONDITIONS['shacharit/4'].find(x => x.l === 'אֵל אֶרֶךְ אַפַּיִם');
  assert.equal(e.w, 'tachanun && monThu');
});

test('F16: Half Hallel – the individual blesses quietly, finishes before the Chazzan and answers Amen (opening and closing)', () => {
  const d = rows('rc/1');
  for (const i of [1, 50]) {
    assert.match(d.b[i][1], /quietly, finishes it before the Chazzan, and answers/, `rc/1 ${i}`);
    assert.match(d.b[i][2], /בלחש, מסיים לפני החזן, ועונה ״אָמֵן״ על ברכת החזן/, `rc/1 ${i}`);
    assert.doesNotMatch(d.b[i][1], /covered by the Chazzan/);
  }
  assert.match(d.b[50][1], /closing blessing/);
  assert.match(d.b[50][2], /ברכת הסיום/);
});

test('version 1.0.270', () => {
  assert.match(fs.readFileSync(new URL('sw.js', SITE), 'utf8'), /const VERSION = '1\.0\.270'/);
});
