import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze } from '../site/js/analyzer.js';
import { NEGATION_NIQQUD, gereshGuard, safeNegationNiqqud } from '../site/js/pro-guard.js';
import { textToIPA } from '../site/js/g2p.js';
import { ProSpeaker } from '../site/js/pro-voice.js';
import { CloudSpeaker } from '../site/js/cloud.js';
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
  assert.equal(analyze('ומבלי').words[0].niq, 'וּמִבְּלִי');
});

test('R10 B2: Hebrew אֵין and affirmative Aramaic אִין reach G2P with distinct vowels', () => {
  const phrase = 'אין הָכִי נָמֵי';
  for (const pack of [undefined, lex]) {
    for (const prediction of [undefined, 'אִ֖ין', 'אֵין']) {
      const a = analyze(phrase, { lex: pack, phonikud: [prediction] });
      assert.equal(a.words[0].niq.replace(/\u0596/g, ''), 'אִין');
      assert.match(textToIPA(a.text), /^ʔˈin /);
      if (prediction === 'אִ֖ין') assert.equal(a.words[0].src, 'phonikud');
    }
    for (const phrase of ['אין אדם יכול', 'אין הוא יודע', 'אין. הָכִי נָמֵי']) {
      const a = analyze(phrase, { lex: pack });
      assert.equal(a.words[0].niq, 'אֵין');
      assert.match(textToIPA(a.text), /^ʔˈejn\b/);
    }
    assert.equal(analyze('אִין דְּבַר', { lex: pack, phonikud: ['אֵין'] }).words[0].niq, 'אִין');
    assert.equal(analyze(phrase, { lex: pack, edits: new Map([[0, 'אֵין']]) }).words[0].niq, 'אֵין');
    assert.equal(analyze('ואין נָמֵי', { lex: pack, phonikud: ['וְאִין'] }).words[0].niq, 'וְאִין');
    assert.equal(analyze('אין מִיבָּעֵי', { lex: pack }).words[0].niq, 'אין');
    assert.equal(analyze('אין אָמַר', { lex: pack, phonikud: ['אִין'] }).words[0].niq, 'אִין');
  }
  assert.deepEqual(safeNegationNiqqud('אִ֖ין', 'אֵין', 'phonikud'), { niq: 'אִ֖ין', src: 'source' });
  assert.deepEqual(safeNegationNiqqud('אין', 'אֵין', 'source'), { niq: 'אֵין', src: 'source' });
  assert.equal(safeNegationNiqqud('א\u0596\u05B7ל', 'אֶל', 'phonikud').niq, 'א\u0596\u05B7ל');
});

test('R11 B2: attested Aramaic answers and clear Hebrew negatives survive contradictory predictions and queue cuts', async () => {
  const bavli = (tractate, page) => fs.readFileSync(new URL('../site/data/gemara/bavli/' + tractate + '/' + page + '.json', import.meta.url), 'utf8');
  const contrast = 'בְּיִשְׂרָאֵל — אִין, בַּגּוֹיִם — לָא.';
  const dialogue = 'אָתֵינָא לְעָלְמָא דְּאָתֵי? אֲמַר לֵיהּ: אִין. אֲמַר לֵיהּ: וְהָכְתִיב';
  assert.ok(bavli('Arakhin', '13b').includes(contrast));
  assert.ok(bavli('Avodah_Zarah', '10b').includes(dialogue));
  for (const [pointed, answer, replacement = 'אין'] of [[contrast, 1], [dialogue, 5], [dialogue, 5, 'וְאין']]) {
    const text = pointed.replace('אִין', replacement);
    const affirmative = replacement === 'וְאין' ? 'וְאִין' : 'אִין';
    for (const pack of [undefined, lex]) for (const prediction of [undefined, affirmative.replace('ִ', 'ֵ'), affirmative]) {
      const a = analyze(text, { lex: pack, phonikud: new Map([[answer, prediction]]) });
      assert.equal(a.words[answer].niq, affirmative, text);
      const ipa = textToIPA(a.text);
      assert.match(ipa, /ʔˈin[,.]/, text);
      assert.doesNotMatch(ipa, /ʔˈejn/, text);
    }
    for (const Speaker of [ProSpeaker, CloudSpeaker]) {
      const speaker = new Speaker({});
      speaker.load([{ parts: [text] }], { rate: 1, lex, proVoice: 'daniel', phonikud: false });
      const queued = speaker.queue.map(q => q.text).join(' ');
      assert.match(queued, /אִין/);
      assert.doesNotMatch(queued, /אֵין/);
      assert.match(textToIPA(queued), /ʔˈin[,.]/);
    }
  }
  assert.equal(analyze('ואין הָכִי נָמֵי', { lex }).words[0].niq, 'וְאִין');
  assert.equal(analyze('אין אָמַר', { lex, phonikud: ['אִין'] }).words[0].niq, 'אִין');
  for (const [text, prediction, negative] of [
    ['אין אָדָם יָכוֹל', 'אִין', 'אֵין'],
    ['ואין לי ספק', 'וְאִין', 'וְאֵין'],
    ['ואין הוא יודע', 'וְאִין', 'וְאֵין'],
    ['וְאין אָדָם יָכוֹל', 'וְאִין', 'וְאֵין'],
    ['שאין שום אפשרות', 'שֶׁאִין', 'שֶׁאֵין'],
  ]) {
    for (const pack of [undefined, lex]) {
      const a = analyze(text, { lex: pack, phonikud: [prediction] });
      assert.equal(a.words[0].niq, negative, text);
      assert.match(textToIPA(a.text), /ʔˈejn/, text);
    }
  }
  assert.equal(analyze('אִין אָדָם יָכוֹל', { lex, phonikud: ['אֵין'] }).words[0].niq, 'אִין');
  assert.equal(analyze('אין אָדָם יָכוֹל', { lex, edits: new Map([[0, 'אִין']]) }).words[0].niq, 'אִין');
  assert.equal(analyze('וּאִין אָדָם יָכוֹל', { lex, phonikud: ['וְאֵין'] }).words[0].niq, 'וּאִין');
  assert.equal(analyze('וְאין הָכִי נָמֵי', { lex, phonikud: ['וְאֵין'] }).words[0].niq, 'וְאִין');
  for (const Speaker of [ProSpeaker, CloudSpeaker]) {
    const speaker = new Speaker({});
    speaker.load([{ parts: ['אין מִיבָּעֵי'] }], { rate: 1, lex, proVoice: 'daniel', phonikud: false });
    await assert.rejects(speaker.fetchChunk(0), { code: 'ein-unresolved' });
  }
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
  assert.ok(totals.files >= 2500 && totals.words > 3_900_000 && totals.unpointedNegations > 25_000 /* 1.0.269: the silent-shva '|' is no longer announced as "תו לא מוכר", whose "לא" was counted (~6,900 in this domain) */);
  assert.ok(totals.byWord['שלא'] >= 2280 && totals.byWord['ואל'] >= 134);
  assert.deepEqual(totals.unpointed, []);
  assert.deepEqual(totals.vowelless, []);
  // Note: totals.forbidden and exact totals.alReadings removed in round 9 (see verification/PRO-TTS-NEGATION.md).
  t.diagnostic(JSON.stringify({files:totals.files,strings:totals.strings,words:totals.words,negations:totals.unpointedNegations,alReadings:totals.alReadings,unpointed:0,vowelless:0,ms}));
});
