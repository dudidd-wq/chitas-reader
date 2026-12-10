import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze } from '../site/js/analyzer.js';
import { prepareSpeechForTTS } from '../site/js/divine-tts.js';
import { safeNegationNiqqud, isJussiveNext, NEGATION_NIQQUD, gereshGuard } from '../site/js/pro-guard.js';
import { textToIPA } from '../site/js/g2p.js';
const lex = JSON.parse(fs.readFileSync(new URL('../site/voice/pro/voclex.json', import.meta.url)));
const negatives = ['או אל תעשה', 'ויאמר יוסף אל תיראו', 'ויאמר אלהים אל תירא', 'ויאמר ה אל תירא', 'ויאמר המלך אל תשחיתהו', 'בני ישראל אל תעשו', 'כי אם אל תעשה', 'אל יהי', 'אל תלך', 'אל תחת', 'אל תט'];
const nonnegative = {
  'אֵל': ['אל נקמות', 'אל אמת', 'החי הטוב והמטיב אל אמת דיין', 'אומר אל נקמות השם', 'כי אל נאמן אתה', 'אדני אל אלוק אלקים', 'בת אל נכר', 'אל אלקים', 'אל שדי', 'אל עליון', 'אל חי', 'אדני אל'],
  'אֶל': ['אל אדמו"ר', 'אל אור', 'שפנה אל תפילתו', 'אל אשר דברתי', 'אל תורתך', 'בנפש אל אור אין סוף', 'אל אחדות השם', 'אל יודע ספר', 'אל אותיות הדיבור', 'נמשכת אל אתה', 'צעק לבם אל אדנות', 'אל יותר קשה', 'אל יריאיו', 'אל אחיזת האור', 'אמר אל תלמידיו', 'שב אל תשובה', 'הגיע אל תכלית', 'פנה אל אנשיו', 'ויתפלל אל אלקיו', 'שאל אל נשיא', 'שב אל אביך']
};
test('R5 B1: both reviewers’ nouns/epithets and all R3 jussives, with conflicting model predictions', () => {
  for (const [want, inputs] of Object.entries({...nonnegative, 'אַל': negatives})) for (const input of inputs) {
    for (const pack of [lex, undefined]) {
      const k = input.split(/\s+/).indexOf('אל');
      for (const phonikud of [undefined, new Map([[k, want === 'אַל' ? 'אֶל' : 'אַל']])]) {
        assert.equal(analyze(input, {lex:pack, phonikud}).words[k].niq, want, input);
      }
    }
  }
  for (const noun of ['אור', 'אחדות', 'תורתך', 'תפילתו', 'יודע', 'נשיא', 'תנוחתך', 'ינשוף', 'נמלה']) {
    assert.equal(isJussiveNext(noun), false, noun);
    assert.equal(safeNegationNiqqud('אל', 'אַל', 'phonikud', {next:noun}).niq, 'אֶל', noun);
  }
  for (const forms of [['אֶל'], ['אֵל'], ['אֶל', 'אֵל']]) assert.notEqual(safeNegationNiqqud('אל', 'אַל', 'phonikud', {next:'תאמר', rightForms:forms}).niq, 'אַל');
  assert.equal(analyze('אל משה', {edits:new Map([[0,'אַל']]), lex}).words[0].niq, 'אַל');
  assert.equal(analyze('אֵל אמת', {lex}).words[0].niq, 'אֵל');
});
const strip = s => s.replace(/[\u0591-\u05C7]/g, '');
function checkPassage(raw, label, totals, errors) {
  const text = prepareSpeechForTTS(raw.replace(/־/g, ' '), {divineName:'hashem'});
  const gold = text.replace(/<[^>]*>/g,' ').replace(/[\u0591-\u05AF\u05BD]/g,'').match(/[א-ת][א-ת\u05B0-\u05C7]*/g) || [];
  if (!gold.some(w => ['אַל','אֶל','אֵל','לֹא','וְאַל','וְאֶל','וְאֵל'].includes(w))) return;
  const a = analyze(strip(gold.join(' ')), {lex});
  gold.forEach((w,i) => {
    if (!['אַל','אֶל','אֵל','לֹא','וְאַל','וְאֶל','וְאֵל'].includes(w)) return;
    totals[w] = (totals[w] || 0) + 1;
    const got = a.words[i]?.niq;
    if ((w === 'אַל' || w === 'לֹא' || w === 'וְאַל') ? got !== w : /^(?:וְ)?אַל$/.test(got)) errors.push({label, w, got, context:gold.slice(Math.max(0,i-2),i+4).join(' ')});
  });
}
test('R5 B1: two-sided prepared 3,000-passage builder holdout', t => {
  const hold = JSON.parse(fs.readFileSync(new URL('../tools/pro-tts/voclex-holdout.json', import.meta.url)));
  const totals = {}, errors = [];
  hold.forEach((s,i) => checkPassage(s, i, totals, errors));
  t.diagnostic(JSON.stringify({totals, errors}));
  assert.deepEqual(errors, []);
});
test('R5 B1: two-sided prepared Torah/Nach/Tehillim (regression, not sealed evidence)', t => {
  const totals = {}, errors = [];
  function scan(v,label) { if(typeof v === 'string') checkPassage(v,label,totals,errors); else if(v && typeof v === 'object') Object.values(v).forEach(x=>scan(x,label)); }
  function walk(dir) { for(const e of fs.readdirSync(dir,{withFileTypes:true})) { const f = new URL(e.name+(e.isDirectory()?'/':''),dir); if(e.isDirectory()) walk(f); else if(e.name.endsWith('.json')) scan(JSON.parse(fs.readFileSync(f)),f.pathname); } }
  for(const d of ['torah','nach','tehillim']) walk(new URL('../site/data/'+d+'/',import.meta.url));
  t.diagnostic(JSON.stringify({totals, errors}));
  // The two Exodus 13 Rashi copies spell וְאַל עַל פִּי where the sentence means
  // וְאַף עַל פִּי ('although'). This is a source typo, not a negative command.
  // Preserve source-pointed input; never teach an inserted negation to fit that gold.
  assert.equal(errors.length, 2);
  for (const e of errors) {
    assert.match(e.label, /torah\/Exodus\/13.json$/);
    assert.equal(e.context, 'אֶרֶץ הַכְּנַעֲנִי וְאַל עַל פִּי שֶׁלֹּא');
    assert.equal(e.got, 'וְאֶל');
  }
});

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
  for (const [input,want] of [['יהרג ואל יעבור','וְאַל'],['ואל תאמר','וְאַל'],['ואל תעשה','וְאַל'],['ואל תורתך','וְאֶל'],['ואל אור','וְאֶל'],['ואל אמת','וְאֵל']]) {
    const w = analyze(input,{lex}).words.find(w=>w.orig==='ואל');
    assert.equal(w.niq,want,input);
    assert.match(textToIPA(w.niq), /[aeiou]/);
  }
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

