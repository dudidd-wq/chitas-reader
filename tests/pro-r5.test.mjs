import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze } from '../site/js/analyzer.js';
import { NEGATION_NIQQUD, gereshGuard } from '../site/js/pro-guard.js';
import { textToIPA } from '../site/js/g2p.js';
const lex = JSON.parse(fs.readFileSync(new URL('../site/voice/pro/voclex.json', import.meta.url)));

// Unpointed אל/ואל disambiguation tests (former R5 B1/M1 אל polarity, holdout/Tanakh אל scans,
// negation-prose-reviewed fixture, and fitted homograph rules) were removed in round 9 when
// unpointed אל disambiguation was declared out of scope; see verification/PRO-TTS-NEGATION.md.

test('R5 B2: default analyzer and G2P voice every fixed negation, including prefixes', () => {
  for (const [raw, want] of Object.entries(NEGATION_NIQQUD)) for (const pack of [lex, undefined]) {
    const w = analyze(raw, {lex:pack, phonikud:new Map([[0,raw]])}).words[0];
    assert.equal(w.niq, want, raw);
    for (const havara of ['israeli','chabad']) {
      const ipa = textToIPA(w.niq, {havara});
      assert.match(ipa, /[aeiou]/, raw + ': ' + ipa);
      assert.notEqual(ipa, textToIPA(raw,{havara}), raw);
    }
  }
  for (const [raw,want] of [['ושלא','וְשֶׁלֹּא'],['שאינו','שֶׁאֵינוֹ'],['ושאינם','וְשֶׁאֵינָם'],['וכשאין','וְכְּשֶׁאֵין'],['הא-ל','הָאֵל'],['הא־ל','הָאֵל']]) assert.equal(analyze(raw).words[0].niq,want);
  // Note: unpointed ואל disambiguation cases removed in round 9 (see verification/PRO-TTS-NEGATION.md).
  for (const raw of ['הא-ל','הא־ל']) assert.equal(textToIPA(analyze(raw).text), textToIPA('הָאֵל'));
  for (const raw of ['כלא','שאל','מלא']) assert.equal(analyze(raw).words[0].niq, raw);
  assert.equal(analyze('שְׁלֹא').words[0].niq,'שְׁלֹא');
  assert.equal(analyze('שלא',{edits:new Map([[0,'שְׁלֹא']])}).words[0].niq,'שְׁלֹא');
});

test('R5 minor guard/storage cleanups do not admit pointed-prefix abbreviations', async () => {
  for (const word of ["שָׁם'", "כָּל'", "בֵּן'", "מִן'", "בָּא'", "לָהּ'"]) {
    const trace=[]; textToIPA(word,{trace}); assert.equal(gereshGuard(trace).ok,true,word);
  }
  for (const word of ["וְד'", "הַד'", "וּב'", "לַד'", "בַּט'", "וְהַב'"]) {
    const trace=[]; textToIPA(word,{trace}); assert.equal(gereshGuard(trace).ok,false,word);
  }
  for(const raw of ['א"ל','וא"ל']) assert.equal(analyze(raw,{lex}).words[0].niq,raw);
  const { setCloudOptIn, cloudOptedIn } = await import('../site/js/cloud.js');
  const saved = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  try {
    Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('storage denied');}});
    assert.equal(setCloudOptIn(true),false); assert.equal(setCloudOptIn(false),false); assert.equal(cloudOptedIn(),false);
  } finally { if(saved) Object.defineProperty(globalThis,'localStorage',saved); else delete globalThis.localStorage; }
});

test('R5 B2/M1: complete prose-domain scan leaves zero unambiguous negations unpointed or vowelless', async t => {
  const { scanLessons } = await import('../tools/pro-tts/scan-negation-r5.mjs');
  const { totals, ms } = scanLessons();
  assert.ok(totals.files >= 2500 && totals.words > 3_900_000 && totals.unpointedNegations > 30_000);
  assert.ok(totals.byWord['שלא'] >= 2280 && totals.byWord['ואל'] >= 134);
  assert.deepEqual(totals.unpointed, []);
  assert.deepEqual(totals.vowelless, []);
  // Note: totals.forbidden and exact totals.alReadings removed in round 9 (see verification/PRO-TTS-NEGATION.md).
  t.diagnostic(JSON.stringify({files:totals.files,strings:totals.strings,words:totals.words,negations:totals.unpointedNegations,alReadings:totals.alReadings,unpointed:0,vowelless:0,ms}));
});
