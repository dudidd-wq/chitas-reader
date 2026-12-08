import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze } from '../site/js/analyzer.js';
import { prepareSpeechForTTS } from '../site/js/divine-tts.js';
import { safeNegationNiqqud, isJussiveNext } from '../site/js/pro-guard.js';
const lex = JSON.parse(fs.readFileSync(new URL('../site/voice/pro/voclex.json', import.meta.url)));
const negatives = ['או אל תעשה', 'ויאמר יוסף אל תיראו', 'ויאמר אלהים אל תירא', 'ויאמר ה אל תירא', 'ויאמר המלך אל תשחיתהו', 'בני ישראל אל תעשו', 'כי אם אל תעשה', 'אל יהי', 'אל תלך', 'אל תחת', 'אל תט'];
const nonnegative = {
  'אֵל': ['אל נקמות', 'אל אמת', 'החי הטוב והמטיב אל אמת דיין', 'אומר אל נקמות השם', 'כי אל נאמן אתה', 'אדני אל אלוק אלקים', 'בת אל נכר', 'אל אלקים', 'אל שדי', 'אל עליון', 'אל חי'],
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
  if (!gold.some(w => ['אַל','אֶל','אֵל','לֹא'].includes(w))) return;
  const a = analyze(strip(gold.join(' ')), {lex});
  gold.forEach((w,i) => {
    if (!['אַל','אֶל','אֵל','לֹא'].includes(w)) return;
    totals[w] = (totals[w] || 0) + 1;
    const got = a.words[i]?.niq;
    if ((w === 'אַל' || w === 'לֹא') ? got !== w : got === 'אַל') errors.push({label, w, got, context:gold.slice(Math.max(0,i-2),i+4).join(' ')});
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
  assert.deepEqual(errors, []);
});
