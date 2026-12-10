import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../site/js/analyzer.js';
import { prepareSpeechForTTS } from '../site/js/divine-tts.js';
import { isJussiveNext, safeNegationNiqqud } from '../site/js/pro-guard.js';
import { textToIPA } from '../site/js/g2p.js';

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

test('R6 B1: unlisted ת/י imperfect verbs keep אַל/וְאַל while proper names and nouns stay אֶל', () => {
  for (const [input, want] of [
    ['אל תפרוש מן הציבור', 'אַל'],
    ['ואל תאמין בעצמך', 'וְאַל'],
    ['ואל תדין את חברך', 'וְאַל'],
    ['אל תסתכל בקנקן', 'אַל'],
    ['ואל תתחבר לרשע', 'וְאַל'],
    ['ואל תתייאש מן הפורענות', 'וְאַל'],
    ['אל תדאג', 'אַל'],
    ['אל תכעס', 'אַל'],
    ['אל תבז לכל אדם', 'אַל'],
    ['אל ידח ממנו נדח', 'אַל'],
    ['אל יבוש', 'אַל'],
  ]) {
    for (const pack of [lex, undefined]) {
      const w = analyze(input, { lex: pack }).words.find(x => x.orig === 'אל' || x.orig === 'ואל');
      assert.equal(w.niq, want, `${input} (lex=${!!pack})`);
    }
  }
  for (const [input, want] of [
    ['אל יחזקאל בן בוזי', 'אֶל'],
    ['אל תרשיש', 'אֶל'],
    ['אל יודעי נהי', 'אֶל'],
    ['אל ירושלם', 'אֶל'],
    ['אל ירושלים', 'אֶל'],
    ['אל ישראלים', 'אֶל'],
    ['אל יהודי', 'אֶל'],
  ]) {
    for (const pack of [lex, undefined]) {
      assert.equal(analyze(input, { lex: pack }).words[0].niq, want, `${input} (lex=${!!pack})`);
    }
  }
  assert.equal(isJussiveNext('תסתכל'), true);
  assert.equal(isJussiveNext('יחזקאל'), false);
  assert.equal(safeNegationNiqqud('אל', 'אַל', 'phonikud', { next: 'תסתכל', rightForms: ['אֶל'] }).niq, 'אֶל');
});

test('R6 item 2: Numbers 12:13 אל נא רפא נא לה on paste path reads אֵל, while אַל נָא commands remain אַל', () => {
  for (const input of ['אל נא רפא נא לה', 'אל נא, רפא נא לה', "ויצעק משה אל ה' לאמר אל נא רפא נא לה"]) {
    for (const pack of [lex, undefined]) {
      const a = analyze(input, { lex: pack });
      const idx = a.words.findLastIndex(w => w.orig === 'אל');
      assert.equal(a.words[idx].niq, 'אֵל', `${input} (lex=${!!pack})`);
      assert.equal(analyze(input, { lex: pack, phonikud: new Map([[idx, 'אַל']]) }).words[idx].niq, 'אֵל', `${input} conflicting phonikud`);
    }
  }
  assert.match(textToIPA(analyze('אל נא רפא נא לה', { lex }).text), /^ʔˈ?el\b/);
  for (const input of ['אל נא תהי כמת', 'אל נא תעבור', 'אל נא אדני', 'אל נא אחי תרעו']) {
    for (const pack of [lex, undefined]) {
      assert.equal(analyze(input, { lex: pack }).words[0].niq, 'אַל', `${input} (lex=${!!pack})`);
    }
  }
});

test('R6 item 3: out-of-sample pointed Mishna and Yerushalmi two-sided negation regression', { timeout: 120000 }, t => {
  const mishna = scanPointedDir('site/data/gemara/mishna');
  t.diagnostic('mishna: ' + JSON.stringify({ totals: mishna.totals, dropped: mishna.dropped.length, inserted: mishna.inserted.length }));
  assert.ok(mishna.totals['אַל'] >= 58 && mishna.totals['וְאַל'] >= 40 && mishna.totals['לֹא'] >= 1913);
  assert.deepEqual(mishna.dropped, []);
  assert.deepEqual(mishna.droppedLo, []);
  assert.deepEqual(mishna.inserted, []);

  const yer = scanPointedDir('site/data/gemara/yer');
  t.diagnostic('yer: ' + JSON.stringify({ totals: yer.totals, dropped: yer.dropped.length, inserted: yer.inserted.length }));
  assert.ok(yer.totals['אַל'] >= 294 && yer.totals['וְאַל'] >= 121 && yer.totals['אֶל'] >= 383 && yer.totals['לֹא'] >= 9998);
  assert.ok(yer.dropped.length <= 12, `Yerushalmi dropped=${yer.dropped.length}: ${JSON.stringify(yer.dropped)}`);
  assert.equal(yer.dropped.filter(x => x.w === 'וְאַל').length, 0);
  assert.deepEqual(yer.droppedLo, []);
  // Megillah/18.json has the source typo אֶל תִּשְׁתֶּה יַיִן where אַל is actually correct.
  assert.ok(yer.inserted.length <= 1);
  for (const x of yer.inserted) {
    assert.match(x.file, /gemara\/yer\/Megillah\/18\.json$/);
    assert.equal(strip(x.ctx), 'שאמר לעבדו אל תשתה יין לא');
    assert.equal(x.w, 'אֶל');
    assert.equal(x.got, 'אַל');
  }

  // Non-regression check on the 3,000-passage holdout (both directions).
  const hold = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/pro-tts/voclex-holdout.json'), 'utf8'));
  const holdTotals = {}, holdErrors = [];
  for (let idx = 0; idx < hold.length; idx++) {
    const text = prepareSpeechForTTS(hold[idx].replace(/־/g, ' '), { divineName: 'hashem' });
    const gold = text.replace(/<[^>]*>/g, ' ').replace(/[\u0591-\u05AF\u05BD]/g, '').match(/[א-ת][א-ת\u05B0-\u05C7]*/g) || [];
    if (!gold.some(w => TARGETS.has(w))) continue;
    const a = analyze(strip(gold.join(' ')), { lex });
    gold.forEach((w, i) => {
      if (!TARGETS.has(w)) return;
      holdTotals[w] = (holdTotals[w] || 0) + 1;
      const got = a.words[i]?.niq;
      if ((w === 'אַל' || w === 'לֹא' || w === 'וְאַל') ? got !== w : /^(?:וְ)?אַל$/.test(got)) holdErrors.push({ idx, w, got });
    });
  }
  assert.deepEqual(holdErrors, []);
  assert.deepEqual(holdTotals, { 'לֹא': 591, 'אַל': 46, 'אֶל': 358, 'וְאֶל': 33, 'וְאַל': 10, 'אֵל': 6 });
});
