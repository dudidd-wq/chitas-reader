import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze } from '../site/js/analyzer.js';
import { safeNegationNiqqud, divineGuard, ipaGuard, gereshGuard } from '../site/js/pro-guard.js';
import { textToIPA } from '../site/js/g2p.js';
const lex = JSON.parse(fs.readFileSync(new URL('../site/voice/pro/voclex.json', import.meta.url)));
// Unpointed אל/ואל disambiguation tests (former R4 N1 right-context אל rules and stripped אַל holdout/Tanakh checks)
// were removed in round 9 when unpointed אל disambiguation was declared out of scope; see verification/PRO-TTS-NEGATION.md.
test('R9: pointed אַל/אֶל/אֵל and edits are preserved; unpointed אל gets lexicon/Phonikud output with no hand heuristic', () => {
  for (const [input, want] of [
    ['אַל תִּירָא', 'אַל'],
    ['אֶל מֹשֶׁה', 'אֶל'],
    ['אֵל נָא', 'אֵל'],
    ['וְאַל תִּשְׁכַּח', 'וְאַל'],
    ['וְאֶל הָאָרֶץ', 'וְאֶל'],
    ['וְאֵל חַנּוּן', 'וְאֵל'],
  ]) {
    const k = 0;
    const flip = want.includes('אַ') ? 'אֶל' : 'אַל';
    assert.equal(analyze(input, { lex, phonikud: new Map([[k, flip]]) }).words[k].niq, want, input);
    assert.equal(safeNegationNiqqud(want, flip, 'phonikud', { next: 'תירא' }).niq, want, input);
  }
  assert.equal(analyze('אל תירא', { edits: new Map([[0, 'אַל']]), lex }).words[0].niq, 'אַל');
  assert.equal(analyze('אל משה', { edits: new Map([[0, 'אֵל']]), lex }).words[0].niq, 'אֵל');

  // Unpointed אל goes through no hand-written אל heuristic (no context/right-word/ת-י rule).
  for (const s of ['אל תירא', 'אל יפתח', 'אל משה', 'אל נא', 'אל אמת']) {
    const w = analyze(s).words[0];
    assert.equal(w.niq, 'אֶל', s);
    assert.equal(w.src, 'rules', s);
  }
  assert.equal(safeNegationNiqqud('אל', 'אל', 'rules', { next: 'תירא', rightForms: ['אַל'] }).niq, 'אֶל');
  // R9 m1: Phonikud may set unpointed אל only; unpointed לו/לא ignore a Phonikud reading (rule or lexicon only, plan 4.1.7).
  for (const [sk, ph, want] of [['לו', 'לוּ', 'לוֹ'], ['לא', 'לָא', 'לֹא']]) {
    assert.equal(safeNegationNiqqud(sk, ph, 'phonikud', {}).niq, want, sk);
    assert.equal(analyze(sk, { lex, phonikud: new Map([[0, ph]]) }).words[0].niq, want, sk);
  }
  // R9 n1: a pointed non-אל word is not touched by the pointed אל short-circuit.
  assert.equal(safeNegationNiqqud('אָדָם', 'אדם', 'rules', {}).niq, 'אדם');
  assert.equal(analyze('אל תירא', { phonikud: new Map([[0, 'אַל']]) }).words[0].niq, 'אַל');
  assert.equal(analyze('אל תעשה', { phonikud: new Map([[0, 'אֶל']]) }).words[0].niq, 'אֶל');
  const lexEl = { uni: { מי: 'מִי' }, bi: { 'מי אל': 'אֵל' }, tri: {} };
  assert.equal(analyze('מי אל', { lex: lexEl }).words[1].niq, 'אֵל');
});
test('R4 N2/N3: pointed-prefix abbreviations fail; closing quotes pass; prefixed Names fail IPA defence', () => {
  for (const word of ["וְד'", "הַד'", "וּב'", "לַד'", "בַּט'", "וְהַב'"]) {
    const trace = []; textToIPA(word, { trace });
    assert.equal(gereshGuard(trace).ok, false, word);
  }
  for (const word of ['"\'כִּי\'', "הֵא'", "מִי'", "לִי'", "בְּלִבִּי'\""]) {
    const trace = []; textToIPA(word, { trace }); assert.equal(gereshGuard(trace).ok, true, word);
  }
  for (const havara of ['israeli', 'chabad']) for (const word of ['יַהְוֶה', 'לַיהוָה', 'וַיהוָה', 'בַּיהוָה']) {
    const trace = []; const ipa = textToIPA(word, { trace, havara });
    assert.equal(ipaGuard(ipa, trace), true, word);
    assert.equal(divineGuard(word).guarded, 1);
  }
});
test('R4 N6: guard reports each actual matched Name, including mixed safe and unsafe tokens', () => {
  const g = divineGuard("יום ה' פרשת וישב. שמע יהוה. ה' טבת. ברוך ה'");
  assert.deepEqual(g.matches.map(m => m.body), ['יהוה', "ה'"]);
  assert.equal(g.guarded, 2);
});
test('R4 N1 holdout: stripped pointed passages never lose לֹא', t => {
  // Unpointed אל/אַל disambiguation is out of scope per verification/PRO-TTS-NEGATION.md; keep לֹא holdout check.
  const hold = JSON.parse(fs.readFileSync(new URL('../tools/pro-tts/voclex-holdout.json', import.meta.url)));
  let no = 0; const failures = [];
  for (const s of hold) {
    const gold = s.split(/\s+/); const a = analyze(s.replace(/[\u0591-\u05C7]/g, ''), { lex });
    gold.forEach((w, i) => {
      if (w === 'לֹא') {
        no++;
        if (a.words[i]?.niq !== w) failures.push({ w, next: gold[i + 1], got: a.words[i]?.niq, s });
      }
    });
  }
  t.diagnostic(`held-out negative tokens: LO=${no}`);
  assert.ok(no > 100, `${no}`);
  assert.deepEqual(failures, []);
});
test('R4 N1: all pointed Torah/Nach/Tehillim sentences retain bare LO negations after stripping', t => {
  let lo = 0; const errors = [];
  function scan(v, file) {
    if (typeof v !== 'string') { if (v && typeof v === 'object') Object.values(v).forEach(x => scan(x, file)); return; }
    const words = v.replace(/־/g, ' ').replace(/<[^>]*>/g, ' ').replace(/[\u0591-\u05AF\u05BD]/g, '').match(/[א-ת][א-ת\u05B0-\u05C7]*/g) || [];
    if (!words.some(w => w === 'לֹא')) return;
    const a = analyze(words.join(' ').replace(/[\u0591-\u05C7]/g, ''), { lex });
    words.forEach((w, i) => {
      if (w !== 'לֹא') return;
      lo++;
      if (a.words[i]?.niq !== w) errors.push({ file, context: words.slice(Math.max(0,i-2),i+3).join(' '), got: a.words[i]?.niq });
    });
  }
  function walk(dir) { for (const e of fs.readdirSync(dir, {withFileTypes:true})) { const f = new URL(e.name + (e.isDirectory() ? '/' : ''), dir); if(e.isDirectory()) walk(f); else if(e.name.endsWith('.json')) scan(JSON.parse(fs.readFileSync(f)), f.pathname); } }
  for (const d of ['torah','nach','tehillim']) walk(new URL('../site/data/' + d + '/', import.meta.url));
  t.diagnostic(`all pointed corpus negative tokens: LO=${lo}`);
  assert.ok(lo > 1000);
  assert.deepEqual(errors, []);
});
test('R4 rebuilt lexicon is matched by its download integrity metadata', async () => {
  const { createHash } = await import('node:crypto');
  const { VOCLEX } = await import('../site/js/pro-files.js');
  const bytes = fs.readFileSync(new URL('../site/voice/pro/voclex.json', import.meta.url));
  const hash = createHash('sha256').update(bytes).digest('hex');
  assert.equal(VOCLEX.sha256, hash);
  assert.equal(VOCLEX.size, bytes.length);
  assert.ok(VOCLEX.url.endsWith('?v=' + hash.slice(0, 12)));
});
