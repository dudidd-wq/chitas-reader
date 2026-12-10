import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../site/js/analyzer.js';
import { prepareSpeechForTTS } from '../site/js/divine-tts.js';
import { isJussiveNext, safeNegationNiqqud } from '../site/js/pro-guard.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const lex = JSON.parse(fs.readFileSync(new URL('../site/voice/pro/voclex.json', import.meta.url)));
const strip = s => s.replace(/[\u0591-\u05C7]/g, '');
const TARGETS = new Set(['אַל', 'אֶל', 'אֵל', 'לֹא', 'וְאַל', 'וְאֶל', 'וְאֵל']);

function scanPointedDir(relDir) {
  const dir = path.join(ROOT, relDir);
  const totals = {}, dropped = [], droppedLo = [], inserted = [];
  function scan(v, file) {
    if (typeof v === 'string') {
      const text = prepareSpeechForTTS(v.replace(/־/g, ' '), { divineName: 'hashem' });
      const gold = text.replace(/<[^>]*>/g, ' ').replace(/[\u0591-\u05AF\u05BD]/g, '').match(/[א-ת][א-ת\u05B0-\u05C7]*/g) || [];
      if (!gold.some(w => TARGETS.has(w))) return;
      const a = analyze(strip(gold.join(' ')), { lex });
      gold.forEach((w, i) => {
        if (!TARGETS.has(w)) return;
        totals[w] = (totals[w] || 0) + 1;
        const got = a.words[i]?.niq;
        const ctx = gold.slice(Math.max(0, i - 2), i + 4).join(' ');
        if (w === 'אַל' || w === 'וְאַל') {
          if (got !== w) dropped.push({ file, w, got, ctx });
        } else if (w === 'לֹא') {
          if (!/^ל[ָֹ]א$/.test(got)) droppedLo.push({ file, w, got, ctx });
        } else if (/^(?:וְ)?אַל$/.test(got)) {
          inserted.push({ file, w, got, ctx });
        }
      });
    } else if (v && typeof v === 'object') {
      for (const x of Object.values(v)) scan(x, file);
    }
  }
  function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.json')) scan(JSON.parse(fs.readFileSync(p, 'utf8')), path.relative(ROOT, p).replace(/\\/g, '/'));
    }
  }
  walk(dir);
  return { totals, dropped, droppedLo, inserted };
}

test('R7 B1: evidence-based אל gating prevents אֶל->אַל insertions before ת/י nouns & names while keeping Hiphil -ית verbs', () => {
  const prepositions = [
    ['הלך אל ישיבתו', 'אֶל'],
    ['דיבר אל יתרו', 'אֶל'],
    ['אל יתרו חותנו', 'אֶל'],
    ['ניגש אל תיבה', 'אֶל'],
    ['אל תיבת נח', 'אֶל'],
    ['נשא עיניו אל תקרת הבית', 'אֶל'],
    ['הביט אל תמונת', 'אֶל'],
    ['אל תנור', 'אֶל'],
    ['אל תרח', 'אֶל'],
    ['מתחום אל תחום', 'אֶל'],
    ['שוקע אל תחתית הכלי', 'אֶל'],
    ['קושרים את המשכן אל יתדותיו', 'אֶל'],
    ['משום אל כליך לא תתן', 'אֶל'],
    ['הלך אל יער', 'אֶל'],
    ['אל תהום', 'אֶל'],
    ['פנה אל ישעיהו', 'אֶל'],
    ['אל יונתן', 'אֶל'],
    ['אל יהושפט', 'אֶל'],
    ['אל ירבעם', 'אֶל'],
    ['הגיע אל תחנת הרכבת', 'אֶל'],
  ];
  for (const [input, want] of prepositions) {
    for (const pack of [lex, undefined]) {
      const a = analyze(input, { lex: pack });
      const idx = a.words.findLastIndex(w => w.orig === 'אל');
      assert.equal(a.words[idx].niq, want, `${input} (lex=${!!pack})`);
      assert.equal(analyze(input, { lex: pack, phonikud: new Map([[idx, 'אַל']]) }).words[idx].niq, want, `${input} conflicting phonikud`);
    }
  }
  for (const [input, want] of [
    ['אל תפחית לו', 'אַל'],
    ['אל תשבית', 'אַל'],
    ['אל תכרית', 'אַל'],
    ['אל תעשה', 'אַל'],
  ]) {
    for (const pack of [lex, undefined]) {
      assert.equal(analyze(input, { lex: pack }).words[0].niq, want, `${input} (lex=${!!pack})`);
    }
  }
  assert.equal(isJussiveNext('תפחית'), true);
  assert.equal(isJussiveNext('יתדותיו'), false);
  assert.equal(isJussiveNext('ישעיהו'), false);
  assert.equal(safeNegationNiqqud('אל', 'אַל', 'voclex', { next: 'כליך' }).niq, 'אֶל');
  assert.equal(safeNegationNiqqud('אל', 'אַל', 'voclex').niq, 'אַל');
});

