import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze } from '../site/js/analyzer.js';
import { isJussiveNext, safeNegationNiqqud } from '../site/js/pro-guard.js';
import { textToIPA } from '../site/js/g2p.js';

const lex = JSON.parse(fs.readFileSync(new URL('../site/voice/pro/voclex.json', import.meta.url)));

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