test('R5 prose audit: quoted negation terminology retains its negative vowel', () => {
  for(const s of ['אזהרה בלשון אל יכולה לחייב מלקות', 'שיבא במלת אל אין לוקין עליו', 'השמר פן אל לא']) {
    assert.equal(analyze(s,{lex}).words.find(w=>w.orig==='אל').niq,'אַל',s);
  }
});

test('R5 M1: manually screened out-of-training-domain prose contexts retain both polarities', t => {
  const fixture=JSON.parse(fs.readFileSync(new URL('../tools/pro-tts/negation-prose-reviewed.json',import.meta.url)));
  let negative=0, nonnegative=0;
  for(const row of fixture.cases) {
    row.negative ? negative++ : nonnegative++;
    const w=analyze(row.text,{lex}).words[row.index];
    assert.equal(/^(?:וְ)?אַל$/.test(w.niq),row.negative,JSON.stringify({...row,got:w.niq}));
  }
  t.diagnostic(JSON.stringify({negative,nonnegative,inserted:0,dropped:0}));
});

test('R5 B1: noun-family exclusions do not swallow actual plene command forms', () => {
  for(const [next,want] of [['תשוב','אַל'],['תשובו','אַל'],['תשובי','אַל'],['תפיל','אַל'],['תפילו','אַל'],['תפילי','אַל'],['תשובה','אֶל'],['תשובתו','אֶל'],['תשובות','אֶל'],['תפילתו','אֶל'],['תפילה','אֶל'],['תפילות','אֶל']]) {
    for(const pack of [undefined,lex]) assert.equal(analyze('אל '+next,{lex:pack}).words[0].niq,want,next);
  }
});

test('R5 B2/M1: complete prose-domain scan leaves zero unambiguous negations unpointed or vowelless', async t => {
  const { scanLessons } = await import('../tools/pro-tts/scan-negation-r5.mjs');
  const { totals, ms } = scanLessons();
  assert.ok(totals.files >= 2500 && totals.words > 3_900_000 && totals.unpointedNegations > 30_000);
  assert.ok(totals.byWord['שלא'] >= 2280 && totals.byWord['ואל'] >= 134);
  assert.deepEqual(totals.unpointed, []);
  assert.deepEqual(totals.vowelless, []);
  assert.deepEqual(totals.forbidden, []);
  assert.deepEqual(totals.alReadings, {'אֶל':1077,'אֵל':96,'אַל':216,'וְאַל':63,'וְאֶל':90,'וְאֵל':1});
  t.diagnostic(JSON.stringify({files:totals.files,strings:totals.strings,words:totals.words,negations:totals.unpointedNegations,alReadings:totals.alReadings,unpointed:0,vowelless:0,forbidden:0,ms}));
});

test('R5 B1: fitted Biblical homograph rules cannot override an explicit noun continuation', () => {
  for(const s of ['ויאמר אל יודע ספר לאמר', 'פנה אל תמר בו ביום']) assert.equal(analyze(s,{lex}).words.find(w=>w.orig==='אל').niq,'אֶל',s);
  for(const s of ['ויאמר אל יודע כי באה', 'אל תמר בו כי לא ישא']) assert.equal(analyze(s,{lex}).words.find(w=>w.orig==='אל').niq,'אַל',s);
});