test('R7 M1: לעולם אל יפתח, אל לו ל..., ואל לו ל..., ואל תחת ..., and Biblical quote continuations retain אַל/וְאַל', () => {
  const prohibitions = [
    ['לעולם אל יפתח אדם פיו לשטן', 'אל', 'אַל'],
    ['אל לו להכניס עצמו לספק זה', 'אל', 'אַל'],
    ['ואל לו להביא מין אחר', 'ואל', 'וְאַל'],
    ['אל תירא ואל תחת כלומר אל תפחד', 'ואל', 'וְאַל'],
    ['שנאמר אל תירא ואל תחת כלומר אל', 'ואל', 'וְאַל'],
    ['כתיב אל תמר בו כוונתו', 'אל', 'אַל'],
    ['שנאמר אל בני כי לא טובה השמועה', 'אל', 'אַל'],
  ];
  for (const [input, tok, want] of prohibitions) {
    for (const pack of [lex, undefined]) {
      const a = analyze(input, { lex: pack });
      const idx = a.words.findIndex(w => w.orig === tok);
      assert.equal(a.words[idx].niq, want, `${input} (lex=${!!pack})`);
      assert.equal(analyze(input, { lex: pack, phonikud: new Map([[idx, tok === 'ואל' ? 'וְאֶל' : 'אֶל']]) }).words[idx].niq, want, `${input} conflicting phonikud`);
    }
  }
  assert.equal(analyze('פנה אל תמר בו ביום', { lex }).words.find(w => w.orig === 'אל').niq, 'אֶל');
});

