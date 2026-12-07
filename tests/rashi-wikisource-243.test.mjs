// 1.0.243: Wikisource vocalized Rashi for display + speech, without breaking 1.0.242 prep.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareForTTS as P, fillUnvocalFromVerse } from '../site/js/tts-prep.js';

const H = { stress: true, divineName: 'hashem', unit: 'chumash' };
const N = x => x.normalize('NFC');
const g37 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Genesis/37.json', import.meta.url)));
const ex20 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Exodus/20.json', import.meta.url)));
const sources = JSON.parse(fs.readFileSync(new URL('../site/data/sources.json', import.meta.url)));
const sw = fs.readFileSync(new URL('../site/sw.js', import.meta.url), 'utf8');

test('Vayeshev first aliyah display is fully vocalized Wikisource Rashi', () => {
  const blob = g37.r.slice(0, 11).flat().join(' ');
  for (const p of ['בַּעֲשָׂרָה', 'מִדְרַשׁ אַגָּדָה', 'דָּבָר אַחֵר', 'וַיֵּשֶׁב יַעֲקֹב', 'עַל שֵׁם']) {
    assert.match(blob, new RegExp(p));
  }
  assert.doesNotMatch(blob, /בְּי'\s*דוֹרוֹת/);
  assert.ok(g37.rSrc[0][0] === 'wikisource' || g37.rSrc[0][0] === 'wikisource_extract');
});

test('already-expanded midrash and numerals are not doubled by speech prep', () => {
  const once = N(P('וּמִדְרַשׁ אַגָּדָה דּוֹרֵשׁ', H));
  assert.equal((once.match(/מִדְרַשׁ אַגָּדָה/g) || []).length, 1);
  assert.doesNotMatch(once, /מִדְרַשׁ אַגָּדָה מִדְרַשׁ/);
  const asara = N(P('בַּעֲשָׂרָה דוֹרוֹת', H));
  assert.match(asara, /בַּעֲשָׂרָה דוֹרוֹת/);
  // today's stored speech text already has the expansions
  const spoken = N(P(fillUnvocalFromVerse(g37.rs[1][0], g37.v[1], g37.v.slice(0, 11)), { ...H, cites: true }));
  assert.match(spoken, /מִדְרַשׁ אַגָּדָה/);
  assert.doesNotMatch(spoken, /מִדְרַשׁ אַגָּדָה מִדְרַשׁ אַגָּדָה/);
  assert.doesNotMatch(spoken, /וּמִ"אַ|מִ"אַ/);
});

test('Exodus 20:5 does not include the omitted Wikisource addition about 500-to-1 midah', () => {
  const blob = ex20.r.flat().join(' ');
  assert.doesNotMatch(blob, /מִדָּה טוֹבָה יְתֵרָה/);
  assert.doesNotMatch(blob, /חֲמֵשׁ מֵאוֹת/);
  assert.doesNotMatch(blob, /אחת על חמש מאות|אַחַת עַל חֲמֵשׁ/);
});

test('settings sources credit Wikisource CC BY-SA and Chumash Silberman', () => {
  assert.equal(sources.rashi.license, 'CC-BY-SA');
  assert.match(sources.rashi.versionTitleInHebrew, /ויקיטקסט/);
  assert.match(sources.rashi.versionTitleInHebrew, /זילברמן/);
  assert.match(sources.rashi.versionSource, /wikisource\.org/);
  assert.match(sw, /const VERSION = '1\.0\.(24[3-9]|2[5-9]\d|[3-9]\d\d)'/); // 1.0.244+: later deploys keep this release
});

test('verses are unchanged and every comment still has speech text', () => {
  assert.equal(g37.v.length, g37.r.length);
  assert.equal(g37.r.length, g37.rs.length);
  for (let i = 0; i < g37.r.length; i++) {
    assert.equal(g37.r[i].length, g37.rs[i].length, `verse ${i + 1}`);
  }
});

test('Wikisource Rashi display and speech contain no leaked http(s) URLs', () => {
  const books = fs.readdirSync(new URL('../site/data/torah', import.meta.url), { withFileTypes: true }).filter(x => x.isDirectory());
  for (const b of books) {
    const dir = new URL('../site/data/torah/' + b.name + '/', import.meta.url);
    for (const f of fs.readdirSync(dir).filter(x => /^\d+\.json$/.test(x))) {
      const d = JSON.parse(fs.readFileSync(new URL(f, dir)));
      const blob = JSON.stringify(d.r) + JSON.stringify(d.rs);
      assert.doesNotMatch(blob, /https?:/i, b.name + '/' + f);
    }
  }
});

const ex15 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Exodus/15.json', import.meta.url)));
const ex24 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Exodus/24.json', import.meta.url)));
const appJs = fs.readFileSync(new URL('../site/js/app.js', import.meta.url), 'utf8');

test('extracted heads cited in the first review have word boundaries and no leftover suffix', () => {
  assert.match(ex15.r[15][2], /^<b>עַד יַעֲבֹר\.\.\. עַד יַעֲבֹר<\/b>\. כְּתַרְגּוּמוֹ/);
  assert.match(ex15.rs[15][2], /^עַד יַעֲבֹר\.\.\. עַד יַעֲבֹר\. כְּתַרְגּוּמוֹ/);
  assert.match(ex20.r[12][0], /^<b>לֹא תִנְאָף<\/b>\. אֵין נֵאוּף/);
  assert.doesNotMatch(ex20.r[12][0], /לֹאתִנְאָף|\. ף אֵין/);
  assert.match(ex24.r[0][0], /^<b>וְאֶל מֹשֶׁה אָמַר עֲלֵה<\/b>\. פָּרָשָׁה זוֹ/);
  assert.doesNotMatch(ex24.r[0][0], /<\/b>\. עֲלֵה פָּרָשָׁה/);
  assert.doesNotMatch(ex24.r[0][0], /וְאֶלמֹשֶׁהאָמַר|\. ַר עֲלֵה/);
  assert.match(ex24.r[10][2], /^<b>וַיֶּחֱזוּ אֶת הָאֱלֹהִים<\/b>\. הָיוּ מִסְתַּכְּלִין/);
  assert.doesNotMatch(ex24.r[10][2], /וַיֶּחֱזוּאֶתהָאֱלֹהִים|\. ים הָיוּ/);
  assert.match(ex24.r[15][0], /^<b>וַיְכַסֵּהוּ הֶעָנָן<\/b>\. רַבּוֹתֵינוּ חוֹלְקִין/);
  assert.doesNotMatch(ex24.r[15][0], /וַיְכַסֵּהוּהֶעָנָן|\. ן רַבּוֹתֵינוּ/);
  const spoken = N(P(fillUnvocalFromVerse(ex20.rs[12][0], ex20.v[12], ex20.v), { ...H, cites: true }));
  assert.match(spoken, /^לֹא תִנְאָף/);
  assert.doesNotMatch(spoken, /^לֹאתִנְאָף|^ף /);
});

test('no Rashi comment body starts with an orphan niqqud mark, and display letters match speech', () => {
  const books = fs.readdirSync(new URL('../site/data/torah', import.meta.url), { withFileTypes: true }).filter(x => x.isDirectory());
  const letters = s => (s || '').replace(/<[^>]+>/g, '').replace(/[^\u05D0-\u05EA]/g, '');
  for (const b of books) {
    const dir = new URL('../site/data/torah/' + b.name + '/', import.meta.url);
    for (const f of fs.readdirSync(dir).filter(x => /^\d+\.json$/.test(x))) {
      const d = JSON.parse(fs.readFileSync(new URL(f, dir)));
      for (let vi = 0; vi < d.r.length; vi++) {
        for (let ci = 0; ci < d.r[vi].length; ci++) {
          const html = d.r[vi][ci];
          const m = /<\/b>\s*[.:]?\s*(.*)$/s.exec(html || '');
          if (m && m[1] && /^[\u0591-\u05C7]/.test(m[1])) {
            assert.fail(`${b.name}/${f} ${vi + 1} c${ci + 1} body starts with orphan niqqud`);
          }
          assert.equal(letters(html), letters(d.rs[vi][ci]), `${b.name}/${f} ${vi + 1} c${ci + 1} r/rs letters`);
        }
      }
    }
  }
});

test('About names the Wikisource Silberman Rashi edition and CC BY-SA 4.0', () => {
  const start = appJs.indexOf('function renderAbout()');
  const end = appJs.indexOf('\nfunction ', start + 10);
  const about = appJs.slice(start, end);
  assert.match(about, /רש״י מנוקד על המקרא/);
  assert.match(about, /ויקיטקסט/);
  assert.match(about, /זילברמן/);
  assert.match(about, /CC BY-SA 4\.0/);
  assert.match(about, /creativecommons\.org\/licenses\/by-sa\/4\.0/);
});

const dt10 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Deuteronomy/10.json', import.meta.url)));
const lv2 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Leviticus/2.json', import.meta.url)));
const lv7 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Leviticus/7.json', import.meta.url)));
const nu3 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Numbers/3.json', import.meta.url)));

test('Deuteronomy 10:8 comment 2 keeps its own head and does not repeat comment 1', () => {
  assert.match(dt10.r[7][0], /^<b>בָּעֵת הַהִוא הִבְדִּיל ה' וְגוֹמֵר<\/b>\. מוּסָב לָעִנְיָן הָרִאשׁוֹן/);
  assert.match(dt10.r[7][1], /^<b>בָּעֵת הַהִוא<\/b>\. בַּשָּׁנָה הָרִאשׁוֹנָה/);
  assert.doesNotMatch(dt10.r[7][1], /מוּסָב לָעִנְיָן הָרִאשׁוֹן/);
  assert.doesNotMatch(dt10.r[7][1], /הִבְדִּיל ה' וְגוֹמֵר/);
});

test('Exodus 24:16 comment 1 completes מראש חודש עד עצרת and is not truncated', () => {
  assert.match(ex24.r[15][0], /שֶׁמֵּרֹאשׁ חֹדֶשׁ עַד עֲצֶרֶת, יוֹם מַתַּן תּוֹרָה/);
  assert.match(ex24.rs[15][0], /שֶׁמֵּרֹאשׁ חֹדֶשׁ עַד עֲצֶרֶת, יוֹם מַתַּן תּוֹרָה/);
  assert.doesNotMatch(ex24.r[15][0], /שֶׁמֵּרֹאשׁ$/);
});

test('split comments that shared a merged Wikisource paragraph keep distinct dbburim', () => {
  assert.match(lv2.r[13][3], /^<b>גֶּרֶשׂ כַּרְמֶל<\/b>\. גְּרוּסָה בְּעוֹדָהּ לַחָה/);
  assert.match(lv2.r[13][4], /^<b>גֶּרֶשׂ<\/b>\. גֶּרֶשׂ – לְשׁוֹן שְׁבִירָה/);
  assert.doesNotMatch(lv2.r[13][4], /גְּרוּסָה בְּעוֹדָהּ לַחָה/);
  assert.match(lv7.r[29][2], /^<b>אֶת הַחֵלֶב עַל הֶחָזֶה יְבִיאֶנּוּ<\/b>\. כְּשֶׁמְּבִיאוֹ/);
  assert.doesNotMatch(lv7.r[29][2], /וּמַה הֵן הָאִשִּׁים/);
  assert.match(nu3.r[5][1], /^<b>וְשָׁמְרוּ אֶת מִשְׁמַרְתּוֹ<\/b>\. לְפִי שֶׁשְּׁמִירַת הַמִּקְדָּשׁ/);
  assert.doesNotMatch(nu3.r[5][1], /וּמַהוּ הַשֵּׁרוּת/);
});

const dt28 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Deuteronomy/28.json', import.meta.url)));
const gn43 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Genesis/43.json', import.meta.url)));

test('Deuteronomy 28:22 comment 3 head is דלקת, not a repeat of קדחת', () => {
  assert.match(dt28.r[21][1], /^<b>וּבַקַּדַּחַת<\/b>\./);
  assert.match(dt28.r[21][2], /^<b>וּבַדַּלֶּקֶת<\/b>\. חַמָּה יוֹתֵר מִקַּדַּחַת/);
  assert.doesNotMatch(dt28.r[21][2], /<b>וּבַקַּדַּחַת/);
  assert.match(dt28.rs[21][2], /^וּבַדַּלֶּקֶת\./);
});

test('adjacent comments keep the distinct 1.0.242 lemmas where those heads differed', () => {
  assert.match(gn43.r[13][0], /^<b>וְאֵל שַׁדַּי<\/b>\./);
  assert.match(gn43.r[13][1], /^<b>אֵל שַׁדַּי<\/b>\./);
});

const nu3c = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Numbers/3.json', import.meta.url)));
const gn32 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Genesis/32.json', import.meta.url)));
const nu24 = JSON.parse(fs.readFileSync(new URL('../site/data/torah/Numbers/24.json', import.meta.url)));

test('Exodus 24:1 and other extracts do not leave the next verse word in the body', () => {
  assert.match(ex24.r[0][0], /^<b>וְאֶל מֹשֶׁה אָמַר עֲלֵה<\/b>\. פָּרָשָׁה זוֹ/);
  assert.match(ex24.r[0][0], /נֶאֶמְרָה לוֹ "עֲלֵה"/);
  assert.match(nu3c.r[31][1], /^<b>פְּקֻדַּת שֹׁמְרֵי מִשְׁמֶרֶת הַקֹּדֶשׁ<\/b>\. עַל יָדוֹ/);
  assert.doesNotMatch(nu3c.r[31][1], /הַקֹּדֶשׁ"/);
  assert.match(gn32.r[18][1], /^<b>וְהִנֵּה גַם הוּא אַחֲרֵינוּ<\/b>\. יַעֲקֹב/);
  assert.match(nu24.r[9][0], /^<b>וַיִּסְפֹּק<\/b>\. הִכָּה זוֹ עַל זוֹ/);
  assert.doesNotMatch(nu24.r[9][0], /אֶת כַּפָּיו הִכָּה/);
});