test('R7 M2: permanent out-of-sample two-sided scans on bsay, bavli, msay, and ysay with classified residuals', { timeout: 360000 }, t => {
  const bsay = scanPointedDir('site/data/gemara/bsay');
  const bsayNonneg = (bsay.totals['אֶל'] || 0) + (bsay.totals['וְאֶל'] || 0) + (bsay.totals['אֵל'] || 0);
  t.diagnostic('bsay: ' + JSON.stringify({ totals: bsay.totals, nonneg: bsayNonneg, dropped: bsay.dropped.length, inserted: bsay.inserted.length }));
  assert.ok(bsay.totals['אַל'] >= 1052 && bsay.totals['וְאַל'] >= 468 && bsayNonneg >= 2058 && bsay.totals['לֹא'] >= 27122);
  assert.deepEqual(bsay.droppedLo, []);
  const bsayInsTypoFiles = new Set([
    'site/data/gemara/bsay/Bava_Kamma/38a.json', // source typo אֶל תָּצַר
    'site/data/gemara/bsay/Bava_Metzia/61b.json', // source typo אֶל תִּקַּח
    'site/data/gemara/bsay/Pesachim/112b.json', // source typo וְאֶל תַּבְרִיחַ
    'site/data/gemara/bsay/Yevamot/114a.json', // source typo אֶל תִּיטָּמְאוּ
  ]);
  const bsayRealIns = bsay.inserted.filter(x => !bsayInsTypoFiles.has(x.file));
  assert.equal(bsayRealIns.length, 0, 'real bsay insertions: ' + JSON.stringify(bsayRealIns));
  assert.ok(bsayRealIns.length <= Math.floor(bsayNonneg / 2000));
  assert.ok(bsay.dropped.length <= 15, `bsay dropped=${bsay.dropped.length}: ${JSON.stringify(bsay.dropped)}`);
  const bsayDropFiles = new Set([
    'site/data/gemara/bsay/Bava_Metzia/87b.json', // source typo וְאַל כֶּלְיְךָ (Deut 23:25 וְאֶל)
    'site/data/gemara/bsay/Chullin/134a.json', // source typo אִם אַל לֹא תִּשְׁנֶה
    'site/data/gemara/bsay/Keritot/2b.json', // source typo וְאַל נִדָּה (Lev 18:19 וְאֶל)
    'site/data/gemara/bsay/Makkot/13b.json', // metalinguistic פֶּן וכן אַל אֵינוֹ
    'site/data/gemara/bsay/Menachot/27b.json', // source typo וְאַל פְּנֵי הַכַּפֹּרֶת (Lev 16:14 וְאֶל)
    'site/data/gemara/bsay/Menachot/97b.json', // source typo אַל אַרְבַּעַת (Ezek 43:16 אֶל)
    'site/data/gemara/bsay/Pesachim/111a.json', // source typo קֵל אַל מוֹצִיאָם (Num 23:22 אֵל)
    'site/data/gemara/bsay/Pesachim/77a.json', // source typo וְאַל לָאו (וְעַל לָאו)
    'site/data/gemara/bsay/Sanhedrin/42b.json', // source typo אַל מִחוּץ (Lev 4:12 אֶל)
    'site/data/gemara/bsay/Taanit/25b.json', // real 1st-person cohortative וְאַל אֶשְׁמַע
    'site/data/gemara/bsay/Zevachim/59b.json', // source typo אַל אַרְבַּעַת (Ezek 43:16 אֶל)
  ]);
  for (const x of bsay.dropped) assert.ok(bsayDropFiles.has(x.file), 'unexpected bsay drop: ' + JSON.stringify(x));

  const bavli = scanPointedDir('site/data/gemara/bavli');
  const bavliNonneg = (bavli.totals['אֶל'] || 0) + (bavli.totals['וְאֶל'] || 0) + (bavli.totals['אֵל'] || 0);
  t.diagnostic('bavli: ' + JSON.stringify({ totals: bavli.totals, nonneg: bavliNonneg, dropped: bavli.dropped.length, inserted: bavli.inserted.length }));
  assert.ok(bavli.totals['אַל'] >= 707 && bavli.totals['וְאַל'] >= 313 && bavliNonneg >= 1085 && bavli.totals['לֹא'] >= 13047);
  assert.deepEqual(bavli.droppedLo, []);
  const bavliInsTypoFiles = new Set([
    'site/data/gemara/bavli/Bava_Metzia/61b.json', // source typo אֶל תִּקַּח
    'site/data/gemara/bavli/Pesachim/112b.json', // source typo וְאֶל תַּבְרִיחַ
  ]);
  const bavliRealIns = bavli.inserted.filter(x => !bavliInsTypoFiles.has(x.file));
  assert.equal(bavliRealIns.length, 0, 'real bavli insertions: ' + JSON.stringify(bavliRealIns));
  assert.ok(bavli.dropped.length <= 8, `bavli dropped=${bavli.dropped.length}: ${JSON.stringify(bavli.dropped)}`);
  const bavliDropFiles = new Set([
    'site/data/gemara/bavli/Bava_Metzia/87b.json', // source typo וְאַל כֶּלְיְךָ
    'site/data/gemara/bavli/Eruvin/17b.json', // metalinguistic לָאו שֶׁבְּ אַל
    'site/data/gemara/bavli/Kiddushin/81a.json', // quote fragment אַל בָּנָי
    'site/data/gemara/bavli/Menachot/97b.json', // source typo אַל אַרְבַּעַת
    'site/data/gemara/bavli/Sanhedrin/42b.json', // source typo אַל מִחוּץ
    'site/data/gemara/bavli/Taanit/25b.json', // real 1st-person cohortative וְאַל אֶשְׁמַע
    'site/data/gemara/bavli/Zevachim/59b.json', // source typo אַל אַרְבַּעַת
    'site/data/gemara/bavli/Zevachim/82b.json', // metalinguistic קֹדֶשׁ וְאַל וְיֹאמַר
  ]);
  for (const x of bavli.dropped) assert.ok(bavliDropFiles.has(x.file), 'unexpected bavli drop: ' + JSON.stringify(x));

  // Sealed Rabbinic-explanation corpora (never used in rule fitting): msay and ysay.
  const msay = scanPointedDir('site/data/gemara/msay');
  assert.deepEqual(msay.droppedLo, []);
  assert.deepEqual(msay.inserted, []);
  assert.ok(msay.dropped.every(x => /msay\/Avot\/2\.json$/.test(x.file)), 'unexpected msay drop: ' + JSON.stringify(msay.dropped));

  const ysay = scanPointedDir('site/data/gemara/ysay');
  assert.deepEqual(ysay.droppedLo, []);
  assert.deepEqual(ysay.inserted, []);
  assert.ok(ysay.dropped.every(x => /ysay\/Kilayim\/30\.json$/.test(x.file)), 'unexpected ysay drop: ' + JSON.stringify(ysay.dropped));
});
